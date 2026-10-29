import { describe, expect, it } from "vitest";
import { view } from "../test/fixtures";
import { pickRandom } from "./pick";

describe("pickRandom", () => {
  const items = [view("a"), view("b"), view("c")];
  it("is deterministic with seeded rng", () => {
    expect(pickRandom(items, { rng: () => 0 })?.establishment.id).toBe("a");
    expect(pickRandom(items, { rng: () => 0.5 })?.establishment.id).toBe("b");
    expect(pickRandom(items, { rng: () => 0.999 })?.establishment.id).toBe("c");
  });
  it("clamps out-of-range or NaN rng", () => {
    expect(pickRandom(items, { rng: () => 1 })?.establishment.id).toBe("c");
    expect(pickRandom(items, { rng: () => -0.1 })?.establishment.id).toBe("a");
    expect(pickRandom(items, { rng: () => NaN })?.establishment.id).toBe("a");
  });
  it("honors exclude", () => {
    expect(pickRandom(items, { rng: () => 0, exclude: ["a"] })?.establishment.id).toBe("b");
  });
  it("returns null when nothing eligible", () => {
    expect(pickRandom([], {})).toBeNull();
    expect(pickRandom(items, { exclude: ["a", "b", "c"] })).toBeNull();
  });
  it("defaults to Math.random", () => {
    expect(items).toContain(pickRandom(items));
  });
});
