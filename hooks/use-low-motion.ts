import { useReducedMotion } from "framer-motion"
import { useIsMobile } from "@/hooks/use-mobile"

/**
 * True when animations should be minimized: reduced-motion preference or a mobile device
 * (infinite loops, animated `backdrop-filter` and gradient repaints jank on mobile GPUs).
 */
export function useLowMotion(): boolean {
  const prefersReducedMotion = useReducedMotion()
  const isMobile = useIsMobile()
  return !!prefersReducedMotion || isMobile
}
