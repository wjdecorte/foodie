import { describe, expect, it } from "vitest";
import { borderWidth, darkColors, fillKeyline, focusRingFor, gradeShapes, markers, focusSurfaces, lightColors, type ColorRole } from "./tokens.ts";
import { composite, contrastRatio } from "./testing/contrast.ts";

/**
 * THE CONTRACT: every foreground/background pair the roles imply.
 * `text` = 4.5:1 (WCAG 1.4.3), `ui` = 3:1 (WCAG 1.4.11 / large text).
 * `overlay` composites hoverOverlay/activeOverlay over the background first.
 * Adding a colour role requires adding a row here or an entry in NO_PAIR with a reason.
 */
type Kind = "text" | "ui";
type Overlay = "hoverOverlay" | "activeOverlay";
interface Pair {
  fg: ColorRole;
  bg: ColorRole;
  kind: Kind;
  overlay?: Overlay;
  note?: string;
}
const MIN: Record<Kind, number> = { text: 4.5, ui: 3 };

const SURFACES: ColorRole[] = ["surface", "surfaceRaised", "surfaceSunken"];
const OVERLAYS: Overlay[] = ["hoverOverlay", "activeOverlay"];
const text = (fg: ColorRole, bg: ColorRole, note?: string): Pair => ({ fg, bg, kind: "text", ...(note ? { note } : {}) });
const ui = (fg: ColorRole, bg: ColorRole, note?: string): Pair => ({ fg, bg, kind: "ui", ...(note ? { note } : {}) });
const withOverlays = (p: Pair): Pair[] => OVERLAYS.map((overlay) => ({ ...p, overlay }));

export const PAIRS: Pair[] = [
  ...SURFACES.map((s) => text("ink", s)),
  ...SURFACES.map((s) => text("inkMuted", s)),
  text("onGuide", "guide"),
  text("onPanel", "panel"),
  text("onActionPrimary", "actionPrimary"),
  text("onWarn", "warn"),
  text("onSelection", "selection"),
  text("onError", "error"),
  text("onSuccess", "success"),
  text("onInfo", "info"),
  // State colours also render as message text on every page surface.
  ...(["error", "success", "info"] as const).flatMap((c) => SURFACES.map((s) => text(c, s))),
  // Links are always underlined as well (see linkUnderline).
  ...SURFACES.map((s) => text("link", s)),
  // Inputs.
  text("ink", "inputSurface"),
  text("placeholder", "inputSurface"),
  text("placeholder", "surface"),
  ui("inputBorder", "inputSurface"),
  ui("inputBorder", "surface"),
  text("onGradeA", "gradeA"),
  text("onGradeB", "gradeB"),
  text("onGradeC", "gradeC"),
  text("onGradeF", "gradeF"),
  text("onGradeNone", "gradeNone"),
  // Disabled controls are exempt from WCAG 1.4.3 (inactive component); held to 3:1 anyway.
  // No separate disabled variants exist (disabled uses disabledInk/disabledSurface only).
  ui("disabledInk", "disabledSurface", "exempt from 1.4.3 (inactive component); held to 3:1 anyway"),
  // Focus rings: generated from the focusRingFor / focusSurfaces rule.
  ...(Object.keys(focusRingFor) as (keyof typeof focusRingFor)[]).flatMap((k) =>
    focusSurfaces[k].map((bg) => ui(focusRingFor[k], bg)),
  ),
  // Keylines and large shapes.
  ...SURFACES.map((s) => ui("borderStrong", s)),
  ui("panel", "surface"),
  ui("guide", "surface"),
  ui("actionPrimary", "surface"),
  ui("panelKeyline", "panel"),
  // Text on rows/buttons while hover or active overlays are applied.
  ...SURFACES.flatMap((s) => [...withOverlays(text("ink", s)), ...withOverlays(text("inkMuted", s))]),
  ...withOverlays(text("onPanel", "panel")),
  ...withOverlays(text("onGuide", "guide")),
  ...withOverlays(text("onActionPrimary", "actionPrimary")),
  ...withOverlays(text("onSelection", "selection")),
  ...SURFACES.flatMap((s) => withOverlays(text("link", s))),
];

/** Roles that deliberately have no contrast row, with the reason. */
export const NO_PAIR: Partial<Record<ColorRole, string>> = {
  border: "decorative hairline; meaning is carried by borderStrong or layout",
  skeletonBase: "decorative loading placeholder (no information)",
  skeletonHighlight: "decorative loading placeholder (no information)",
};

/**
 * Fills that are < 3:1 against the page (WCAG 1.4.11 boundary) must be bounded by a
 * non-colour cue. Typed so a silent gap is impossible: the test below lists every
 * fill/surface/theme combination under 3:1 and demands an entry here.
 */
export type Cue =
  | { kind: "gradeShape"; shape: keyof typeof gradeShapes }
  | { kind: "marker"; marker: keyof typeof markers };
export interface NonColorCue {
  reason: string;
  /** Typed reference to a real shape/marker token; resolved by a test. Keyline (fillKeyline) applies to all. */
  cue: Cue;
}
export const FILLS = ["selection", "warn", "error", "success", "info", "gradeA", "gradeB", "gradeC", "gradeF", "gradeNone"] as const;
type Fill = (typeof FILLS)[number];
export const NON_COLOR_CUE: Partial<Record<Fill, NonColorCue>> = {
  selection: {
    reason: "yellow selection fill is under 3:1 against light page surfaces; cue is the check marker plus the fillKeyline",
    cue: { kind: "marker", marker: "selection" },
  },
  warn: {
    reason: "reflective yellow is under 3:1 against light page surfaces; cue is the warning-triangle marker plus the fillKeyline",
    cue: { kind: "marker", marker: "warn" },
  },
  gradeF: {
    reason: "yellow F badge is under 3:1 against light page surfaces; cue is the warning-diamond shape (plus letter, number, fillKeyline)",
    cue: { kind: "gradeShape", shape: "F" },
  },
  gradeNone: {
    reason: "neutral no-inspection badge is a pale/low-contrast fill; cue is the dashed-circle shape (plus fillKeyline)",
    cue: { kind: "gradeShape", shape: "none" },
  },
};

const themes = { light: lightColors, dark: darkColors } as const;

describe("contrast: every pair meets its threshold in both themes", () => {
  for (const [name, colors] of Object.entries(themes)) {
    it(`${name} theme`, () => {
      const failures: string[] = [];
      for (const p of PAIRS) {
        const bg = p.overlay ? composite(colors[p.overlay], colors[p.bg]) : colors[p.bg];
        const ratio = contrastRatio(colors[p.fg], bg);
        if (ratio < MIN[p.kind]) {
          failures.push(
            `[${name}] ${p.fg} on ${p.bg}${p.overlay ? ` + ${p.overlay}` : ""}: ${ratio.toFixed(2)}:1 < ${MIN[p.kind]}:1 (${p.kind})`,
          );
        }
      }
      expect(failures.join("\n")).toBe("");
    });
  }
});

describe("contrast: coverage of the pair table", () => {
  const roles = Object.keys(lightColors) as ColorRole[];
  const covered = new Set<ColorRole>(PAIRS.flatMap((p) => [p.fg, p.bg, ...(p.overlay ? [p.overlay] : [])]));

  it("light and dark define exactly the same roles", () => {
    expect(Object.keys(darkColors).sort()).toEqual(Object.keys(lightColors).sort());
  });

  it("every colour role appears in a pair or is explicitly listed in NO_PAIR", () => {
    const missing = roles.filter((r) => !covered.has(r) && !(r in NO_PAIR));
    expect(missing, `roles with no contrast pair: ${missing.join(", ")}`).toEqual([]);
  });

  it("NO_PAIR holds no stale or already-covered roles", () => {
    const stale = Object.keys(NO_PAIR).filter((r) => !roles.includes(r as ColorRole) || covered.has(r as ColorRole));
    expect(stale).toEqual([]);
  });

  it("every pair references existing roles", () => {
    const unknown = PAIRS.flatMap((p) => [p.fg, p.bg]).filter((r) => !roles.includes(r));
    expect(unknown).toEqual([]);
  });
});

describe("focus ring rule", () => {
  it("focusRing is never paired with a sign background; focusRingOnSign only with signs", () => {
    const bad = PAIRS.filter(
      (p) =>
        (p.fg === "focusRing" && (focusSurfaces.sign as readonly ColorRole[]).includes(p.bg)) ||
        (p.fg === "focusRingOnSign" && (focusSurfaces.page as readonly ColorRole[]).includes(p.bg)),
    );
    expect(bad).toEqual([]);
    expect(focusRingFor).toEqual({ page: "focusRing", sign: "focusRingOnSign" });
  });
  it("the rule is necessary: focusRing fails 3:1 on a sign in light theme", () => {
    const worst = Math.min(...focusSurfaces.sign.map((bg) => contrastRatio(lightColors.focusRing, lightColors[bg])));
    expect(worst).toBeLessThan(3);
  });
});

describe("boundaries: sub-3:1 fills need a declared non-colour cue", () => {
  const pageSurfaces = ["surface", "surfaceRaised", "surfaceSunken"] as const;
  const under: Record<string, string[]> = {};
  for (const [name, colors] of Object.entries(themes))
    for (const f of FILLS)
      for (const s of pageSurfaces)
        if (contrastRatio(colors[f], colors[s]) < 3) (under[f] ??= []).push(`${name}/${s}`);

  it("every fill under 3:1 against a page surface has a NON_COLOR_CUE entry", () => {
    const missing = Object.keys(under).filter((f) => !(f in NON_COLOR_CUE));
    expect(missing, `fills under 3:1 with no declared cue: ${missing.join(", ")}`).toEqual([]);
  });
  it("NON_COLOR_CUE has no stale entries", () => {
    const stale = Object.keys(NON_COLOR_CUE).filter((f) => !(f in under));
    expect(stale).toEqual([]);
  });
  it("every NON_COLOR_CUE cue resolves to an existing shape/marker token", () => {
    for (const [fill, entry] of Object.entries(NON_COLOR_CUE)) {
      expect(entry, `${fill} has no cue`).toBeDefined();
      const { cue } = entry;
      const exists =
        cue.kind === "gradeShape" ? cue.shape in gradeShapes : cue.kind === "marker" ? cue.marker in markers : false;
      expect(exists, `${fill}: cue ${JSON.stringify(cue)} does not exist in tokens`).toBe(true);
    }
  });
  it("fillKeyline is a real role, >= 2px, matching the keyline border width, with 3:1 rows on every surface in both themes", () => {
    const roles = Object.keys(lightColors);
    expect(roles, `fillKeyline.color "${fillKeyline.color}" is not a role`).toContain(fillKeyline.color);
    expect(borderWidth[fillKeyline.width]).toBeGreaterThanOrEqual(2);
    expect(borderWidth[fillKeyline.width]).toBe(borderWidth.keyline);
    for (const s of pageSurfaces) {
      const row = PAIRS.find((p) => p.fg === fillKeyline.color && p.bg === s && p.kind === "ui" && !p.overlay);
      expect(row, `no ui (3:1) PAIRS row for fillKeyline.color ${fillKeyline.color} on ${s}`).toBeDefined();
    }
    // Rows pass in both themes (checked by the main table); re-assert explicitly for a readable message.
    for (const [name, colors] of Object.entries(themes))
      for (const s of pageSurfaces) {
        const r = contrastRatio(colors[fillKeyline.color], colors[s]);
        expect(r, `[${name}] fillKeyline ${fillKeyline.color} on ${s}: ${r.toFixed(2)}:1 < 3:1`).toBeGreaterThanOrEqual(3);
      }
  });
  it("fillKeyline.onSign is a real role with a passing PAIRS row", () => {
    expect(Object.keys(lightColors)).toContain(fillKeyline.onSign);
    const row = PAIRS.find((p) => p.fg === fillKeyline.onSign && p.kind === "ui" && !p.overlay);
    expect(row, `no ui PAIRS row for fillKeyline.onSign ${fillKeyline.onSign}`).toBeDefined();
    for (const colors of Object.values(themes))
      expect(contrastRatio(colors[fillKeyline.onSign], colors[row!.bg])).toBeGreaterThanOrEqual(3);
  });
});

describe("contrast helper", () => {
  it("parses every supported colour format and composites alpha", () => {
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffffff", "#000000")).toBeCloseTo(21, 5);
    expect(composite("rgb(0 0 0 / 0.5)", "#ffffff")).toBe("#808080");
    expect(composite("rgba(0, 0, 0, 0.5)", "#ffffff")).toBe("#808080");
    expect(composite("#00000080", "#ffffff")).toBe("#7F7F7F");
    expect(composite("rgb(10 20 30)", "#ffffff")).toBe("#0A141E");
  });
  it("refuses translucent inputs to contrast and translucent backgrounds", () => {
    expect(() => contrastRatio("rgb(0 0 0 / 0.5)", "#fff")).toThrow(/composite/);
    expect(() => composite("#000", "rgb(0 0 0 / 0.5)")).toThrow(/opaque/);
  });

  it("matches WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
  it("rejects non-hex input", () => {
    expect(() => contrastRatio("red", "#fff")).toThrow(/rrggbb/);
  });
});
