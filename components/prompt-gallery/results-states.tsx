"use client"

import { Button } from "@/components/ui/button"
import { InfiniteScrollTrigger } from "@/components/ui/infinite-scroll-trigger"
import { NoResultsState } from "@/components/prompt-gallery/no-results-state"
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react"
import { useI18n } from "@/lib/i18n/use-i18n"

interface FavoritesProgress {
  loaded: number
  total: number
}

interface ResultsStatesProps {
  filteredPostsLength: number
  showFavorites: boolean
  /** Gates the infinite scroll: it loads the regular search, and those posts could
   *  collide with History's by id in MasonryGrid (duplicated card). */
  showHistory: boolean
  activeFavoriteFolder: string | null | 'all' | 'artists'

  isLoading: boolean
  isLoadingMore: boolean
  noMoreResults: boolean
  loadMoreError: boolean
  loadMore: () => void
  /** Client-side burst throttle tripped (too many page loads in a short window). */
  scrollLimited: boolean
  /** Per-session page cap reached. */
  sessionCapReached: boolean

  favsIsLoading: boolean
  favsIsRefreshing: boolean
  favoritesError: string | null
  postsError: boolean
  favoritesProgress: FavoritesProgress
  retryLoadFavorites: () => void

  imageRateLimited: boolean
  onResumeScroll: () => void

  isSafeFilterActive: boolean
  onToggleRatingFilter: () => void
  blacklistCount: number
  onClearBlacklist: () => void
  onRetrySearch: () => void
}

function RetryNotice({ message, className, label, onClick }: { message: string; className: string; label: string; onClick: () => void }) {
  return (
    <div className="space-y-2">
      <p className={`text-sm ${className}`}>{message}</p>
      <Button
        onClick={onClick}
        variant="outline"
        className="gap-2"
      >
        <RefreshCw className="w-4 h-4" />
        {label}
      </Button>
    </div>
  )
}

/** Everything below the results grid that isn't a post card. */
export function ResultsStates({
  filteredPostsLength,
  showFavorites,
  showHistory,
  activeFavoriteFolder,
  isLoading,
  isLoadingMore,
  noMoreResults,
  loadMoreError,
  loadMore,
  scrollLimited,
  sessionCapReached,
  favsIsLoading,
  favsIsRefreshing,
  favoritesError,
  postsError,
  favoritesProgress,
  retryLoadFavorites,
  imageRateLimited,
  onResumeScroll,
  isSafeFilterActive,
  onToggleRatingFilter,
  blacklistCount,
  onClearBlacklist,
  onRetrySearch,
}: ResultsStatesProps) {
  const { t } = useI18n()
  const isArtists = activeFavoriteFolder === 'artists'
  const favsBusy = favsIsLoading || favsIsRefreshing
  const favoritesPercent = Math.round((favoritesProgress.loaded / favoritesProgress.total) * 100)

  return (
    <>
      {filteredPostsLength > 0 && !showFavorites && !showHistory && !isArtists && (
        // min-h fits the tallest footer state, so switching states doesn't move the page footer.
        <div className="text-center pb-8 min-h-[10.5rem] flex flex-col justify-center">
          {sessionCapReached ? (
            <div className="space-y-1 max-w-xs mx-auto">
              <p className="text-sm text-warning-text">
                {t('results.sessionCapTitle')}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('results.sessionCapHint')}
              </p>
            </div>
          ) : !loadMoreError && !imageRateLimited ? (
            scrollLimited ? (
              <div className="flex flex-col items-center gap-3 w-full max-w-xs mx-auto">
                <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                  <div className="w-1/4 h-full bg-warning rounded-full animate-indeterminate-bar [content-visibility:auto]" />
                </div>
                <p className="text-sm text-warning-text">
                  {t('results.scrollingTooFast')}
                </p>
              </div>
            ) : (
              <InfiniteScrollTrigger
                onIntersect={loadMore}
                hasNextPage={!noMoreResults && !imageRateLimited}
                isLoading={isLoadingMore}
                error={loadMoreError}
                loadedCount={filteredPostsLength}
              />
            )
          ) : imageRateLimited ? (
            <RetryNotice
              message={t('results.imagesFailed')}
              className="text-warning-text"
              label={t('results.resumeLoading')}
              onClick={onResumeScroll}
            />
          ) : (
            <RetryNotice
              message={t('results.loadMoreFailed')}
              className="text-destructive-text"
              label={t('results.retry')}
              onClick={loadMore}
            />
          )}

          {noMoreResults && !loadMoreError && !imageRateLimited && !sessionCapReached && (
            <p className="text-muted-foreground text-sm py-4">
              {t('results.endOfResults')}
            </p>
          )}
        </div>
      )}

      {/* Initial load only. min-h-screen holds the grid's space so the footer
          doesn't flash under the spinner and jump when the first page renders. */}
      {((isLoading && filteredPostsLength === 0 && !showFavorites && !showHistory) || (showFavorites && favsBusy && filteredPostsLength === 0 && !isArtists)) && (
        <div className="text-center py-12 min-h-screen">
          {showFavorites && favoritesProgress.total > 0 ? (
            <>
              <div className="w-full max-w-xs mx-auto mb-3">
                <div className="w-full bg-muted rounded-full h-2.5 overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${favoritesPercent}%` }}
                  />
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                {t('gallery.loading.favorites')}{" "}
                <span className="font-medium text-foreground">
                  {favoritesProgress.loaded}
                </span>
                {" / "}
                {favoritesProgress.total}
                {favoritesProgress.loaded > 0 && (
                  <span className="text-xs ml-1">
                    ({favoritesPercent}%)
                  </span>
                )}
              </p>
            </>
          ) : (
            <>
              <Loader2 className="w-8 h-8 animate-spin mx-auto text-primary-text" />
              <p className="mt-4">{t('common.loading')}</p>
            </>
          )}
        </div>
      )}

      {showFavorites && filteredPostsLength === 0 && !isArtists && !favsBusy && (favoritesError || postsError) && (
        <div className="text-center py-12 px-4">
          <AlertTriangle className="w-10 h-10 mx-auto text-warning-text mb-3" />
          {favoritesError ? (
            <>
              <p className="text-lg font-medium mb-1">{t('results.favoritesErrorTitle')}</p>
              <p className="text-sm text-muted-foreground mb-4">{t('results.favoritesErrorHint')}</p>
            </>
          ) : (
            <>
              <p className="text-lg font-medium mb-1">{t('results.favoritePostsErrorTitle')}</p>
              <p className="text-sm text-muted-foreground mb-4">{t('results.favoritePostsErrorHint')}</p>
            </>
          )}
          <Button onClick={retryLoadFavorites} variant="outline" className="gap-2">
            <RefreshCw className="w-4 h-4" />
            {t('results.retry')}
          </Button>
        </div>
      )}

      {!isLoading && !favsBusy && filteredPostsLength === 0 && !showHistory && !isArtists && !favoritesError && !postsError && (
        <>
          {showFavorites ? (
            <div className="text-center py-12 px-4">
              <p className="text-lg font-medium">{t('results.noFavorites')}</p>
            </div>
          ) : (
            <NoResultsState
              isSafeFilterActive={isSafeFilterActive}
              onToggleRatingFilter={onToggleRatingFilter}
              blacklistCount={blacklistCount}
              onClearBlacklist={onClearBlacklist}
              onRetry={onRetrySearch}
            />
          )}
        </>
      )}
    </>
  )
}
