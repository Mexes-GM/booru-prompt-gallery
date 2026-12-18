'use server'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/lib/auth/authorization'
import { TAG_CATEGORY_IDS, type TagCategory } from '@/lib/tag-taxonomy'

async function assertAdmin() {
  try {
    await requireAdmin()
  } catch {
    throw new Error("Unauthorized")
  }
}

async function syncAutoSuggest(tagName: string, payload: Record<string, unknown>) {
  await supabaseAdmin
    .from('auto_suggest_tags')
    .update(payload)
    .eq('name', tagName.toLowerCase().trim().replace(/ /g, '_'))
}

export type TagSuggestion = {
  id: string
  tag_id: string
  current_category: string
  suggested_category: string
  current_subcategory?: string | null
  suggested_subcategory?: string | null
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
  tags: {
    name: string
  } | null
}

export async function getSuggestions(
  page: number = 1,
  pageSize: number = 20,
  filters?: {
    status?: string
    currentCategory?: string
    suggestedCategory?: string
  }
) {
  await assertAdmin()

  const from = (page - 1) * pageSize
  const to = from + pageSize - 1

  let query = supabaseAdmin
    .from('tag_suggestions')
    .select(`
      *,
      tags (
        name
      )
    `, { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to)

  if (filters?.status) {
    query = query.eq('status', filters.status)
  }
  
  if (filters?.currentCategory) {
    query = query.eq('current_category', filters.currentCategory)
  }

  if (filters?.suggestedCategory) {
    query = query.eq('suggested_category', filters.suggestedCategory)
  }

  const { data, error, count } = await query

  if (error) {
    throw new Error(error.message)
  }

  const [pendingResult, approvedResult, rejectedResult] = await Promise.all([
    supabaseAdmin.from('tag_suggestions').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabaseAdmin.from('tag_suggestions').select('id', { count: 'exact', head: true }).eq('status', 'approved'),
    supabaseAdmin.from('tag_suggestions').select('id', { count: 'exact', head: true }).eq('status', 'rejected'),
  ])

  return {
    data: data as TagSuggestion[],
    count: count || 0,
    page,
    pageSize,
    totalPages: count ? Math.ceil(count / pageSize) : 0,
    pendingCount: pendingResult.count || 0,
    approvedCount: approvedResult.count || 0,
    rejectedCount: rejectedResult.count || 0,
  }
}

export async function approveSuggestion(id: string) {
  await assertAdmin()

  const { error } = await supabaseAdmin.rpc('approve_tag_suggestion', {
    suggestion_id: id
  })

  if (error) {
    // Fallback when the RPC is missing: manual, non-atomic update.
    console.error("RPC failed, trying manual update:", error)

    const { data: suggestion } = await supabaseAdmin
        .from('tag_suggestions')
        .select('tag_id, suggested_category, suggested_subcategory')
        .eq('id', id)
        .single()

    if (!suggestion) throw new Error("Suggestion not found")

    const tagUpdatePayload: Record<string, any> = { category: suggestion.suggested_category }
    if (suggestion.suggested_subcategory) {
      tagUpdatePayload.subcategory = suggestion.suggested_subcategory
    }
    const { data: updatedTag, error: tagError } = await supabaseAdmin
        .from('tags')
        .update(tagUpdatePayload)
        .eq('id', suggestion.tag_id)
        .select('name')
        .maybeSingle()

    if (tagError) throw new Error(tagError.message)

    if (updatedTag?.name) {
      const autoUpdatePayload: Record<string, any> = {
        category_name: suggestion.suggested_category,
        status: 'approved',
        confidence: 1.0,
      }
      if (suggestion.suggested_subcategory) {
        autoUpdatePayload.subcategory = suggestion.suggested_subcategory
      }
      await syncAutoSuggest(updatedTag.name, autoUpdatePayload)
    }

    const { error: updateError } = await supabaseAdmin
        .from('tag_suggestions')
        .update({ status: 'approved', updated_at: new Date().toISOString() })
        .eq('id', id)

    if (updateError) throw new Error(updateError.message)
  }

  revalidatePath('/admin/suggestions')
  return { success: true }
}

export async function rejectSuggestion(id: string) {
  await assertAdmin()

  const { error } = await supabaseAdmin
    .from('tag_suggestions')
    .update({ status: 'rejected', updated_at: new Date().toISOString() })
    .eq('id', id)

  if (error) {
    throw new Error(error.message)
  }

  revalidatePath('/admin/suggestions')
  return { success: true }
}

/**
 * Puts a suggestion back to `pending` (Quick Review "Undo"). If it was
 * approved, also restores the tag's `category` to `current_category`.
 */
export async function revertSuggestionDecision(id: string) {
  await assertAdmin()

  const { data: suggestion, error: fetchError } = await supabaseAdmin
    .from('tag_suggestions')
    .select('tag_id, status, current_category')
    .eq('id', id)
    .single()

  if (fetchError || !suggestion) throw new Error("Suggestion not found")

  if (suggestion.status === 'approved') {
    const { data: revertedTag, error: tagError } = await supabaseAdmin
      .from('tags')
      .update({ category: suggestion.current_category })
      .eq('id', suggestion.tag_id)
      .select('name')
      .maybeSingle()

    if (tagError) throw new Error(tagError.message)

    if (revertedTag?.name) {
      await syncAutoSuggest(revertedTag.name, { category_name: suggestion.current_category })
    }
  }

  const { error: updateError } = await supabaseAdmin
    .from('tag_suggestions')
    .update({ status: 'pending', updated_at: new Date().toISOString() })
    .eq('id', id)

  if (updateError) throw new Error(updateError.message)

  revalidatePath('/admin/suggestions')
  return { success: true }
}

export type CorrectableCategory = TagCategory

/**
 * Approves a suggestion with an admin-chosen category (Quick Review "Correct").
 * Always the manual path (no RPC exists for this); overwrites
 * `suggested_category` so the row records what was applied.
 */
export async function correctAndApproveSuggestion(id: string, correctedCategory: CorrectableCategory) {
  await assertAdmin()

  if (!TAG_CATEGORY_IDS.includes(correctedCategory)) {
    throw new Error("Invalid category")
  }

  const { data: suggestion } = await supabaseAdmin
    .from('tag_suggestions')
    .select('tag_id')
    .eq('id', id)
    .single()

  if (!suggestion) throw new Error("Suggestion not found")

  const { data: correctedTag, error: tagError } = await supabaseAdmin
    .from('tags')
    .update({ category: correctedCategory })
    .eq('id', suggestion.tag_id)
    .select('name')
    .maybeSingle()

  if (tagError) throw new Error(tagError.message)

  if (correctedTag?.name) {
    await syncAutoSuggest(correctedTag.name, { category_name: correctedCategory, status: 'approved' })
  }

  const { error: updateError } = await supabaseAdmin
    .from('tag_suggestions')
    .update({
      status: 'approved',
      suggested_category: correctedCategory,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)

  if (updateError) throw new Error(updateError.message)

  revalidatePath('/admin/suggestions')
  return { success: true }
}

export async function getAILogs(page: number = 1, pageSize: number = 50) {
  await assertAdmin()

  const from = (page - 1) * pageSize
  const to = from + pageSize - 1

  const { data, count, error } = await supabaseAdmin
    .from('ai_audit_logs')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error) {
     if (error.code === '42P01') return { data: [], count: 0, totalPages: 0 };
     throw new Error(error.message)
  }

  return {
    data: data || [],
    count: count || 0,
    totalPages: count ? Math.ceil(count / pageSize) : 0
  }
}
