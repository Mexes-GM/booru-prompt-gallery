"use client"

import { motion } from "framer-motion"
import { Search, Shield, Ban, Zap, Ghost, Clock } from "lucide-react"
import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n/use-i18n"

interface NoResultsStateProps {
  className?: string;
  /** Safe rating on: the NSFW reason can switch it. Omit for an
   *  informational card (e.g. the extension sidepanel). */
  isSafeFilterActive?: boolean;
  onToggleRatingFilter?: () => void;
  blacklistCount?: number;
  onClearBlacklist?: () => void;
  onRetry?: () => void;
}

interface Reason {
  type: string
  title: string
  description: string
  icon: typeof Search
  colorClass: string
  bgClass: string
  /** Only for reasons with a safe one-click fix. */
  action?: { label: string; onClick: () => void }
}

export function NoResultsState({
  className,
  isSafeFilterActive,
  onToggleRatingFilter,
  blacklistCount = 0,
  onClearBlacklist,
  onRetry,
}: NoResultsStateProps) {
  const { t } = useI18n()
  const reasons: Reason[] = [
    {
      type: 'nsfw',
      title: isSafeFilterActive ? t('noResults.safeTitle') : t('noResults.ratingTitle'),
      description: isSafeFilterActive
        ? t('noResults.safeDescription')
        : t('noResults.ratingDescription'),
      icon: Shield,
      colorClass: 'text-success-text',
      bgClass: 'bg-success-soft border-success-border',
      action: isSafeFilterActive && onToggleRatingFilter
        ? { label: t('noResults.showNsfw'), onClick: onToggleRatingFilter }
        : undefined,
    },
    {
      type: 'blacklist',
      title: t('noResults.blacklistTitle'),
      description: blacklistCount > 0
        ? t(blacklistCount === 1 ? 'noResults.blacklistDescriptionOne' : 'noResults.blacklistDescriptionOther', { count: blacklistCount })
        : t('noResults.blacklistDescriptionEmpty'),
      icon: Ban,
      colorClass: 'text-destructive-text',
      bgClass: 'bg-destructive-soft border-destructive-border',
      action: blacklistCount > 0 && onClearBlacklist
        ? { label: t('noResults.clearBlacklist'), onClick: onClearBlacklist }
        : undefined,
    },
    {
      type: 'opposites',
      title: t('noResults.conflictsTitle'),
      description: t('noResults.conflictsDescription'),
      icon: Zap,
      colorClass: 'text-warning-text',
      bgClass: 'bg-warning-soft border-warning-border',
    },
    {
      type: 'missing',
      title: t('noResults.unknownTitle'),
      description: t('noResults.unknownDescription'),
      icon: Ghost,
      colorClass: 'text-muted-foreground',
      bgClass: 'bg-muted/50 border-border',
    },
    {
      type: 'ratelimit',
      title: t('noResults.busyTitle'),
      description: onRetry
        ? t('noResults.busyDescriptionRetry')
        : t('noResults.busyDescription'),
      icon: Clock,
      colorClass: 'text-warning-text',
      bgClass: 'bg-warning-soft border-warning-border',
      action: onRetry ? { label: t('noResults.retry'), onClick: onRetry } : undefined,
    },
  ]
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
      },
    },
  }

  const itemVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: {
      opacity: 1,
      y: 0,
    },
  }

  return (
    <motion.div
      className={cn(
        'text-center py-8 px-4 sm:py-12 sm:px-6 w-full max-w-4xl mx-auto',
        className
      )}
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={itemVariants} className="mb-10">
        <div className="flex justify-center mb-4">
          <div className="p-4 rounded-full bg-gradient-to-br from-primary/10 to-primary/5 text-primary-text">
            <Search className="w-8 h-8 sm:w-10 sm:h-10" />
          </div>
        </div>
        <h2 className="text-2xl sm:text-3xl font-bold mb-3 text-foreground">
          {t('noResults.title')}
        </h2>
        <p className="text-base sm:text-lg text-muted-foreground max-w-xl mx-auto">
          {t('noResults.intro')}
        </p>
      </motion.div>

      <motion.div
        variants={itemVariants}
        className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left"
      >
        {reasons.map((reason) => {
          const Icon = reason.icon
          const isActionable = Boolean(reason.action)
          const content = (
            <div className="flex items-start gap-4">
              <div className={cn("p-2 rounded-lg bg-background shadow-sm", reason.colorClass)}>
                <Icon className="w-6 h-6 sm:w-5 sm:h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-foreground mb-1">
                  {reason.title}
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {reason.description}
                </p>
                {reason.action && (
                  <span className="inline-block mt-2 text-xs font-semibold underline decoration-dotted underline-offset-2">
                    {reason.action.label}
                  </span>
                )}
              </div>
            </div>
          )

          const sharedClassName = cn(
            "p-4 sm:p-5 rounded-xl border transition-all duration-300",
            reason.bgClass,
            isActionable
              ? "hover:scale-[1.02] hover:shadow-md cursor-pointer text-left w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              : "hover:scale-[1.01]"
          )

          return isActionable ? (
            <button
              key={reason.type}
              type="button"
              onClick={reason.action!.onClick}
              className={sharedClassName}
            >
              {content}
            </button>
          ) : (
            <div key={reason.type} className={sharedClassName}>
              {content}
            </div>
          )
        })}
      </motion.div>
    </motion.div>
  )
}
