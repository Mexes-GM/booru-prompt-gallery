"use client"

const LINKS = [
  { href: "/about", label: "About" },
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
]

export function GalleryFooter() {
  return (
    <footer className="mt-12 py-8 border-t border-border/40">
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4 max-sm:pointer-coarse:gap-1 sm:gap-8 text-sm text-muted-foreground">
        {LINKS.map(({ href, label }) => (
          <a key={href} href={href} className="pointer-coarse:px-2 pointer-coarse:py-3 hover:text-primary-text transition-colors">{label}</a>
        ))}
        <span>&copy; {new Date().getFullYear()} Booru Prompt Gallery</span>
      </div>
    </footer>
  )
}
