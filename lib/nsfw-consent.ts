// Pure decisions for the NSFW consent prompts (the components own the dialogs and the
// stored acknowledgments): confirm the first switch to NSFW, and the first choice of
// Rule34, which is adult-only and can't be rating-filtered. Going back to Safe never asks.

/** "Safe / SFW only", in Danbooru vocabulary. */
export const SAFE_RATING = 'rating:general'

/** No rating filter. */
export const ALL_RATING = 'all'

export const ADULT_ONLY_PROVIDER = 'rule34'

export function shouldConfirmNsfwEnable(currentRating: string, acknowledged: boolean): boolean {
  const goingToNsfw = currentRating === SAFE_RATING
  return goingToNsfw && !acknowledged
}

/** Safe -> all, anything else -> safe. */
export function nextRatingFilter(currentRating: string): string {
  return currentRating === SAFE_RATING ? ALL_RATING : SAFE_RATING
}

export function shouldConfirmProvider(provider: string, acknowledged: boolean): boolean {
  return provider === ADULT_ONLY_PROVIDER && !acknowledged
}
