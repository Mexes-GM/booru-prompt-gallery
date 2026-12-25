import type { ScoreTier } from "@/lib/api-client"
import type { MessageKey } from "@/lib/i18n"

export const SCORE_TIER_LABEL_KEYS: Record<ScoreTier, MessageKey> = {
  off: "scoreTier.off",
  good: "scoreTier.good",
  great: "scoreTier.great",
  best: "scoreTier.best",
}
