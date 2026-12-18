import { getCurrentUser } from '@/lib/auth/authorization'

// Suggestions are keyed by IP; signed-in submitters also get their user id recorded.
// Until the `user_id` column exists, writes fall back to the IP-only shape (isMissingColumnError).

export async function getSuggestionAuthorId(): Promise<string | null> {
  try {
    return (await getCurrentUser())?.id ?? null
  } catch {
    return null
  }
}

/** Postgres "undefined column" / PostgREST "column not in schema cache". */
export function isMissingColumnError(error: { code?: string } | null | undefined): boolean {
  return error?.code === '42703' || error?.code === 'PGRST204'
}
