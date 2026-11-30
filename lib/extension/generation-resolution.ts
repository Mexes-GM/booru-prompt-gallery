// Generation width/height from a post's aspect ratio, for the extension's "Match image
// resolution". By default `maxLongSide` sets a total-pixel-area budget (maxLongSide²):
// Anima documents its range as 512² to 1536² pixels, so a 16:9 source can reach ~2048x1152
// instead of 1536x864, one side exceeding maxLongSide. `strictCap` makes it a hard
// per-side ceiling instead, for UIs that reject any larger dimension.

export interface GenerationResolution {
  width: number
  height: number
}

export interface ComputeGenerationResolutionOptions {
  /** Longest side of the output, in px. Default 1536 (Anima ceiling). */
  maxLongSide?: number
  /** Both dimensions are snapped to this multiple. Default 64. */
  multiple?: number
  /** `maxLongSide` as a hard per-side cap instead of an area budget. Default false. */
  strictCap?: boolean
  /** Use the closest SUPPORTED_BUCKET_RESOLUTIONS ratio instead of the source's. Default false. */
  snapToBucket?: boolean
}

/** "Max long side" is clamped to Anima's documented 512² to 1536² range. */
export const MIN_MAX_LONG_SIDE = 512
export const MAX_MAX_LONG_SIDE = 1536

/** Clamps a (possibly stale, persisted) "Max long side" value to Anima's range. */
export function clampMaxLongSide(value: number): number {
  if (!Number.isFinite(value)) return MAX_MAX_LONG_SIDE
  return Math.min(MAX_MAX_LONG_SIDE, Math.max(MIN_MAX_LONG_SIDE, Math.round(value)))
}

/**
 * Common aspect ratios sized for Anima base v1.0, which trained up to the 1536² ceiling
 * (the ~1 MP preview-era advice no longer applies). An unusual ratio from a post's raw
 * dimensions tends to warp anatomy; a bucket costs a slight crop or pad instead.
 */
export const SUPPORTED_BUCKET_RESOLUTIONS: readonly GenerationResolution[] = [
  // 1:1
  { width: 1536, height: 1536 },
  // 5:7 / 7:5
  { width: 1088, height: 1536 },
  { width: 1536, height: 1088 },
  // 3:4 / 4:3
  { width: 1152, height: 1536 },
  { width: 1536, height: 1152 },
  // 2:3 / 3:2 (portrait / landscape "poster")
  { width: 1024, height: 1536 },
  { width: 1536, height: 1024 },
  // 9:16 / 16:9 (phone/widescreen) — closest multiple-of-64 pair to 16:9
  { width: 768, height: 1344 },
  { width: 1344, height: 768 },
]

// Log-space distance is symmetric between portrait and landscape, so with the
// orientation-paired list a source never snaps to the opposite orientation.
function pickClosestBucketResolution(srcWidth: number, srcHeight: number): GenerationResolution {
  const srcLogRatio = Math.log(srcWidth / srcHeight)
  let best = SUPPORTED_BUCKET_RESOLUTIONS[0]
  let bestDistance = Infinity
  for (const bucket of SUPPORTED_BUCKET_RESOLUTIONS) {
    const bucketLogRatio = Math.log(bucket.width / bucket.height)
    const distance = Math.abs(bucketLogRatio - srcLogRatio)
    if (distance < bestDistance) {
      bestDistance = distance
      best = bucket
    }
  }
  return best
}

/**
 * The largest size with the source's (or the closest bucket's) aspect ratio within the
 * cap, both sides on a multiple of `multiple` and never over budget. Null when the source
 * dimensions are missing: callers send the prompt as-is.
 */
export function computeGenerationResolution(
  srcWidth: number | undefined | null,
  srcHeight: number | undefined | null,
  options?: ComputeGenerationResolutionOptions
): GenerationResolution | null {
  if (!srcWidth || !srcHeight || srcWidth <= 0 || srcHeight <= 0) return null

  const multiple = options?.multiple && options.multiple > 0 ? options.multiple : 64
  const rawMax = options?.maxLongSide && options.maxLongSide > 0 ? options.maxLongSide : 1536
  const strictCap = options?.strictCap ?? false
  // Normalize the cap itself to a valid multiple so it never overshoots after snapping.
  const budgetSide = Math.max(multiple, Math.floor(rawMax / multiple) * multiple)

  if (options?.snapToBucket) {
    const bucket = pickClosestBucketResolution(srcWidth, srcHeight)
    srcWidth = bucket.width
    srcHeight = bucket.height
  }

  if (strictCap) {
    // The longest side maps to budgetSide, upscaling small sources too.
    const longestSrcSide = Math.max(srcWidth, srcHeight)
    const scale = budgetSide / longestSrcSide
    const targetWidth = srcWidth * scale
    const targetHeight = srcHeight * scale
    const snapDown = (value: number) => {
      const snapped = Math.floor(value / multiple) * multiple
      return Math.max(multiple, snapped)
    }
    const snapUp = (value: number) => Math.ceil(value / multiple) * multiple

    let width = snapDown(targetWidth)
    let height = snapDown(targetHeight)

    // Recover precision lost to flooring by rounding a side up one step, but only within
    // budgetSide: growing past the ratio's target would drift non-square sources toward square.
    if (snapUp(targetWidth) <= budgetSide && snapUp(targetWidth) - targetWidth < multiple) {
      width = snapUp(targetWidth)
    }
    if (snapUp(targetHeight) <= budgetSide && snapUp(targetHeight) - targetHeight < multiple) {
      height = snapUp(targetHeight)
    }

    return { width, height }
  }

  const maxTotalPixels = budgetSide * budgetSide

  const srcArea = srcWidth * srcHeight
  const scale = Math.sqrt(maxTotalPixels / srcArea)

  // Down, not nearest, so snapping never pushes the area over budget.
  const snapDown = (value: number) => {
    const scaled = value * scale
    const snapped = Math.floor(scaled / multiple) * multiple
    return Math.max(multiple, snapped)
  }

  let width = snapDown(srcWidth)
  let height = snapDown(srcHeight)

  // Spend the headroom flooring left, one step at a time while the area fits.
  const maxSteps = Math.ceil(budgetSide / multiple) + 1
  for (let i = 0; i < maxSteps; i++) {
    const canGrowWidth = (width + multiple) * height <= maxTotalPixels
    const canGrowHeight = width * (height + multiple) <= maxTotalPixels
    if (canGrowWidth && (!canGrowHeight || width <= height)) {
      width += multiple
    } else if (canGrowHeight) {
      height += multiple
    } else {
      break
    }
  }

  return { width, height }
}
