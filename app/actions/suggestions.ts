'use server'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { headers } from 'next/headers'
import { getClientIp } from '@/lib/client-ip'
import { getSuggestionAuthorId, isMissingColumnError } from '@/lib/tag-suggestion-author'
import { z } from 'zod'
import { filterWritableTagNames, toStorageTagName } from '@/lib/tag-write-guard'
import { TAG_CATEGORY_IDS } from '@/lib/tag-taxonomy'

const CategoryEnum = z.enum(TAG_CATEGORY_IDS)

const TagReclassificationSchema = z.object({
  tagName: z.string()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z0-9_\-\s:();.!?'"~<>&'/\[\]*+@#%=,]+$/, "Invalid tag format")
    .refine((val) => {
      // Prevent XSS: blocks "<script", "<div>" etc. but allows "<3" or ">_<"
      return !/<\s*\/?[a-zA-Z]/i.test(val)
    }, "Tag cannot contain HTML elements"),
  currentCategory: CategoryEnum,
  suggestedCategory: CategoryEnum
})

const SuggestionsPayloadSchema = z.array(TagReclassificationSchema).min(1).max(50)

export type SubmitSuggestionResult = {
  success: boolean
  message: string
  errors?: any[]
  /**
   * `tag_suggestions.id` of the inserted row for single-suggestion calls.
   * `null` when nothing was inserted (deduplicated or rejected by the write
   * guard) and always for multi-item batches.
   */
  insertedId?: string | null
}

export type TagReclassification = z.infer<typeof TagReclassificationSchema>

async function checkRateLimit(ip: string): Promise<{ allowed: boolean }> {
  const [reputationResult, countResult] = await Promise.allSettled([
    supabaseAdmin.rpc('get_ip_reputation', { check_ip: ip }),
    supabaseAdmin
      .from('rate_limits')
      .select('*', { count: 'exact', head: true })
      .eq('ip', ip)
      .eq('action', 'submit_suggestion')
      .gte('created_at', new Date(Date.now() - 30 * 60 * 1000).toISOString())
  ])

  let maxRequests = 50

  if (reputationResult.status === 'fulfilled') {
    const { data: reputation, error: repError } = reputationResult.value
    if (repError) {
      console.warn('[RateLimit] get_ip_reputation RPC failed (using defaults):', repError.message)
    } else if (reputation && reputation.length > 0) {
      const { approved_count, rejected_count } = reputation[0]
      const score = (Number(approved_count) || 0) * 2 - (Number(rejected_count) || 0) * 5
      if (score > 20) maxRequests = 200
      else if (score < -10) maxRequests = 5
    }
  }

  if (countResult.status === 'rejected' || countResult.value.error) {
    const err = countResult.status === 'rejected' ? countResult.reason : countResult.value.error
    console.error('[RateLimit] rate_limits table query failed (allowing request):', err?.message || err)
    return { allowed: true }
  }

  const { count } = countResult.value
  if (count !== null && count >= maxRequests) {
    return { allowed: false }
  }

  // Fire-and-forget: doesn't block the response.
  supabaseAdmin
    .from('rate_limits')
    .insert({ ip, action: 'submit_suggestion' })
    .then(({ error }) => {
      if (error) console.warn('[RateLimit] rate_limits insert failed (request still allowed):', error.message)
    })

  return { allowed: true }
}

export async function submitTagSuggestions(suggestions: TagReclassification[]): Promise<SubmitSuggestionResult> {
  const validation = SuggestionsPayloadSchema.safeParse(suggestions)
  if (!validation.success) {
    return { success: false, message: "Invalid data format", errors: validation.error.issues }
  }

  const validatedSuggestions = validation.data

  // Write guard: drops artist/copyright/character/meta tags. On a lookup failure
  // it lets everything through rather than discarding a user's contribution.
  const submittedNames = validatedSuggestions.map(s => s.tagName)
  const guard = await filterWritableTagNames(supabaseAdmin, submittedNames)
  const rejectedNames = new Set(guard.rejected.map(r => r.name))

  if (guard.rejected.length > 0) {
    console.info(
      `[submitTagSuggestions] rejected ${guard.rejected.length} non-descriptive tag(s):`,
      guard.rejected.map(r => `${r.name} (${r.reason})`).join(', ')
    )
  }

  // Storage form (space-separated) from here on, so creation, rows and dedup agree.
  const acceptedSuggestions = validatedSuggestions
    .filter(s => !rejectedNames.has(s.tagName))
    .map(s => ({ ...s, tagName: toStorageTagName(s.tagName) }))
    .filter(s => s.tagName.length > 0)

  if (acceptedSuggestions.length === 0) {
    return {
      success: false,
      message:
        "Those tags aren't classifiable: they're artist, character, series or metadata tags, not descriptions of the image.",
    }
  }

  const tagNames = Array.from(new Set(acceptedSuggestions.map(s => s.tagName)))

  const headersList = await headers()
  const ip = getClientIp(headersList, 'unknown')

  const [rateLimitResult, tagsResult] = await Promise.all([
    ip !== 'unknown' ? checkRateLimit(ip) : Promise.resolve({ allowed: true }),
    supabaseAdmin.from('tags').select('id, name').in('name', tagNames)
  ])

  if (!rateLimitResult.allowed) {
    return { success: false, message: "Too many requests. Please try again later." }
  }

  const { data: tags, error: tagError } = tagsResult
  if (tagError) {
    console.error("[submitTagSuggestions] Error fetching tags:", tagError)
    return { success: false, message: "Failed to validate tags" }
  }

  const tagMap = new Map(tags?.map(t => [t.name, t.id]))

  const missingTagNames = tagNames.filter(name => !tagMap.has(name))

  if (missingTagNames.length > 0) {
    const newTags = missingTagNames.map(name => ({
      name,
      category: acceptedSuggestions.find(s => s.tagName === name)?.currentCategory ?? 'other'
    }))

    const { data: insertedTags, error: insertError } = await supabaseAdmin
      .from('tags')
      .upsert(newTags, { onConflict: 'name' })
      .select('id, name')

    if (insertError) {
      console.error("[submitTagSuggestions] Error inserting missing tags:", insertError)
    } else if (insertedTags) {
      insertedTags.forEach(t => tagMap.set(t.name, t.id))
    }
  }

  const suggestionsToInsert = acceptedSuggestions
    .filter(s => tagMap.has(s.tagName))
    .map(s => ({
      tag_id: tagMap.get(s.tagName)!,
      current_category: s.currentCategory,
      suggested_category: s.suggestedCategory,
      status: 'pending',
      user_ip: ip
    }))

  if (suggestionsToInsert.length === 0) {
    return { success: false, message: "No valid tags found to suggest" }
  }

  // Deduplicate against existing pending suggestions
  const tagIds = suggestionsToInsert.map(s => s.tag_id)
  const { data: existingSuggestions } = await supabaseAdmin
    .from('tag_suggestions')
    .select('tag_id, suggested_category')
    .in('tag_id', tagIds)
    .eq('status', 'pending')

  const finalSuggestions = suggestionsToInsert.filter(newItem =>
    !existingSuggestions?.some(existing =>
      existing.tag_id === newItem.tag_id &&
      existing.suggested_category === newItem.suggested_category
    )
  )

  if (finalSuggestions.length === 0) {
    return { success: true, message: "Successfully submitted suggestions.", insertedId: null }
  }

  const authorId = await getSuggestionAuthorId()
  const insertRows = (rows: Record<string, unknown>[]) =>
    supabaseAdmin.from('tag_suggestions').insert(rows).select('id, suggested_category, tags (name)')

  let { data: insertedSuggestions, error: insertError } = await insertRows(
    authorId ? finalSuggestions.map(s => ({ ...s, user_id: authorId })) : finalSuggestions
  )
  if (authorId && isMissingColumnError(insertError)) {
    ;({ data: insertedSuggestions, error: insertError } = await insertRows(finalSuggestions))
  }

  if (insertError) {
    console.error("[submitTagSuggestions] Error inserting suggestions:", insertError)
    if (insertError.code === '23505') {
      return { success: true, message: "Successfully submitted suggestions.", insertedId: null }
    }
    return { success: false, message: "Failed to submit suggestions" }
  }

  // A batch has no single id to report.
  const insertedId = suggestions.length === 1 ? insertedSuggestions?.[0]?.id ?? null : null

  return { success: true, message: "Successfully submitted suggestions.", insertedId }
}

/**
 * Quick Teach "Undo": deletes a suggestion the caller just created, only while
 * it is still `pending`. Unauthenticated on purpose (any visitor can submit);
 * the pending-only guard keeps it from erasing moderated decisions.
 */
export async function revertOwnPendingSuggestion(id: string): Promise<{ success: boolean; message?: string }> {
  // Publicly callable: scope the delete to the creator's IP (as stored by
  // submitTagSuggestions) or, when signed in, their user id, so a leaked id
  // can't delete someone else's row and undo survives an IP change.
  const ip = getClientIp(await headers(), 'unknown')
  const authorId = await getSuggestionAuthorId()
  if (ip === 'unknown' && !authorId) return { success: false, message: "Failed to undo that suggestion" }

  const deletePending = (byUser: boolean) => {
    const query = supabaseAdmin.from('tag_suggestions').delete().eq('id', id).eq('status', 'pending')
    if (!byUser) return query.eq('user_ip', ip)
    return ip === 'unknown'
      ? query.eq('user_id', authorId!)
      : query.or(`user_ip.eq."${ip}",user_id.eq.${authorId}`)
  }

  let { error } = await deletePending(Boolean(authorId))
  if (authorId && isMissingColumnError(error) && ip !== 'unknown') {
    ;({ error } = await deletePending(false))
  }

  if (error) {
    console.error("[revertOwnPendingSuggestion] Error deleting suggestion:", error)
    return { success: false, message: "Failed to undo that suggestion" }
  }

  return { success: true }
}

export async function getExistingSuggestions(tagNames: string[]): Promise<Record<string, string>> {
  if (!tagNames.length) return {}

  const { data: tags, error: tagError } = await supabaseAdmin
    .from('tags')
    .select('id, name')
    .in('name', tagNames)

  if (tagError || !tags) {
    console.error("[getExistingSuggestions] Error fetching tags:", tagError)
    return {}
  }

  const tagIdToName = new Map(tags.map(t => [t.id, t.name]))
  const tagIds = tags.map(t => t.id)

  if (!tagIds.length) return {}

  const { data: suggestions, error: suggestionError } = await supabaseAdmin
    .from('tag_suggestions')
    .select('tag_id, suggested_category')
    .in('tag_id', tagIds)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })

  if (suggestionError || !suggestions) {
    console.error("[getExistingSuggestions] Error fetching suggestions:", suggestionError)
    return {}
  }

  // Most recent suggestion per tag
  const result: Record<string, string> = {}
  for (const s of suggestions) {
    const tagName = tagIdToName.get(s.tag_id)
    if (tagName && !result[tagName]) {
      result[tagName] = s.suggested_category
    }
  }

  return result
}

export type SuggestionVoteCounts = Record<string, number>

/** Pending suggestions per suggested category, per tag name (tags with none are omitted). */
export async function getSuggestionVoteCounts(tagNames: string[]): Promise<Record<string, SuggestionVoteCounts>> {
  if (!tagNames.length) return {}

  const { data: tags, error: tagError } = await supabaseAdmin
    .from('tags')
    .select('id, name')
    .in('name', tagNames)

  if (tagError || !tags || tags.length === 0) {
    if (tagError) console.error("[getSuggestionVoteCounts] Error fetching tags:", tagError)
    return {}
  }

  const tagIdToName = new Map(tags.map(t => [t.id, t.name]))
  const tagIds = tags.map(t => t.id)

  const { data: suggestions, error: suggestionError } = await supabaseAdmin
    .from('tag_suggestions')
    .select('tag_id, suggested_category')
    .in('tag_id', tagIds)
    .eq('status', 'pending')

  if (suggestionError || !suggestions) {
    console.error("[getSuggestionVoteCounts] Error fetching suggestions:", suggestionError)
    return {}
  }

  const result: Record<string, SuggestionVoteCounts> = {}
  for (const s of suggestions) {
    const tagName = tagIdToName.get(s.tag_id)
    if (!tagName) continue
    const counts = result[tagName] ?? (result[tagName] = {})
    counts[s.suggested_category] = (counts[s.suggested_category] ?? 0) + 1
  }

  return result
}
