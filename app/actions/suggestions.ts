'use server'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { headers } from 'next/headers'
import { getClientIp } from '@/lib/client-ip'
import { getSuggestionAuthorId, isMissingColumnError } from '@/lib/tag-suggestion-author'

/**
 * Quick Teach "Undo": deletes a suggestion the caller just created, only while
 * it is still `pending`. Unauthenticated on purpose (any visitor can submit);
 * the pending-only guard keeps it from erasing moderated decisions.
 */
export async function revertOwnPendingSuggestion(id: string): Promise<{ success: boolean; message?: string }> {
  // Publicly callable: scope the delete to the creator's IP (as stored with
  // the suggestion) or, when signed in, their user id, so a leaked id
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
