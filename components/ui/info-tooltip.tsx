"use client";

import * as React from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { motion } from "framer-motion";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

// Radix Tooltip only opens on hover/focus, so touch devices get a tap Popover instead.
function useCoarsePointer() {
  const [coarse, setCoarse] = React.useState(false);

  React.useEffect(() => {
    const mq = window.matchMedia("(hover: none), (pointer: coarse)");
    const update = () => setCoarse(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return coarse;
}

interface InfoTooltipProps {
  children: React.ReactNode;
  title: string;
  description: React.ReactNode;
  visual?: React.ReactNode;
  delayDuration?: number;
  side?: "top" | "bottom" | "left" | "right";
  /** Extra classes for the content panel. */
  className?: string;
  /** Hide the Info icon and use children as the trigger. */
  hideIcon?: boolean;
  triggerClassName?: string;
}

export function InfoTooltip({
  children,
  title,
  description,
  visual,
  delayDuration = 500,
  side = "top",
  className,
  hideIcon = false,
  triggerClassName,
}: InfoTooltipProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const coarse = useCoarsePointer();
  const panelId = React.useId();

  const panelClassName = cn(
    "p-0 w-[340px] sm:w-[380px] bg-background border-border shadow-xl rounded-xl z-[9999]",
    className
  );

  const panel = (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 25, delay: 0.05 }}
      className="flex flex-col overflow-hidden rounded-xl"
    >
      {visual && (
        <div className="bg-muted/50 flex items-center justify-center p-3 sm:p-4 border-b border-border/40 relative">
          <div className="absolute inset-0 bg-gradient-to-t from-background/30 to-transparent pointer-events-none" />
          <div className="relative z-10 w-full">{visual}</div>
        </div>
      )}

      <div className="p-4 flex flex-col gap-1.5">
        <h4 className="text-[13px] font-semibold text-foreground tracking-tight">
          {title}
        </h4>
        <div className="text-xs text-muted-foreground leading-relaxed">
          {description}
        </div>
      </div>
    </motion.div>
  );

  // With hideIcon the children are usually an interactive control; on touch, don't hijack its tap.
  if (hideIcon) {
    if (coarse) return <>{children}</>;

    return (
      <TooltipProvider delayDuration={delayDuration}>
        <Tooltip open={isOpen} onOpenChange={setIsOpen}>
          <TooltipTrigger asChild>{children}</TooltipTrigger>
          <TooltipContent side={side} sideOffset={8} className={panelClassName}>
            {isOpen && panel}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  // Only the icon is the tap target, so children (labels, controls) aren't nested in a button.
  if (coarse) {
    return (
      <span className={cn("inline-flex items-center gap-1.5", triggerClassName)}>
        {children}
        <Popover open={isOpen} onOpenChange={setIsOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={title}
              onClick={(e) => e.stopPropagation()}
              className="touch-hit relative p-1 -m-1 touch-manipulation text-faint-foreground transition-colors hover:text-primary-text"
            >
              <Info className="w-4 h-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent side={side} sideOffset={8} className={panelClassName}>
            {panel}
          </PopoverContent>
        </Popover>
      </span>
    );
  }

  // The icon is a real button so keyboard focus opens it (focus bubbles to the trigger span);
  // it points at the panel itself because Radix only describes the span.
  return (
    <TooltipProvider delayDuration={delayDuration}>
      <Tooltip open={isOpen} onOpenChange={setIsOpen}>
        <TooltipTrigger asChild>
          <span className={cn("cursor-help inline-flex items-center gap-1.5", triggerClassName)}>
            {children}
            <button
              type="button"
              aria-label={title}
              aria-describedby={isOpen ? panelId : undefined}
              className="cursor-help rounded-sm text-faint-foreground transition-colors hover:text-primary-text focus-ring"
            >
              <Info className="w-4 h-4" />
            </button>
          </span>
        </TooltipTrigger>
        <TooltipContent id={panelId} side={side} sideOffset={8} className={panelClassName}>
          {isOpen && panel}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
