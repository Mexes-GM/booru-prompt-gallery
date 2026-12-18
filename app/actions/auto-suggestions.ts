'use server'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { classifyTag } from '@/lib/tag-classifier'
import { normalize } from '@/lib/cleanPrompt'
import { requireAdmin } from '@/lib/auth/authorization'
import { filterWritableTagNames } from '@/lib/tag-write-guard'
import { PROVIDER_URLS, danbooruApiHeaders } from '@/lib/constants'

const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 3;

interface DanbooruPost {
    id: number;
    tag_string: string;
}

export async function generateAutoSuggestions() {
    try {
        await requireAdmin()

        // Global (not per-user) DB-based rate limit: 5 tags per request * 3 requests.
        const oneMinuteAgo = new Date(Date.now() - RATE_LIMIT_WINDOW).toISOString();

        const { count: recentMiningOps } = await supabaseAdmin
            .from('ai_audit_logs')
            .select('*', { count: 'exact', head: true })
            .eq('action_taken', 'mining_proposal_created')
            .gte('created_at', oneMinuteAgo);

        if (recentMiningOps && recentMiningOps > (MAX_REQUESTS_PER_WINDOW * 5)) {
             throw new Error("Rate limit exceeded. Please wait a moment before mining again.");
        }

        // "random:5" avoids DB timeouts on Danbooru's side.
        const params = new URLSearchParams({ tags: 'random:5', limit: '5', only: 'id,tag_string' })
        const response = await fetch(`${PROVIDER_URLS.DANBOORU}/posts.json?${params}`, {
            headers: danbooruApiHeaders(),
            signal: AbortSignal.timeout(12_000),
        });

        if (!response.ok) {
            throw new Error(`Danbooru API failed: ${response.status}`);
        }

        const posts: DanbooruPost[] = await response.json();
        const uniqueTags = new Set<string>();

        // normalize() maps underscores to spaces so "brown_dress" and "brown dress" don't duplicate.
        posts.forEach(post => {
            if (post.tag_string) {
                post.tag_string.split(' ').forEach(tag => {
                    if (tag.trim().length > 0) {
                        uniqueTags.add(normalize(tag));
                    }
                });
            }
        });

        const allTags = Array.from(uniqueTags);

        // `tag_string` carries artist/copyright/character/meta tags too. Unlike the
        // user-facing flow, this automated path aborts when the lookup fails rather
        // than letting an unchecked batch through.
        const guard = await filterWritableTagNames(supabaseAdmin, allTags);
        if (guard.lookupFailed) {
            throw new Error("Tag taxonomy lookup failed; aborting to avoid writing unvalidated tags.");
        }
        if (guard.rejected.length > 0) {
            console.info(
                `[generateAutoSuggestions] skipped ${guard.rejected.length} non-descriptive tag(s):`,
                guard.rejected.map(r => `${r.name} (${r.reason})`).join(', ')
            );
        }
        const writableTags = guard.writable;

        const { data: existingTags, error: dbError } = await supabaseAdmin
            .from('tags')
            .select('name, category')
            .in('name', writableTags);
        
        if (dbError) throw dbError;

        const existingMap = new Map(existingTags?.map(t => [t.name, t.category]));
        
        // Candidates: tags that don't exist yet or are still 'other'.
        const candidates = writableTags.filter(tag => {
            const cat = existingMap.get(tag);
            return !cat || cat === 'other';
        });

        // Cap per click.
        const toProcess = candidates.slice(0, 10);
        let processedCount = 0;

        for (const tagName of toProcess) {
            const heuristicCategory = classifyTag(tagName);

            // Obvious tags ("1girl", "blue_eyes") go straight into `tags`, skipping the suggestion queue.
            if (heuristicCategory !== 'other') {
                if (existingMap.has(tagName)) {
                    await supabaseAdmin.from('tags').update({ category: heuristicCategory }).eq('name', tagName);
                } else {
                    await supabaseAdmin.from('tags').insert({ name: tagName, category: heuristicCategory });
                }

                // Keep auto_suggest_tags in sync
                const normName = tagName.toLowerCase().trim().replace(/ /g, '_');
                await supabaseAdmin
                    .from('auto_suggest_tags')
                    .update({ category_name: heuristicCategory, status: 'approved' })
                    .eq('name', normName);

                processedCount++;
                continue;
            }

            // Unclassified: only make sure the tag exists as 'other'.
            if (!existingMap.has(tagName)) {
                const { error: createError } = await supabaseAdmin
                    .from('tags')
                    .insert({ name: tagName, category: 'other' });

                if (createError) {
                    console.error(`Failed to create tag ${tagName}`, createError);
                }
            }
        }

        return { success: true, count: processedCount, totalFound: candidates.length };

    } catch (error: any) {
        console.error("Auto-Suggest Error:", error);
        return { success: false, error: error.message };
    }
}
