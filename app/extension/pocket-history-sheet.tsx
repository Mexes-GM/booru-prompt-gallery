"use client"

import { copyText } from "@/lib/clipboard"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { Copy, ExternalLink, History, Loader2, Send, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { ClientFormattedDate } from "@/components/ui/client-formatted-date"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useHistoryPosts } from "@/hooks/use-history-posts"
import { useCardPrompt, type UseCardPromptOptions } from "@/hooks/use-card-prompt"
import { useToast } from "@/hooks/use-toast"
import { favKey } from "@/lib/favorites-logic"
import { getPostUrl } from "@/lib/constants"
import { getGelbooruProxyUrl, getDanbooruCdnUrl, imageReferrerPolicy } from "@/lib/proxy-url"
import type { HistoryItem } from "@/lib/storage"
import type { BooruPost } from "@/lib/api-client"
import { cn } from "@/lib/utils"
import { postToParent } from "./pocket-bridge"

interface PocketHistorySheetProps {
  history: HistoryItem[]
  promptOptions: UseCardPromptOptions
  globalWeights: Record<string, number>
  isGlobalWeightsEnabled: boolean
  hasTarget: boolean
  onNoTarget: () => void
  onUsedPrompt: (post: BooruPost) => void
  removeHistoryItem: (id: string) => void
  clearHistory: () => void
}

/** History entries store only a post snapshot, so each row re-derives its prompt with the current settings. */
export function PocketHistorySheet(props: PocketHistorySheetProps) {
  useI18n()
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className="h-8 w-8 p-0 shadow-sm" title={tCurrent("ext.history.label")} aria-label={tCurrent("ext.history.open")}>
          <History className="w-3.5 h-3.5" />
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full sm:w-[400px] flex flex-col gap-0 p-4">
        <SheetHeader className="text-left">
          <SheetTitle className="text-sm font-bold">{tCurrent("ext.history.title")}</SheetTitle>
          <SheetDescription className="text-xs">{tCurrent("ext.history.desc")}</SheetDescription>
        </SheetHeader>
        {/* Mounted only while open, so legacy entries are hydrated over the network only when viewed. */}
        <HistoryList {...props} />
      </SheetContent>
    </Sheet>
  )
}

/** How far beyond the visible part of the list rows are built. */
const ROW_MARGIN_PX = 800
/** Below the shortest row, so the first screenful is never undercounted. */
const MIN_ROW_PX = 80
/** Height of a row with a two-line prompt: fixed parts and padding, borders, two lines of text. */
const ROW_HEIGHT = "h-[calc(4.5rem+2px+2*11px*1.375)]"

export function HistoryList({ history, removeHistoryItem, clearHistory, ...rowProps }: PocketHistorySheetProps) {
  const { posts, isLoading, total } = useHistoryPosts(history)

  // Per post: first-listed timestamp and every row id, so "remove" drops all duplicates.
  const meta = useMemo(() => {
    const map = new Map<string, { timestamp: number; ids: string[] }>()
    for (const item of history) {
      const key = favKey(item.post?._provider || item.provider, item.postId)
      const entry = map.get(key)
      if (entry) entry.ids.push(item.id)
      else map.set(key, { timestamp: item.timestamp, ids: [item.id] })
    }
    return map
  }, [history])

  // Built with the list itself: the first screenful, so it opens filled, and the last row, so
  // Shift+Tab from the button below still lands on it.
  const firstScreen = Math.ceil(window.innerHeight / MIN_ROW_PX)

  if (history.length === 0) {
    return <p className="text-center text-xs text-muted-foreground py-10">{tCurrent("ext.history.empty")}</p>
  }

  return (
    <>
      <ul className="mt-4 flex-1 min-h-0 overflow-y-auto pr-1 space-y-2">
        {posts.map((post, index) => {
          const key = favKey(post._provider || "", post.id)
          const entry = meta.get(key)
          return (
            <HistoryRow
              key={key}
              eager={index < firstScreen || index === posts.length - 1}
              post={post}
              timestamp={entry?.timestamp}
              onRemove={() => entry?.ids.forEach(removeHistoryItem)}
              {...rowProps}
            />
          )
        })}
        {isLoading && posts.length < total && (
          <li className="flex items-center justify-center gap-2 py-3 text-[11px] text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {tCurrent("ext.history.loading")}
          </li>
        )}
      </ul>
      <Button
        variant="outline"
        size="sm"
        className="mt-3 w-full text-xs text-destructive-text hover:text-destructive-text hover:bg-destructive/10 h-8 shrink-0"
        onClick={clearHistory}
      >
        {tCurrent("ext.history.clear")}
      </Button>
    </>
  )
}

/**
 * Deriving a prompt is the expensive part of a row, so its content is built once the row comes near
 * the visible part of the list, and then kept. The <li> itself stays: the browser's scroll
 * anchoring relies on it when a row turns out shorter than ROW_HEIGHT.
 */
function HistoryRow({ eager, ...content }: { eager: boolean } & React.ComponentProps<typeof HistoryRowContent>) {
  const ref = useRef<HTMLLIElement>(null)
  const [isBuilt, setIsBuilt] = useState(eager)
  if (eager && !isBuilt) setIsBuilt(true)

  useEffect(() => {
    const row = ref.current
    if (isBuilt || !row) return
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) setIsBuilt(true) },
      { root: row.parentElement, rootMargin: `${ROW_MARGIN_PX}px 0px` },
    )
    observer.observe(row)
    return () => observer.disconnect()
  }, [isBuilt])

  return (
    <li ref={ref} className={cn("border rounded-lg p-2 flex gap-2 bg-card", !isBuilt && ROW_HEIGHT)}>
      {isBuilt && <HistoryRowContent {...content} />}
    </li>
  )
}

const HistoryRowContent = memo(function HistoryRowContent({
  post,
  timestamp,
  onRemove,
  promptOptions,
  globalWeights,
  isGlobalWeightsEnabled,
  hasTarget,
  onNoTarget,
  onUsedPrompt,
}: {
  post: BooruPost
  timestamp?: number
  onRemove: () => void
} & Omit<PocketHistorySheetProps, "history" | "removeHistoryItem" | "clearHistory">) {
  useI18n()
  const { toast } = useToast()
  const { displayContent, isAiPost } = useCardPrompt({
    post,
    ...promptOptions,
    globalWeights,
    isGlobalWeightsEnabled,
  })
  const provider = post._provider || "danbooru"

  const rawThumb = post.preview_file_url || post.file_url
  const thumb = !rawThumb
    ? ""
    : provider === "gelbooru" || provider === "rule34"
      ? getGelbooruProxyUrl(rawThumb)
      : getDanbooruCdnUrl(rawThumb) ?? rawThumb

  const copy = async () => {
    try {
      await copyText(displayContent)
      onUsedPrompt(post)
      toast({ title: tCurrent("ext.pocket.copied"), description: tCurrent("ext.history.copied") })
    } catch {
      toast({ title: tCurrent("ext.pocket.copyFailed"), description: tCurrent("ext.history.copiedBlocked"), variant: "destructive" })
    }
  }

  const send = () => {
    postToParent({ type: "INJECT_PROMPT", prompt: displayContent })
    onUsedPrompt(post)
    if (!hasTarget) onNoTarget()
    else toast({ title: tCurrent("ext.pocket.queued"), description: tCurrent("ext.history.queued") })
  }

  return (
    <>
      <div className="relative w-12 h-12 shrink-0 rounded-md overflow-hidden bg-muted">
        {thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" loading="lazy" referrerPolicy={imageReferrerPolicy(provider)} className="object-cover w-full h-full" />
        )}
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[10px] text-muted-foreground truncate">
            {timestamp ? <ClientFormattedDate timestamp={timestamp} /> : null}
          </span>
          <div className="flex items-center gap-0.5 shrink-0">
            <a
              href={getPostUrl(provider, post.id, isAiPost)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted focus-ring"
              aria-label={tCurrent("ext.pocket.openPost")}
              title={tCurrent("ext.pocket.openPost")}
            >
              <ExternalLink className="h-3 w-3" />
            </a>
            <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive-text hover:bg-destructive/10" onClick={onRemove} aria-label={tCurrent("ext.history.remove")}>
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        </div>
        <p className="text-[11px] leading-snug line-clamp-2 break-words font-mono text-foreground/90">{displayContent}</p>
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="outline" className="h-6 text-[11px] px-2" onClick={copy} disabled={!displayContent}>
            <Copy className="h-3 w-3 mr-1" /> {tCurrent("ext.pocket.copy")}
          </Button>
          <Button size="sm" className="h-6 text-[11px] px-2" onClick={send} disabled={!displayContent}>
            <Send className="h-3 w-3 mr-1" /> {tCurrent("ext.pocket.send")}
          </Button>
        </div>
      </div>
    </>
  )
})
