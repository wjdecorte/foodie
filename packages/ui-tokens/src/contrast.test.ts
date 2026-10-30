import { describe, expect, it } from "vitest";
import { darkColors, lightColors, type ColorRole } from "./tokens.ts";
import { contrastRatio } from "./testing/contrast.ts";

/**
 * THE CONTRACT: every foreground/background pair the roles imply.
 * `text` = 4.5:1 (WCAG 1.4.3), `ui` = 3:1 (WCAG 1.4.11 / large text).
 * Adding a colour role requires adding a row here or an entry in NO_PAIR with a reason.
 */
type Kind = "text" | "ui";
interface Pair {
  fg: ColorRole;
  bg: ColorRole;
  kind: Kind;
  note?: string;
}
const MIN: Record<Kind, number> = { text: 4.5, ui: 3 };

const SURFACES: ColorRole[] = ["surface", "surfaceRaised", "surfaceSunken"];
const text = (fg: ColorRole, bg: ColorRole, note?: string): Pair => ({ fg, bg, kind: "text", ...(note ? { note } : {}) });
const ui = (fg: ColorRole, bg: ColorRole, note?: string): Pair => ({ fg, bg, kind: "ui", ...(note ? { note } : {}) });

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
  // State colours also render as message text on the page.
  ...(["error", "success", "info"] as const).flatMap((c) => (["surface", "surfaceRaised"] as const).map((s) => text(c, s))),
  text("onGradeA", "gradeA"),
  text("onGradeB", "gradeB"),
  text("onGradeC", "gradeC"),
  text("onGradeF", "gradeF"),
  text("onGradeNone", "gradeNone"),
  // Disabled controls are exempt from WCAG 1.4.3; we still hold them to 3:1 so they stay legible.
  ui("disabledInk", "disabledSurface", "exempt from 1.4.3 (inactive component); held to 3:1 anyway"),
  // Graphical objects and large elements.
  ...SURFACES.map((s) => ui("focusRing", s)),
  ui("focusRingOnSign", "panel"),
  ui("focusRingOnSign", "guide"),
  ui("focusRingOnSign", "actionPrimary"),
  ui("borderStrong", "surface"),
  ui("borderStrong", "surfaceRaised"),
  ui("panel", "surface"),
  ui("guide", "surface"),
  ui("actionPrimary", "surface"),
  ui("panelKeyline", "panel"),
];

/** Roles that deliberately have no contrast row, with the reason. */
export const NO_PAIR: Partial<Record<ColorRole, string>> = {
  border: "decorative hairline; meaning is carried by borderStrong or layout",
  hoverOverlay: "translucent state layer, not a colour pair",
  activeOverlay: "translucent state layer, not a colour pair",
  skeletonBase: "decorative loading placeholder (no information)",
  skeletonHighlight: "decorative loading placeholder (no information)",
};

const themes = { light: lightColors, dark: darkColors } as const;

describe("contrast: every pair meets its threshold in both themes", () => {
  for (const [name, colors] of Object.entries(themes)) {
    it(`${name} theme`, () => {
      const failures: string[] = [];
      for (const p of PAIRS) {
        const ratio = contrastRatio(colors[p.fg as keyof typeof colors], colors[p.bg as keyof typeof colors]);
        if (ratio < MIN[p.kind]) {
          failures.push(
            `[${name}] ${p.fg} on ${p.bg}: ${ratio.toFixed(2)}:1 < ${MIN[p.kind]}:1 (${p.kind})`,
          );
        }
      }
      expect(failures.join("\n")).toBe("");
    });
  }
});

describe("contrast: coverage of the pair table", () => {
  const roles = Object.keys(lightColors) as ColorRole[];
  const covered = new Set<ColorRole>(PAIRS.flatMap((p) => [p.fg, p.bg]));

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

describe("contrast helper", () => {
  it("matches WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
  it("rejects non-hex input", () => {
    expect(() => contrastRatio("red", "#fff")).toThrow(/rrggbb/);
  });
});
