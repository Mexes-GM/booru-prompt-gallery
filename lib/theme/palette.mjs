// The app's palette: hues, neutrals and contrast targets. The colors in use are the @theme-tokens
// block of app/globals.css; the generator that writes it (plus lib/theme/tokens.generated.ts and
// extension/sidepanel.html) is not in this repository, and the shared lightness and chroma
// of the roles below don't match its last output.
// Values are OKLCH: [L (0–1), C (chroma), H (hue in degrees)].

/**
 * Surfaces, text and brand. The generator adds --primary-text (the brand color adjusted
 * for readable text). `faint-foreground` is one step below muted-foreground (separators,
 * counters, placeholders): AA on background and card but not on muted, where
 * muted-foreground goes. It replaces `text-muted-foreground/NN`, which drops below 4.5:1.
 */
export const neutrals = {
  light: {
    background: [0.95, 0.012, 250],
    foreground: [0.22, 0.025, 253],
    card: [0.97, 0.014, 250],
    "card-foreground": [0.22, 0.025, 253],
    popover: [0.97, 0.014, 250],
    "popover-foreground": [0.22, 0.025, 253],
    primary: [0.34, 0.075, 150],
    "primary-foreground": [1, 0, 0],
    secondary: [0.9, 0.014, 250],
    "secondary-foreground": [0.24, 0.02, 253],
    muted: [0.885, 0.016, 250],
    "muted-foreground": [0.46, 0.022, 252],
    "faint-foreground": [0.52, 0.02, 252],
    accent: [0.885, 0.016, 250],
    "accent-foreground": [0.24, 0.02, 253],
    border: [0.83, 0.02, 248],
    input: [0.83, 0.02, 248],
    ring: [0.34, 0.075, 150],
  },
  dark: {
    background: [0.27, 0.022, 250],
    foreground: [0.94, 0.014, 248],
    card: [0.305, 0.024, 250],
    "card-foreground": [0.94, 0.014, 248],
    popover: [0.305, 0.024, 250],
    "popover-foreground": [0.94, 0.014, 248],
    primary: [0.64, 0.11, 150],
    "primary-foreground": [0.2, 0.02, 250],
    secondary: [0.35, 0.022, 250],
    "secondary-foreground": [0.94, 0.014, 248],
    muted: [0.37, 0.022, 250],
    "muted-foreground": [0.78, 0.02, 250],
    "faint-foreground": [0.68, 0.02, 250],
    accent: [0.37, 0.022, 250],
    "accent-foreground": [0.94, 0.014, 248],
    border: [0.4, 0.024, 250],
    input: [0.4, 0.024, 250],
    ring: [0.58, 0.09, 150],
  },
}

/**
 * Lightness and chroma shared by every role, which only brings its hue, so all weigh the
 * same visually. `solid` is for fills; `text` for text and icons on neutral surfaces,
 * adjusted until it meets `minContrast` on background and card. Chroma is reduced when a
 * color leaves the sRGB gamut.
 */
export const ramps = {
  light: { solid: { l: 0.63, c: 0.125 }, text: { l: 0.44, c: 0.135 }, minContrast: 4.5 },
  dark: { solid: { l: 0.72, c: 0.135 }, text: { l: 0.8, c: 0.125 }, minContrast: 4.5 },
}

/**
 * Text on the UI's tinted fills (`bg-{tint}/{alpha}` over each `over` surface), measured on
 * the composited color. The generator adjusts --primary-text to pass here too and fails
 * below `minContrast`. `faint-foreground` is left out on purpose (it fails on muted).
 */
export const tintedPairs = [
  // Active tabs, chips and the hero specimen's diff.
  { fg: "primary-text", tint: "primary", alpha: [10, 15], over: ["background", "card"] },
  // Folder tabs (bg-muted/60), bg-muted/40 boxes and muted fills.
  { fg: "muted-foreground", tint: "muted", alpha: [40, 60, 100], over: ["background", "card"] },
]

/**
 * UI component boundaries (WCAG 1.4.11, ≥ 3:1). The off switch track (`bg-input`) falls
 * short on its own, so its border uses `border-faint-foreground`.
 */
export const uiBoundaryMinContrast = 3
export const uiBoundaries = [{ color: "faint-foreground", over: ["background", "card"] }]

/** Percent of the role color mixed with transparent for tinted fills and borders. */
export const mix = {
  light: { soft: 10, border: 30 },
  dark: { soft: 16, border: 40 },
}

/**
 * Each role generates --X (solid), --X-foreground (text on the solid), --X-text (text on
 * surfaces) and, in Tailwind, X-soft / X-border. `solid` sets the solid by hand per theme;
 * `solidL` only its lightness: ambers turn brown at mid lightness, so they use a light
 * solid (the generator gives them dark text).
 */
const AMBER_SOLID_L = { light: 0.78, dark: 0.78 }

// Hue wheel: the 5 tag-* hues follow Danbooru; the other roles fill the gaps. 258°-322°
// (indigo/violet/magenta) is off limits except for copyright, which is Danbooru's own
// magenta. Around ~100-210° the eye tells hues apart worst (wider MacAdam ellipses), so
// the category hues there are never direct neighbours: equipment sits between clothing
// and creature, and scenery stays away from pose, so Pack Builder's axes don't blur.
export const roles = {
  // System states
  destructive: { group: "status", label: "Error / destructivo", hue: 35 },
  success: { group: "status", label: "Éxito", hue: 164 },
  warning: { group: "status", label: "Aviso", hue: 81, solidL: AMBER_SOLID_L },
  info: { group: "status", label: "Información", hue: 246 },

  // Danbooru tag types (Danbooru's own convention)
  "tag-general": { group: "tag", label: "General", hue: 255 },
  "tag-artist": { group: "tag", label: "Artist", hue: 25 },
  "tag-copyright": { group: "tag", label: "Copyright", hue: 325 },
  "tag-character": { group: "tag", label: "Character", hue: 145 },
  "tag-meta": { group: "tag", label: "Meta", hue: 60 },

  // Prompt categories ("other" uses the muted neutrals).
  "cat-appearance": { group: "category", label: "Appearance", hue: 45 },
  "cat-scenery": { group: "category", label: "Scenery", hue: 123 },
  "cat-clothing": { group: "category", label: "Clothing", hue: 178 },
  "cat-equipment": { group: "category", label: "Equipment", hue: 192 },
  "cat-creature": { group: "category", label: "Creature", hue: 206 },
  "cat-pose": { group: "category", label: "Pose", hue: 220 },

  // Mode identity: accents only (icon, active button text, soft fill), never large fills.
  "mode-favorites": { group: "mode", label: "Favoritos", hue: 5 },
  "mode-merge": { group: "mode", label: "Merge", hue: 229 },
  "mode-pack": { group: "mode", label: "Pack", hue: 238 },
  "mode-reverse": { group: "mode", label: "Reverse parser", hue: 15 },
  "mode-teach": { group: "mode", label: "Teach", hue: 355 },
  "mode-convert": { group: "mode", label: "AI Convert", hue: 102, solidL: AMBER_SOLID_L },
}

/** Over images (badges and scrims); the same in both themes. */
export const overlay = {
  overlay: [0.18, 0.02, 265],
  "overlay-foreground": [1, 0, 0],
}
