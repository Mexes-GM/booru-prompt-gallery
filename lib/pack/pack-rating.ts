/** The pack builder's content rating, stored in the preference it shares with the classic builder. Pure: the caller reads and writes storage. */
import type { StoredPackSourceAnswers } from '../storage'

type PackRating = StoredPackSourceAnswers['ratingMode']

export function storedPackRating(stored: StoredPackSourceAnswers | null, fallback: PackRating): PackRating {
  return stored?.ratingMode ?? fallback
}

/** Stored answers with another rating; `fallback` stands in for answers never saved. Returns a new object. */
export function withPackRating(
  stored: StoredPackSourceAnswers | null,
  rating: PackRating,
  fallback: StoredPackSourceAnswers,
): StoredPackSourceAnswers {
  return { ...(stored ?? fallback), ratingMode: rating }
}
