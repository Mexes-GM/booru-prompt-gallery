// Client IP for rate limits. Netlify appends to a client-sent x-forwarded-for, so a forged
// left-most value would get a fresh bucket each time: each platform's own edge header is
// read instead. The platform comes from the environment, not from headers a client can forge.

interface HeaderSource {
  get(name: string): string | null
}

function firstForwarded(headers: HeaderSource): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null
}

export function getClientIp(headers: HeaderSource, fallback = "anonymous"): string {
  if (process.env.VERCEL === "1") {
    // Vercel sets both from the real TCP peer and discards client values.
    return headers.get("x-real-ip")?.trim() || firstForwarded(headers) || fallback
  }

  // Netlify's edge sets this one; without it (local dev, self-hosting) x-forwarded-for is all there is.
  return headers.get("x-nf-client-connection-ip")?.trim() || firstForwarded(headers) || fallback
}
