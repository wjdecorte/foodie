import type { RestaurantView } from "./types";

export function pickRandom(
  items: RestaurantView[],
  opts: { rng?: () => number; exclude?: string[] } = {},
): RestaurantView | null {
  const rng = opts.rng ?? Math.random;
  const skip = new Set(opts.exclude ?? []);
  const eligible = items.filter((i) => !skip.has(i.establishment.id));
  if (eligible.length === 0) return null;
  const idx = Math.max(
    0,
    Math.min(eligible.length - 1, Math.floor(rng() * eligible.length) || 0),
  );
  return eligible[idx] ?? null;
}
