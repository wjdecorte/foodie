import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCss, buildTailwindCss } from "./css.ts";
import { tokens } from "./tokens.ts";

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

describe("generated CSS is up to date (run `pnpm --filter @askkevin/ui-tokens generate`)", () => {
  it("tokens.css matches buildCss()", () => {
    expect(read("tokens.css")).toBe(buildCss(tokens));
  });
  it("tailwind.css matches buildTailwindCss()", () => {
    expect(read("tailwind.css")).toBe(buildTailwindCss(tokens));
  });
});

describe("buildCss structure", () => {
  const css = buildCss(tokens);
  it("emits light defaults, OS dark, explicit overrides and reduced motion", () => {
    expect(css).toContain(":root {");
    expect(css).toContain("@media (prefers-color-scheme: dark) {");
    expect(css).toContain(':root:not([data-theme="light"]) {');
    expect(css).toContain(':root[data-theme="dark"] {');
    expect(css).toContain(':root[data-theme="light"] {');
    expect(css).toContain("@media (prefers-reduced-motion: reduce) {");
    expect(css).toContain("--ak-duration-fast: 0.01ms;");
  });
  it("emits kebab-case --ak-* custom properties", () => {
    expect(css).toContain("--ak-color-surface-raised: ");
    expect(css).toContain("--ak-color-on-guide: ");
    expect(css).toContain("--ak-text-base-size: 1rem;");
    expect(css).toContain("--ak-space-4: 1rem;");
    expect(css).toContain("--ak-radius-pill: 999px;");
    expect(css).toContain("--ak-border-keyline: 2px;");
    expect(css).toContain("--ak-touch-target: 2.75rem;");
    expect(css).toContain("--ak-ease-out: cubic-bezier(0.16, 1, 0.3, 1);");
    expect(css).toContain("font-variant-numeric: tabular-nums");
  });
  it("emits byte-identical dark declarations in the media-query and data-theme blocks", () => {
    const decls = (re: RegExp) => (re.exec(css)?.[1] ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("--ak-"));
    const media = decls(/@media \(prefers-color-scheme: dark\) \{\n {2}:root:not\(\[data-theme="light"\]\) \{\n([\s\S]*?)\n {2}\}/);
    const explicit = decls(/:root\[data-theme="dark"\] \{\n([\s\S]*?)\n\}/);
    expect(media.length).toBeGreaterThan(40);
    expect(media).toEqual(explicit);
    expect(media).toContain(`--ak-color-surface: ${tokens.dark.surface};`);
  });
});

describe("buildTailwindCss", () => {
  const tw = buildTailwindCss(tokens);
  it("maps tokens into an inline @theme", () => {
    expect(tw).toContain("@theme inline {");
    expect(tw).toContain("--color-surface-raised: var(--ak-color-surface-raised);");
    expect(tw).toContain("--color-on-guide: var(--ak-color-on-guide);");
    expect(tw).toContain("--radius-panel: var(--ak-radius-panel);");
    expect(tw).toContain("--font-sans: var(--ak-font-sans);");
    expect(tw).toContain("--text-base: var(--ak-text-base-size);");
    expect(tw).toContain("--breakpoint-md: 64rem;");
  });
});
