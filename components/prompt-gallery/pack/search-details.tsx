"use client"

/** What the pack searches, opened from the fit line. */
import { memo } from "react"
import { Loader2 } from "lucide-react"
import type { InventedScenesStatus } from "@/hooks/use-invented-scenes"
import { SwitchRow } from "../prompt-generation-options-panel"
import { INVENTED_TEXT, inventedScenesLine } from "./pack-text"
import type { PackSourceProgress } from "@/hooks/use-pack-sources"
import type { SourcePlan } from "@/lib/pack/source-plan"
import { cn } from "@/lib/utils"
import { showTag } from "./slots"
import { DONOR_ROLE, SEARCH_RULE, donorDescription, leftOutSentence, lookDescription, noPostsSentence, profileLookDescription, ratingsSentence, searchCount, searchDescription, searchTagsText } from "./search-text"

interface SearchDetailsProps {
  id: string
  plan: SourcePlan
  /** Progress of each search, by id; missing while the searches start. */
  progress: readonly PackSourceProgress[]
  /** The name the card shows for the first character, for their own search. */
  character: string | null
  /** One character per prompt: the name the card shows for each character, by brief tag, for their own searches. */
  characterNames?: Readonly<Record<string, string>>
  site: string
  /** The site's tag limit per search. */
  limit: number
  /** The Invented scenes switch, where this deployment has a scene model. */
  invented?: { on: boolean; status: InventedScenesStatus; inPool: number; onToggle: (on: boolean) => void } | null
  className?: string
}

export const SearchDetails = memo(function SearchDetails({ id, plan, progress, character, characterNames, site, limit, invented = null, className }: SearchDetailsProps) {
  const leftOut = leftOutSentence(plan.leftOut, site, limit)
  return (
    <div id={id} className={cn("space-y-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-xs", className)}>
      <ul className="space-y-2">
        {plan.scenes.map((search) => {
          const p = progress.find((x) => x.id === search.id)
          const posts = p?.posts ?? 0
          const none = !!p && posts === 0 && p.exhausted && !p.loading && !p.failed
          const count = !p || (p.loading && posts === 0) ? "Searching…" : searchCount(p.adds, posts, p.exhausted, p.earlier)
          return (
            <li key={search.id} className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium text-foreground">{searchDescription(search, search.character ? characterNames?.[search.character] ?? search.character : character, plan.people)}</span>
                <span className={cn("tabular-nums", none ? "text-warning-text" : "text-muted-foreground")}>{count}</span>
              </div>
              <code className="block break-all font-mono text-[11px] text-muted-foreground">{searchTagsText(search)}</code>
              {none && <p className="text-warning-text">{noPostsSentence(search.kind, site)}</p>}
            </li>
          )
        })}
        {plan.donors.map((search) => {
          const p = progress.find((x) => x.id === search.id)
          const posts = p?.posts ?? 0
          const none = !!p && posts === 0 && p.exhausted && !p.loading && !p.failed
          const count = !p || (p.loading && posts === 0) ? "Searching…" : searchCount(p.adds, posts, p.exhausted, p.earlier)
          return (
            <li key={search.id} className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium text-foreground">{donorDescription(search.kind, search.conditions)}</span>
                <span className={cn("tabular-nums", none ? "text-warning-text" : "text-muted-foreground")}>{count}</span>
              </div>
              <code className="block break-all font-mono text-[11px] text-muted-foreground">{searchTagsText(search)}</code>
              <p className="text-muted-foreground">{DONOR_ROLE[search.kind]}</p>
              {none && <p className="text-warning-text">{noPostsSentence("theme", site)}</p>}
            </li>
          )
        })}
        {plan.appearance.map((search) => (
          <li key={search.id} className="min-w-0">
            <span className="font-medium text-foreground">{lookDescription(characterNames?.[search.character] ?? showTag(search.character))}</span>
            <code className="block break-all font-mono text-[11px] text-muted-foreground">{searchTagsText(search)}</code>
          </li>
        ))}
        {plan.lookFromProfile && (
          <li className="min-w-0">
            <span className="font-medium text-foreground">
              {profileLookDescription(plan.lookFromProfile.map((c) => characterNames?.[c] ?? showTag(c)))}
            </span>
          </li>
        )}
      </ul>
      <p className="text-muted-foreground">{ratingsSentence(plan.ratings)}</p>
      {leftOut && <p className="text-warning-text">{leftOut}</p>}
      <p className="text-muted-foreground">{SEARCH_RULE}</p>
      {invented && <InventedRow id={`${id}-invented`} {...invented} />}
    </div>
  )
})

/** Scenes the scene model writes join the pool; the line under it says how far the model got. */
function InventedRow({ id, on, status, inPool, onToggle }: { id: string; on: boolean; status: InventedScenesStatus; inPool: number; onToggle: (on: boolean) => void }) {
  const line = on ? inventedScenesLine(status, inPool) : null
  const warn = status.phase === "failed" || status.phase === "unavailable"
  return (
    <div className="border-t border-border/60 pt-1">
      <SwitchRow id={id} label={INVENTED_TEXT.title} hint={INVENTED_TEXT.hint} checked={on} onChange={onToggle} />
      {line && (
        <p className={cn("flex items-center gap-1.5 pb-1", warn ? "text-warning-text" : "text-muted-foreground")} role="status">
          {(status.phase === "loading" || status.phase === "generating") && <Loader2 className="size-3 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />}
          {line}
        </p>
      )}
    </div>
  )
}
