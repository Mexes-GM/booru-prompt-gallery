"use client"

import { useEffect, useRef } from "react"
import { ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"

interface InfiniteScrollTriggerProps {
 onIntersect: () => void
 isLoading: boolean
 hasNextPage: boolean
 error?: boolean
 loadedCount?: number
}

const PAGE_SIZE = 30 // Danbooru returns 30 posts per page

export function InfiniteScrollTrigger({
 onIntersect,
 isLoading,
 hasNextPage,
 error = false,
 loadedCount = 0,
}: InfiniteScrollTriggerProps) {
 useI18n()
 const triggerRef = useRef<HTMLDivElement>(null)
 const isLoadingRef = useRef(isLoading)
 // The observer reads these refs so it is never recreated on isLoading/onIntersect changes.
 const onIntersectRef = useRef(onIntersect)

 useEffect(() => { onIntersectRef.current = onIntersect }, [onIntersect])
  useEffect(() => {
    isLoadingRef.current = isLoading
  }, [isLoading])

 useEffect(() => {
 if (!hasNextPage || error) {
 console.log(`[InfiniteScroll] Observer NOT created: hasNextPage=${hasNextPage}, error=${error}`)
 return
 }

 let loadMoreFired = false
 console.log(`[InfiniteScroll] Observer CREATED (persistent, hasNextPage=${hasNextPage})`)

 const observer = new IntersectionObserver(
 (entries) => {
 const entry = entries[0]

 if (!entry.isIntersecting) {
 loadMoreFired = false
 return
 }

 if (loadMoreFired) {
 console.log(`[InfiniteScroll] SKIPPED — loadMoreFired=true`)
 return
 }
 if (isLoadingRef.current) {
 console.log(`[InfiniteScroll] SKIPPED — isLoading=true`)
 return
 }

 loadMoreFired = true
 console.log(`[InfiniteScroll] FIRING onIntersect(), loadMoreFired=true`)
 onIntersectRef.current()
 },
 { root: null, rootMargin: "800px", threshold: 0 }
 )

 if (triggerRef.current) observer.observe(triggerRef.current)
 return () => {
 console.log(`[InfiniteScroll] Observer DISCONNECTED`)
 observer.disconnect()
 }
 }, [hasNextPage, error])

 if (!hasNextPage) return null

 const currentPage = Math.floor(loadedCount / PAGE_SIZE) + 1

 return (
 <div
 ref={triggerRef}
 className="w-full py-8 flex flex-col justify-center items-center min-h-[60px] gap-2"
 >
 {isLoading ? (
 <div className="flex flex-col items-center gap-3 w-full max-w-xs mx-auto">
 <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
 <div className="w-1/4 h-full bg-primary rounded-full animate-indeterminate-bar [content-visibility:auto]" />
 </div>
 <p className="text-sm text-muted-foreground">
 {tCurrent("scroll.loadingPage", { page: currentPage })}
 <span className="text-xs ml-1 text-faint-foreground">
 {tCurrent("scroll.postsLoaded", { count: loadedCount })}
 </span>
 </p>
 </div>
 ) : (
 <div className="flex flex-col items-center gap-3">
 <Button onClick={onIntersect} variant="outline" size="sm" className="gap-2 pointer-coarse:h-11">
 <ChevronDown className="w-4 h-4" />
 {tCurrent("scroll.loadMore")}
 </Button>
 <p className="text-xs text-faint-foreground">{tCurrent("scroll.orScroll")}</p>
 </div>
 )}
 </div>
 )
}
