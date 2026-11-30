"use client"

// Decorative loops (the steps beside them say the same); reduced motion shows the poster.
import { useReducedMotion } from "framer-motion"

export function SetupLoop({ name }: { name: "install" | "publish" }) {
  const reduced = useReducedMotion()
  const src = `/comfyui-setup/${name}`
  return (
    <div aria-hidden className="pointer-events-none select-none overflow-hidden rounded-xl border border-border/70 bg-muted/30">
      {reduced ? (
        // eslint-disable-next-line @next/next/no-img-element -- a static poster from public/, no optimization needed
        <img src={`${src}.jpg`} alt="" width={960} height={480} className="block aspect-[2/1] w-full" />
      ) : (
        <video
          className="block aspect-[2/1] w-full"
          poster={`${src}.jpg`}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          disablePictureInPicture
          disableRemotePlayback
        >
          <source src={`${src}.webm`} type="video/webm" />
          <source src={`${src}.mp4`} type="video/mp4" />
        </video>
      )}
    </div>
  )
}
