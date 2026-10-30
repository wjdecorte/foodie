import { describe, expect, it } from "vitest";
import {
  breakpoints,
  fontFamily,
  gradeShapes,
  markers,
  linkUnderline,
  fontImports,
  fontWeight,
  motion,
  radius,
  shadow,
  spacing,
  textScale,
  tokens,
  touchTarget,
  zIndex,
} from "./tokens.ts";

describe("type scale", () => {
  const steps = Object.values(textScale);
  it("defines xs..2xl with base 1rem", () => {
    expect(Object.keys(textScale)).toEqual(["xs", "sm", "base", "md", "lg", "xl", "2xl"]);
    expect(textScale.base.size).toBe(1);
  });
  it("is strictly increasing", () => {
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.size).toBeGreaterThan(steps[i - 1]!.size);
  });
  it("keeps adjacent ratios within 1.1-1.25", () => {
    for (let i = 1; i < steps.length; i++) {
      const r = steps[i]!.size / steps[i - 1]!.size;
      expect(r, `step ${i}`).toBeGreaterThanOrEqual(1.1);
      expect(r, `step ${i}`).toBeLessThanOrEqual(1.25 + 1e-9);
    }
  });
  it("caps display at 3rem, tracking at -0.02em and keeps line-heights sane", () => {
    for (const s of steps) {
      expect(s.size).toBeLessThanOrEqual(3);
      expect(s.tracking).toBeGreaterThanOrEqual(-0.02);
      expect(s.lineHeight).toBeGreaterThanOrEqual(1.15);
    }
  });
  it("uses the weights 400/600/700 and Overpass-first stack", () => {
    expect(Object.values(fontWeight)).toEqual([400, 600, 700]);
    expect(fontFamily.sans.startsWith('"Overpass", ui-sans-serif, system-ui')).toBe(true);
    expect(tokens.numeric.tabular).toBe("tabular-nums");
  });
  it("exports font import paths for the three weights", () => {
    expect(fontImports).toEqual([
      "@fontsource/overpass/latin-400.css",
      "@fontsource/overpass/latin-600.css",
      "@fontsource/overpass/latin-700.css",
    ]);
  });
});

describe("spacing, radius, layout", () => {
  it("spacing is a 4px base in rem", () => {
    expect(Object.keys(spacing)).toEqual(["0", "1", "2", "3", "4", "6", "8", "12", "16"]);
    for (const [k, v] of Object.entries(spacing)) expect(v).toBe(Number(k) * 0.25);
  });
  it("radius, touch target, breakpoints", () => {
    expect(radius).toEqual({ sm: 0.25, panel: 0.5, pill: 999 });
    expect(touchTarget).toBe(2.75);
    expect(breakpoints).toEqual({ sm: 40, md: 64, lg: 80 });
  });
  it("z-index scale is strictly increasing", () => {
    const z = Object.values(zIndex);
    for (let i = 1; i < z.length; i++) expect(z[i]!).toBeGreaterThan(z[i - 1]!);
  });
  it("shadows are offset+blur only (no zero-offset halos)", () => {
    for (const theme of Object.values(shadow))
      for (const s of Object.values(theme)) {
        expect(s.y).toBeGreaterThan(0);
        expect(s.blur).toBeGreaterThan(0);
        expect(s.color).toMatch(/^rgb\(/);
      }
  });
});

describe("motion", () => {
  it("durations are within 150-250ms", () => {
    for (const d of Object.values(motion.duration)) {
      expect(d).toBeGreaterThanOrEqual(150);
      expect(d).toBeLessThanOrEqual(250);
    }
  });
  it("uses exponential ease-out", () => {
    expect(motion.easing).toBe("cubic-bezier(0.16, 1, 0.3, 1)");
  });
});

describe("overlays", () => {
  it("are translucent in both themes", () => {
    for (const c of [tokens.light, tokens.dark]) {
      for (const o of [c.hoverOverlay, c.activeOverlay]) {
        const a = Number(/\/ ([0-9.]+)\)$/.exec(o)?.[1]);
        expect(a).toBeGreaterThan(0);
        expect(a).toBeLessThan(0.3);
      }
    }
  });
});

describe("grade shapes", () => {
  it("keeps the non-colour cue per grade", () => {
    expect(gradeShapes).toEqual({
      A: "circle",
      B: "shield",
      C: "square",
      F: "warning-diamond",
      none: "dashed-circle",
    });
  });
  it("defines link underline tokens", () => {
    expect(linkUnderline.thickness).toBeGreaterThan(0);
    expect(linkUnderline.offset).toBeGreaterThan(0);
  });
});

describe("markers", () => {
  it("names the non-colour markers for selection and warn", () => {
    expect(markers).toEqual({ selection: "check", warn: "warning-triangle" });
  });
});
