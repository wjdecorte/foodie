import { describe, expect, it } from "vitest";
import { createMemoryBudget } from "./budget";

describe("memory budget", () => {
  it("is all-or-nothing", () => {
    const b = createMemoryBudget({ daily: { google: 10 }, now: () => new Date("2026-10-29T10:00:00Z") });
    expect(b.tryConsume("google", 6)).toBe(true);
    expect(b.tryConsume("google", 5)).toBe(false);
    expect(b.remaining("google")).toBe(4);
    expect(b.tryConsume("google", 4)).toBe(true);
    expect(b.remaining("google")).toBe(0);
  });

  it("resets at the UTC day boundary", () => {
    let now = new Date("2026-10-29T23:59:59Z");
    const b = createMemoryBudget({ daily: { google: 5 }, now: () => now });
    expect(b.tryConsume("google", 5)).toBe(true);
    expect(b.tryConsume("google", 1)).toBe(false);
    now = new Date("2026-10-30T00:00:00Z");
    expect(b.remaining("google")).toBe(5);
    expect(b.tryConsume("google", 5)).toBe(true);
  });

  it("works with the real clock by default", () => {
    const b = createMemoryBudget({ daily: { google: 1 } });
    expect(b.tryConsume("google", 1)).toBe(true);
  });

  it("rejects invalid amounts without corrupting state", () => {
    const b = createMemoryBudget({ daily: { google: 5 }, now: () => new Date("2026-10-29T10:00:00Z") });
    expect(b.tryConsume("google", 2)).toBe(true);
    for (const bad of [Number.NaN, -1, 1.5, Infinity]) expect(b.tryConsume("google", bad)).toBe(false);
    expect(b.remaining("google")).toBe(3);
    expect(b.tryConsume("google", 0)).toBe(true);
    expect(b.remaining("google")).toBe(3);
  });
});
