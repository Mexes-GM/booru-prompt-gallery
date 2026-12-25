"use client"

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react"
import { BooruPost } from "@/lib/api-client"
import { useIsMobile } from "@/hooks/use-mobile"
import { SCALE_CONFIG } from "@/components/scale-config"
import { useI18n } from "@/lib/i18n/use-i18n"

interface MasonryGridProps {
  items: BooruPost[]
  renderItem: (item: BooruPost, width: number, height: number, index: number) => React.ReactNode
  scale?: "small" | "medium" | "large"
  gap?: number
  forceColumns?: number
  /** Virtualize against this element's scroll instead of the window's. */
  scrollContainerRef?: React.RefObject<HTMLElement | null>
  footerHeightOverride?: number
  expandedItemId?: number | string | null
}

export { SCALE_CONFIG }

const SCROLL_BUCKET_SIZE = 250
const OVERSCAN_MOBILE = 800
const OVERSCAN_DESKTOP = 1200

function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value)

  useEffect(() => {
    if (debouncedValue === value) return
    // The first value applies at once so the grid lays out on first paint; only later churn is debounced.
    if (!debouncedValue) {
      setDebouncedValue(value)
      return
    }
    const handler = setTimeout(() => setDebouncedValue(value), delay)
    return () => clearTimeout(handler)
  }, [value, delay, debouncedValue])

  return debouncedValue
}

const MasonryItem = React.memo(({
  pos,
  renderItem,
  isInitial,
  fromPos,
  isExpanded,
}: {
  pos: { x: number; y: number; width: number; height: number; item: BooruPost; index: number }
  renderItem: (item: BooruPost, w: number, h: number, index: number) => React.ReactNode
  isInitial: boolean
  /** Set after a pure reorder: the item FLIPs from here to `pos` instead of snapping. */
  fromPos?: { x: number; y: number } | null
  /** Expanded in place: the li keeps its size (no reflow) and the extra height overlays the cards below. */
  isExpanded?: boolean
}) => {
  const staggerIndex = pos.index % 8
  const elRef = useRef<HTMLLIElement>(null)

  // FLIP: paint at the old position before the next paint, then let the CSS transition carry it over.
  React.useLayoutEffect(() => {
    if (!fromPos) return
    const el = elRef.current
    if (!el) return
    if (fromPos.x === pos.x && fromPos.y === pos.y) return

    el.style.transition = "none"
    el.style.transform = `translate3d(${fromPos.x}px, ${fromPos.y}px, 0)`
    // Force a reflow so the "from" transform is committed before the animated one.
    el.getBoundingClientRect()

    const raf = requestAnimationFrame(() => {
      el.style.transition = ""
      el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`
    })
    return () => cancelAnimationFrame(raf)
  }, [fromPos, pos.x, pos.y])

  return (
    <li
      ref={elRef}
      className={`absolute${isInitial ? " masonry-item-enter" : ""}${fromPos ? " masonry-item-move" : ""}`}
      style={{
        width: pos.width,
        height: pos.height,
        left: 0,
        top: 0,
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        // `contain` would clip the expanded card to the li box.
        contain: isExpanded ? "none" : "layout style paint",
        zIndex: isExpanded ? 40 : undefined,
      }}
    >
      <div
        className="masonry-item-inner"
        style={isInitial ? { animationDelay: `${staggerIndex * 30}ms` } : undefined}
      >
        {renderItem(pos.item, pos.width, pos.height, pos.index)}
      </div>
    </li>
  )
})
MasonryItem.displayName = "MasonryItem"

type PositionEntry = { x: number; y: number; width: number; height: number; item: BooruPost; index: number }

export function MasonryGrid({ items, renderItem, scale = "medium", gap = 16, forceColumns, scrollContainerRef, footerHeightOverride, expandedItemId }: MasonryGridProps) {
  const { t } = useI18n()
  const containerRef = useRef<HTMLUListElement>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const [windowHeight, setWindowHeight] = useState(0)
  const isMobile = useIsMobile()

  // Scroll lives in refs; only bucket changes re-render.
  const scrollTopRef = useRef(0)
  const [scrollBucket, setScrollBucket] = useState(0)
  const lastBucketRef = useRef(-1)
  const tickingRef = useRef(false)

  const prevItemsLengthRef = useRef(0)
  const prevItemIdsRef = useRef<Set<number | string>>(new Set())
  const [showInitialAnimation, setShowInitialAnimation] = useState(true)
  // New items are found by id, not index: a prepend shifts every index and would re-animate old cards.
  const [newItemAnimIds, setNewItemAnimIds] = useState<Set<number | string> | null>(null)
  // Previous positions by id, filled only on a pure reorder; read by MasonryItem as `fromPos`.
  const prevPositionsByIdRef = useRef<Map<number | string, { x: number; y: number }> | null>(null)

  // Measured before the first paint, so mobile doesn't flash the 1200px fallback for a frame.
  React.useLayoutEffect(() => {
    if (containerRef.current) {
      const w = containerRef.current.clientWidth
      if (w > 0) setContainerWidth(w)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return

    const scrollEl = scrollContainerRef?.current ?? null

    const getScrollTop = () => scrollEl ? scrollEl.scrollTop : window.scrollY
    const getViewportHeight = () => scrollEl ? scrollEl.clientHeight : window.innerHeight

    const handleScroll = () => {
      if (!tickingRef.current) {
        tickingRef.current = true
        requestAnimationFrame(() => {
          scrollTopRef.current = getScrollTop()
          const bucket = Math.floor(scrollTopRef.current / SCROLL_BUCKET_SIZE)
          if (bucket !== lastBucketRef.current) {
            lastBucketRef.current = bucket
            setScrollBucket(bucket)
          }
          tickingRef.current = false
        })
      }
    }

    const handleResize = () => {
      setWindowHeight(getViewportHeight())
      if (containerRef.current) {
        setContainerWidth(containerRef.current.clientWidth)
      }
    }

    handleResize()
    scrollTopRef.current = getScrollTop()
    lastBucketRef.current = Math.floor(scrollTopRef.current / SCROLL_BUCKET_SIZE)
    setScrollBucket(lastBucketRef.current)

    if (containerRef.current && containerRef.current.clientWidth === 0) {
      setContainerWidth(1200)
    }

    const scrollTarget = (scrollEl ?? window) as EventTarget
    scrollTarget.addEventListener("scroll", handleScroll, { passive: true })
    window.addEventListener("resize", handleResize, { passive: true })

    return () => {
      scrollTarget.removeEventListener("scroll", handleScroll)
      window.removeEventListener("resize", handleResize)
    }
  }, [scrollContainerRef])

  // A ref so the observer isn't re-subscribed on every width change (e.g. the iOS dynamic toolbar).
  const containerWidthRef = useRef(containerWidth)
  useEffect(() => { containerWidthRef.current = containerWidth }, [containerWidth])

  useEffect(() => {
    if (!containerRef.current) return

    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const observer = new ResizeObserver((entries) => {
      if (timeoutId) clearTimeout(timeoutId)
      timeoutId = setTimeout(() => {
        for (const entry of entries) {
          const newWidth = Math.round(entry.contentRect.width)
          // Ignore changes up to 20px (a Windows scrollbar is ~17px) so cards don't jump columns.
          if (Math.abs(newWidth - containerWidthRef.current) > 20) {
            setContainerWidth(newWidth)
          }
        }
      }, 50)
    })

    observer.observe(containerRef.current)
    return () => {
      observer.disconnect()
      if (timeoutId) clearTimeout(timeoutId)
    }
  }, [])

  // Initial load vs. added items. A pure reorder is detected in `layout`, which has the old positions.
  useEffect(() => {
    const prev = prevItemsLengthRef.current
    const prevIds = prevItemIdsRef.current
    const currentIds = new Set(items.map(item => item.id))

    if (items.length > 0 && prev === 0) {
      setShowInitialAnimation(true)
      const timer = setTimeout(() => setShowInitialAnimation(false), 600)
      prevItemsLengthRef.current = items.length
      prevItemIdsRef.current = currentIds
      return () => clearTimeout(timer)
    }

    if (items.length !== prev && prev > 0) {
      const newIds = new Set<number | string>()
      for (const id of currentIds) {
        if (!prevIds.has(id)) newIds.add(id)
      }
      if (newIds.size > 0) {
        setNewItemAnimIds(newIds)
        const timer = setTimeout(() => setNewItemAnimIds(null), 600)
        prevItemsLengthRef.current = items.length
        prevItemIdsRef.current = currentIds
        return () => clearTimeout(timer)
      }
    }

    prevItemsLengthRef.current = items.length
    prevItemIdsRef.current = currentIds
  }, [items])

  const debouncedContainerWidth = useDebounce(containerWidth, 50)

  // Keeps laid-out positions so infinite-scroll appends never shift existing cards. 'same': cached;
  // 'append': the id prefix matches, lay out only new items; 'reset': full recompute + scroll anchoring.
  const layoutCacheRef = useRef<{
    positions: PositionEntry[]
    columns: PositionEntry[][]
    columnHeights: number[]
    columnCount: number
    columnWidth: number
    itemIds: (number | string)[]
    containerWidth: number
    scale: string
    gap: number
    forceColumns: number | undefined
    footerHeightOverride: number | undefined
    totalHeight: number
  }>({
    positions: [],
    columns: [],
    columnHeights: [],
    columnCount: 0,
    columnWidth: 0,
    itemIds: [],
    containerWidth: 0,
    scale: '',
    gap: 0,
    forceColumns: undefined,
    footerHeightOverride: undefined,
    totalHeight: 0,
  })

  const scrollAnchorRef = useRef<{
    anchorItemId: number | string | null
    anchorOffsetFromViewport: number
    needsRestore: boolean
  }>({ anchorItemId: null, anchorOffsetFromViewport: 0, needsRestore: false })

  const layout = useMemo(() => {
    if (debouncedContainerWidth === 0) return { positions: [] as PositionEntry[], columns: [] as PositionEntry[][], totalHeight: 0 }

    const config = SCALE_CONFIG[scale]

    let columnCount = forceColumns || Math.floor((debouncedContainerWidth + gap) / (config.minColumnWidth + gap))

    if (!forceColumns) {
      if (isMobile) {
        if (scale === "small") columnCount = 3
        else if (scale === "medium") columnCount = 2
        else if (scale === "large") columnCount = 1
      } else {
        columnCount = Math.max(1, columnCount)
      }
    }

    const columnWidth = Math.floor((debouncedContainerWidth - (columnCount - 1) * gap) / columnCount)

    const MAX_ASPECT_RATIO = 2.5
    const cache = layoutCacheRef.current

    const paramsMatch = (
      cache.columnCount === columnCount &&
      cache.columnWidth === columnWidth &&
      cache.scale === scale &&
      cache.containerWidth === debouncedContainerWidth &&
      cache.gap === gap &&
      cache.forceColumns === forceColumns &&
      cache.footerHeightOverride === footerHeightOverride
    )

    // The whole id prefix is checked: items can disappear from the middle (a filter resolving late).
    let cacheStrategy: 'same' | 'append' | 'reset' = 'reset'

    if (paramsMatch && cache.itemIds.length > 0 && items.length >= cache.itemIds.length) {
      let prefixMatches = true
      for (let i = 0; i < cache.itemIds.length; i++) {
        if (items[i]?.id !== cache.itemIds[i]) {
          prefixMatches = false
          break
        }
      }

      if (prefixMatches) cacheStrategy = items.length === cache.itemIds.length ? 'same' : 'append'
    }

    // Into the shortest column; `cols` lets visibleItems binary-search per column.
    const layoutItem = (item: BooruPost, index: number, colHeights: number[], cols: PositionEntry[][]): PositionEntry => {
      const minHeight = Math.min(...colHeights)
      const columnIndex = colHeights.indexOf(minHeight)

      const imgWidth = item.width || 200
      const imgHeight = item.height || 300
      let aspectRatio = imgHeight / imgWidth
      if (aspectRatio > MAX_ASPECT_RATIO) aspectRatio = MAX_ASPECT_RATIO

      const imageDisplayHeight = columnWidth * aspectRatio
      const itemHeight = imageDisplayHeight + (footerHeightOverride ?? config.footerHeight)

      const pos: PositionEntry = {
        x: columnIndex * (columnWidth + gap),
        y: minHeight,
        width: columnWidth,
        height: itemHeight,
        item,
        index,
      }

      colHeights[columnIndex] += itemHeight + gap
      cols[columnIndex].push(pos)
      return pos
    }

    let positions: PositionEntry[]
    let columnHeights: number[]
    let columns: PositionEntry[][]

    if (cacheStrategy === 'same') {
      return { positions: cache.positions, columns: cache.columns, totalHeight: cache.totalHeight }

    } else if (cacheStrategy === 'append') {
      positions = [...cache.positions]
      columnHeights = [...cache.columnHeights]
      columns = cache.columns.map(col => [...col])

      for (let i = cache.itemIds.length; i < items.length; i++) {
        positions.push(layoutItem(items[i], i, columnHeights, columns))
      }

    } else {
      // A pure reorder (same ids) skips scroll anchoring, which would fight the FLIP, and snapshots
      // the old positions instead.
      let isPureReorder = false
      if (cache.itemIds.length > 0 && cache.itemIds.length === items.length) {
        const prevIdSet = new Set(cache.itemIds)
        isPureReorder = items.every(item => prevIdSet.has(item.id))
      }

      if (isPureReorder) {
        prevPositionsByIdRef.current = new Map(
          cache.positions.map(p => [p.item.id, { x: p.x, y: p.y }])
        )
      } else {
        prevPositionsByIdRef.current = null

        if (cache.positions.length > 0 && typeof window !== 'undefined' && containerRef.current) {
          const scrollEl = scrollContainerRef?.current ?? null
          const scrollTop = scrollEl ? scrollEl.scrollTop : window.scrollY
          // Inside a scroll container the positions are relative to it.
          const containerTop = scrollEl ? 0 : containerRef.current.offsetTop
          const relativeScroll = scrollTop - containerTop

          for (const pos of cache.positions) {
            if (pos.y + pos.height > relativeScroll) {
              scrollAnchorRef.current = {
                anchorItemId: pos.item.id,
                anchorOffsetFromViewport: pos.y - relativeScroll,
                needsRestore: true,
              }
              break
            }
          }
        }
      }

      columnHeights = new Array(columnCount).fill(0)
      positions = []
      columns = Array.from({ length: columnCount }, () => [] as PositionEntry[])

      for (let i = 0; i < items.length; i++) {
        positions.push(layoutItem(items[i], i, columnHeights, columns))
      }
    }

    const totalHeight = columnHeights.length > 0 ? Math.max(...columnHeights) : 0

    cache.positions = positions
    cache.columns = columns
    cache.columnHeights = columnHeights
    cache.columnCount = columnCount
    cache.columnWidth = columnWidth
    cache.itemIds = items.map(item => item.id)
    cache.containerWidth = debouncedContainerWidth
    cache.scale = scale
    cache.gap = gap
    cache.forceColumns = forceColumns
    cache.footerHeightOverride = footerHeightOverride
    cache.totalHeight = totalHeight

    return { positions, columns, totalHeight }
  }, [items, debouncedContainerWidth, scale, gap, isMobile, forceColumns, footerHeightOverride, scrollContainerRef])

  // Restores the scroll anchor before paint, so the user never sees the jump.
  React.useLayoutEffect(() => {
    const anchor = scrollAnchorRef.current
    if (!anchor.needsRestore || anchor.anchorItemId === null || !containerRef.current) {
      return
    }
    anchor.needsRestore = false

    const newPos = layout.positions.find(pos => pos.item.id === anchor.anchorItemId)
    if (!newPos) return

    const scrollEl = scrollContainerRef?.current ?? null
    if (scrollEl) {
      const targetScroll = newPos.y - anchor.anchorOffsetFromViewport
      if (Math.abs(scrollEl.scrollTop - targetScroll) > 2) {
        scrollEl.scrollTop = targetScroll
      }
    } else {
      const containerTop = containerRef.current.offsetTop
      const targetScroll = containerTop + newPos.y - anchor.anchorOffsetFromViewport
      if (Math.abs(window.scrollY - targetScroll) > 2) {
        window.scrollTo({ top: targetScroll, behavior: 'instant' as ScrollBehavior })
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout])

  // Cleared after the items read it, so a later render with the same layout doesn't replay the FLIP.
  useEffect(() => {
    prevPositionsByIdRef.current = null
  }, [layout])

  // Within a column items don't overlap, so `y + height` increases and a binary search finds the first visible one.
  const visibleItems = useMemo(() => {
    if (!containerRef.current || layout.positions.length === 0) return layout.positions

    const scrollTop = scrollTopRef.current
    const containerTop = scrollContainerRef?.current ? 0 : containerRef.current.offsetTop
    const overscan = isMobile ? OVERSCAN_MOBILE : OVERSCAN_DESKTOP
    const renderTop = Math.max(0, scrollTop - containerTop - overscan)
    const renderBottom = scrollTop - containerTop + windowHeight + overscan

    const result: PositionEntry[] = []
    for (const col of layout.columns) {
      let lo = 0
      let hi = col.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (col[mid].y + col[mid].height > renderTop) hi = mid
        else lo = mid + 1
      }
      for (let i = lo; i < col.length; i++) {
        const pos = col[i]
        if (pos.y >= renderBottom) break
        result.push(pos)
      }
    }
    return result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.columns, scrollBucket, windowHeight, isMobile])

  return (
    <ul
      ref={containerRef}
      className="relative w-full"
      style={{ height: layout.totalHeight }}
      aria-label={t("results.countAria", { count: items.length })}
    >
      {visibleItems.map((pos) => (
        <MasonryItem
          key={`${(pos.item as any)._provider || (pos.item as any).provider || "post"}-${pos.item.id}`}
          pos={pos}
          renderItem={renderItem}
          isInitial={showInitialAnimation || (newItemAnimIds !== null && newItemAnimIds.has(pos.item.id))}
          fromPos={prevPositionsByIdRef.current?.get(pos.item.id) ?? null}
          isExpanded={expandedItemId != null && pos.item.id === expandedItemId}
        />
      ))}
    </ul>
  )
}
