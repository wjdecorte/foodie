/**
 * Exit Services Panel design tokens: the single source of truth.
 * Georgia interstate signage: green guide header, blue service panels with an
 * inset white keyline, retroreflective neutrals, one reflective yellow reserved
 * for warnings and the selected/current state.
 *
 * `src/tokens.css` and `src/tailwind.css` are GENERATED from this file
 * (`pnpm --filter @askkevin/ui-tokens generate`). Contrast is enforced in
 * `contrast.test.ts` for every foreground/background pair, in both themes.
 */

/** Light theme: evening indoors, phone or laptop; paper-white page, deep sign colours. */
export const lightColors = {
  surface: "#F4F7F5",
  surfaceRaised: "#FFFFFF",
  surfaceSunken: "#E6ECE9",
  ink: "#16211C",
  inkMuted: "#4B5A54",
  border: "#C9D4CF",
  borderStrong: "#697872",
  inputSurface: "#FFFFFF",
  inputBorder: "#5F6E68",
  placeholder: "#58665F",
  link: "#0A56A0",
  guide: "#006B3F",
  onGuide: "#FFFFFF",
  panel: "#0B5EA8",
  onPanel: "#FFFFFF",
  panelKeyline: "#FFFFFF",
  actionPrimary: "#006B3F",
  onActionPrimary: "#FFFFFF",
  warn: "#F6C300",
  onWarn: "#1C1C1C",
  focusRing: "#0B3D75",
  focusRingOnSign: "#FFFFFF",
  selection: "#FFD84D",
  onSelection: "#1C1C1C",
  error: "#B3261E",
  onError: "#FFFFFF",
  success: "#1B6B3A",
  onSuccess: "#FFFFFF",
  info: "#0B5EA8",
  onInfo: "#FFFFFF",
  disabledInk: "#6B7873",
  disabledSurface: "#E3E8E5",
  hoverOverlay: "rgb(22 33 28 / 0.06)",
  activeOverlay: "rgb(22 33 28 / 0.12)",
  skeletonBase: "#E3E9E6",
  skeletonHighlight: "#F1F5F3",
  gradeA: "#1B6B3A",
  onGradeA: "#FFFFFF",
  gradeB: "#2D6A8E",
  onGradeB: "#FFFFFF",
  gradeC: "#A94A00",
  onGradeC: "#FFFFFF",
  gradeF: "#F6C300",
  onGradeF: "#1C1C1C",
  gradeNone: "#DDE3E0",
  onGradeNone: "#2E3B35",
} as const;

export type ColorRole = keyof typeof lightColors;

/**
 * Dark theme: page ground is a blue-green-tinted near-black; the signs stay
 * sign-coloured (lifted just enough to separate from the ground, white lettering,
 * white keyline).
 */
export const darkColors = {
  surface: "#0D1614",
  surfaceRaised: "#15211E",
  surfaceSunken: "#08100E",
  ink: "#E9F1EE",
  inkMuted: "#A2B3AD",
  border: "#27352F",
  borderStrong: "#6F8A81",
  inputSurface: "#0A1311",
  inputBorder: "#7B968D",
  placeholder: "#93A59E",
  link: "#8CC4FF",
  guide: "#007642",
  onGuide: "#FFFFFF",
  panel: "#1566B5",
  onPanel: "#FFFFFF",
  panelKeyline: "#FFFFFF",
  actionPrimary: "#2BA56A",
  onActionPrimary: "#04120B",
  warn: "#F6C300",
  onWarn: "#1C1C1C",
  focusRing: "#8CC4FF",
  focusRingOnSign: "#FFFFFF",
  selection: "#F6C300",
  onSelection: "#1C1C1C",
  error: "#FF8A80",
  onError: "#2A0A08",
  success: "#6FD39A",
  onSuccess: "#05140C",
  info: "#8CC4FF",
  onInfo: "#06182B",
  disabledInk: "#7F928B",
  disabledSurface: "#1D2926",
  hoverOverlay: "rgb(233 241 238 / 0.08)",
  activeOverlay: "rgb(233 241 238 / 0.11)",
  skeletonBase: "#1D2A26",
  skeletonHighlight: "#2A3B36",
  gradeA: "#2BA56A",
  onGradeA: "#04120B",
  gradeB: "#6CB0DA",
  onGradeB: "#06182B",
  gradeC: "#E8893A",
  onGradeC: "#1F0D00",
  gradeF: "#F6C300",
  onGradeF: "#1C1C1C",
  gradeNone: "#2A3833",
  onGradeNone: "#D5E0DB",
} as const satisfies Record<ColorRole, string>;

/**
 * Which focus ring applies where. No single colour reaches 3:1 on both a near-white
 * page and a saturated sign in light theme, so `focusRing` is for page surfaces ONLY
 * and `focusRingOnSign` for sign backgrounds ONLY. The contrast pair table is
 * generated from `focusSurfaces`.
 */
export const focusRingFor = { page: "focusRing", sign: "focusRingOnSign" } as const;
export const focusSurfaces = {
  page: ["surface", "surfaceRaised", "surfaceSunken", "inputSurface"],
  sign: ["panel", "guide", "actionPrimary"],
} as const satisfies Record<keyof typeof focusRingFor, readonly ColorRole[]>;

/**
 * Boundary rule (WCAG 1.4.11): yellow selection/warn fills and all grade badges
 * are < 3:1 against the page, so they ALWAYS carry a 2px keyline in `borderStrong`
 * on page surfaces (`panelKeyline` on panel rows) plus a shape/marker cue.
 */
export const fillKeyline = { color: "borderStrong", onSign: "panelKeyline", width: "keyline" } as const;

/**
 * Non-colour marker treatments for states that are not grades. TS-only: the
 * component layer draws them (they are not emitted as CSS). A state whose fill is
 * under 3:1 against the page must reference one of these (or a `gradeShapes` entry)
 * in the contrast test's NON_COLOR_CUE table.
 */
export const markers = {
  selection: "check",
  warn: "warning-triangle",
} as const;

/** Links are always underlined (colour is never the only cue). Thickness px, offset em. */
export const linkUnderline = { thickness: 1, offset: 0.2 } as const;

/** Grade colour is never the only signal: letter + number + this shape. */
export const gradeShapes = {
  A: "circle",
  B: "shield",
  C: "square",
  F: "warning-diamond",
  none: "dashed-circle",
} as const;

export const fontFamily = {
  sans: '"Overpass", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
} as const;

/** CSS files apps import (Next: in the root layout) to load Overpass, latin 400/600/700. */
export const fontImports = [
  "@fontsource/overpass/latin-400.css",
  "@fontsource/overpass/latin-600.css",
  "@fontsource/overpass/latin-700.css",
] as const;

export const fontWeight = { regular: 400, semibold: 600, bold: 700 } as const;

/** Fixed rem scale (ratio ~1.12-1.2), `size` in rem, `tracking` in em, unitless `lineHeight`. */
export const textScale = {
  xs: { size: 0.75, lineHeight: 1.5, tracking: 0.01 },
  sm: { size: 0.875, lineHeight: 1.5, tracking: 0.005 },
  base: { size: 1, lineHeight: 1.5, tracking: 0 },
  md: { size: 1.125, lineHeight: 1.45, tracking: 0 },
  lg: { size: 1.3125, lineHeight: 1.35, tracking: -0.005 },
  xl: { size: 1.5625, lineHeight: 1.25, tracking: -0.01 },
  "2xl": { size: 1.875, lineHeight: 1.2, tracking: -0.015 },
} as const;

/** Ratings, prices, scores and distances use tabular figures. */
export const numeric = { tabular: "tabular-nums" } as const;

/** 4px base, in rem. Keys are multiples of 4px. */
export const spacing = {
  "0": 0,
  "1": 0.25,
  "2": 0.5,
  "3": 0.75,
  "4": 1,
  "6": 1.5,
  "8": 2,
  "12": 3,
  "16": 4,
} as const;

/** rem, except pill (px). */
export const radius = { sm: 0.25, panel: 0.5, pill: 999 } as const;

/** px. hairline: rules; keyline: the inset white sign border. */
export const borderWidth = { hairline: 1, keyline: 2 } as const;

/** Soft offset+blur only, tinted from ink; never zero-offset halos or hard offsets. */
export const shadow = {
  light: {
    sm: { y: 1, blur: 2, color: "rgb(22 33 28 / 0.14)" },
    md: { y: 6, blur: 16, color: "rgb(22 33 28 / 0.16)" },
  },
  dark: {
    sm: { y: 1, blur: 2, color: "rgb(0 0 0 / 0.45)" },
    md: { y: 6, blur: 16, color: "rgb(0 0 0 / 0.5)" },
  },
} as const;

export const zIndex = { base: 0, sticky: 10, header: 20, overlay: 30, modal: 40, toast: 50 } as const;

/** rem (min-width). */
export const breakpoints = { sm: 40, md: 64, lg: 80 } as const;

/** rem; 44px minimum touch target. */
export const touchTarget = 2.75;

export const motion = {
  /** ms */
  duration: { fast: 150, base: 200, slow: 250 },
  /** exponential ease-out */
  easing: "cubic-bezier(0.16, 1, 0.3, 1)",
} as const;

export const tokens = {
  light: lightColors,
  dark: darkColors,
  gradeShapes,
  focusRingFor,
  focusSurfaces,
  fillKeyline,
  markers,
  linkUnderline,
  fontFamily,
  fontImports,
  fontWeight,
  textScale,
  numeric,
  spacing,
  radius,
  borderWidth,
  shadow,
  zIndex,
  breakpoints,
  touchTarget,
  motion,
} as const;

export type Tokens = typeof tokens;
