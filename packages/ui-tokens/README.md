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

Every foreground/background pair is a row in the `PAIRS` table in `src/contrast.test.ts` (4.5:1 text, 3:1 graphical), checked in both themes; a test fails if a colour role has no row. Dev note: the focus ring is two tokens (`focusRing` on page surfaces, `focusRingOnSign` on guide/panel/primary) because no single colour reaches 3:1 on both a near-white page and a saturated sign in light theme.

## Regenerate

```
pnpm --filter @askkevin/ui-tokens generate
```

A test fails if the checked-in CSS differs from the generator output.
