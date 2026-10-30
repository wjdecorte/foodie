# @askkevin/ui-tokens

Exit Services Panel design tokens (Georgia interstate signage). `src/tokens.ts` is the single source of truth; `src/tokens.css` and `src/tailwind.css` are generated from it.

## Web (Next.js + Tailwind v4)

```css
@import "tailwindcss";
@import "@askkevin/ui-tokens/tokens.css";   /* --ak-* variables, light/dark */
@import "@askkevin/ui-tokens/tailwind.css"; /* @theme: bg-surface, text-ink, bg-guide, ... */
```

Load the font by importing each path in `fontImports` (`@fontsource/overpass/latin-{400,600,700}.css`) from the root layout. Dark mode follows `prefers-color-scheme`; set `data-theme="light|dark"` on `<html>` to override.

## React Native (Expo)

```ts
import { tokens } from "@askkevin/ui-tokens";
const c = scheme === "dark" ? tokens.dark : tokens.light; // c.surface, c.ink, ...
// rem scales: multiply by 16 for dp. Sizes: tokens.textScale, tokens.spacing, tokens.radius.
```

## Contrast

Every foreground/background pair is a row in the `PAIRS` table in `src/contrast.test.ts` (4.5:1 text, 3:1 graphical), checked in both themes; a test fails if a colour role has no row. Hover/active overlays are composited over their backgrounds and measured too. Fills under 3:1 against the page (selection, warn, grade F, no-inspection) must be declared in `NON_COLOR_CUE` in that test.

**Focus-ring rule (Task 15):** use `focusRing` (`--ak-color-focus-ring`) on page surfaces and inputs ONLY; use `focusRingOnSign` (`--ak-color-focus-ring-on-sign`) on guide, panel and primary-action backgrounds ONLY. No single colour reaches 3:1 on both a near-white page and a saturated sign in light theme. The map is `focusRingFor` / `focusSurfaces` in `tokens.ts`.

**Boundary rule:** selected rows, warn banners and ALL grade badges carry a 2px keyline (`borderStrong` on the page, `panelKeyline` on panel rows) plus a shape/marker cue: `gradeShapes` for grades, `markers` (selection = check, warn = warning-triangle; TS-only, drawn by the component layer) for other states. Links are always underlined (`.ak-link`, `linkUnderline`).

## Tailwind notes

`tailwind.css` adds colour, font, text-size, weight, radius, shadow and easing theme variables. It overrides Tailwind's `--radius-sm`, `--shadow-sm`, `--shadow-md` and `--ease-out`, and replaces the breakpoints (sm 40rem, md 64rem, lg 80rem; xl/2xl removed). Our spacing steps are exposed as `--spacing-ak-N` (e.g. `p-ak-4`); Tailwind's default numeric spacing utilities remain.

## Regenerate

```
pnpm --filter @askkevin/ui-tokens generate
```

A test fails if the checked-in CSS differs from the generator output. The script runs TypeScript natively, so it needs Node >= 22.18 (24 recommended; the repo requires >= 24).
