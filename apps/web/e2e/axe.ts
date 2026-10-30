import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/**
 * Serious/critical axe violations (WCAG 2.0 A/AA, 2.1 AA, 2.2 AA), as readable strings.
 *
 * `target-size` is not reported for the map markers (`gmp-advanced-marker`): markers on a dense map overlap, so
 * they cannot all be 24px clear targets. WCAG 2.5.8 allows this when the same function is available
 * through another control that does meet the size; here selecting a marker's restaurant is also
 * "Show on map" on its 44px list row (and the row is what you act on).
 */
export async function seriousViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ ...v, nodes: v.id === "target-size" ? v.nodes.filter((n) => !/gmp-advanced-marker|\.ak-pin|data-fake-marker/.test(n.target.join(" "))) : v.nodes }))
    .filter((v) => v.nodes.length > 0)
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}
