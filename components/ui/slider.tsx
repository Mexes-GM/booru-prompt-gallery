"use client"

import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"

import { cn } from "@/lib/utils"

// Radix doesn't expose a dragging data attribute, so data-dragging is driven from pointer events.
const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>
>(({ className, onPointerDown, ...props }, ref) => {
  const [dragging, setDragging] = React.useState(false)

  React.useEffect(() => {
    if (!dragging) return
    const stop = () => setDragging(false)
    window.addEventListener("pointerup", stop)
    window.addEventListener("pointercancel", stop)
    return () => {
      window.removeEventListener("pointerup", stop)
      window.removeEventListener("pointercancel", stop)
    }
  }, [dragging])

  return (
    <SliderPrimitive.Root
      ref={ref}
      data-dragging={dragging || undefined}
      onPointerDown={(e) => {
        setDragging(true)
        onPointerDown?.(e)
      }}
      className={cn(
        "group relative flex w-full touch-none select-none items-center",
        // Radix's thumb wrapper (carrying --radix-slider-thumb-transform) isn't reachable via
        // className/asChild. It moves via left/right (its transform only centers), so transition
        // the inset to make stepped jumps glide.
        "[&_[style*=radix-slider-thumb-transform]]:transition-[left,right]",
        "[&_[style*=radix-slider-thumb-transform]]:duration-150",
        "[&_[style*=radix-slider-thumb-transform]]:ease-[cubic-bezier(0.23,1,0.32,1)]",
        // Dropped during a drag so the thumb tracks the pointer with zero lag.
        "data-[dragging]:[&_[style*=radix-slider-thumb-transform]]:transition-none",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        className={cn(
          "relative h-1.5 w-full grow overflow-hidden rounded-full bg-secondary",
          "shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--foreground)_9%,transparent)]",
          "transition-[height] duration-150 ease-[cubic-bezier(0.4,0,0.2,1)]",
          "group-focus-within:h-2 group-data-[dragging]:h-2"
        )}
      >
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-linear-to-r from-primary/70 to-primary" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={props["aria-label"]}
        aria-valuenow={props.value ? props.value[0] : props.defaultValue ? props.defaultValue[0] : undefined}
        aria-valuemin={props.min}
        aria-valuemax={props.max}
        className={cn(
          "relative grid h-5 w-5 place-items-center rounded-full border border-primary/50",
          "bg-[radial-gradient(circle_at_50%_30%,var(--background),var(--secondary))]",
          "shadow-[0_1px_3px_color-mix(in_oklab,var(--foreground)_12%,transparent),0_0_0_3px_color-mix(in_oklab,var(--primary)_10%,transparent)]",
          "transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
          "group-data-[dragging]:transition-none",
          "group-data-[dragging]:scale-125 group-data-[dragging]:shadow-[0_2px_8px_color-mix(in_oklab,var(--foreground)_16%,transparent),0_0_0_6px_color-mix(in_oklab,var(--primary)_18%,transparent)]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "disabled:pointer-events-none disabled:opacity-50"
        )}
      >
        <span className="h-1.5 w-1.5 rounded-full transition-colors duration-200 bg-primary" />
      </SliderPrimitive.Thumb>
    </SliderPrimitive.Root>
  )
})
Slider.displayName = SliderPrimitive.Root.displayName

export { Slider }
