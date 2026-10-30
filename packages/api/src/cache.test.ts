import { describe, expect, it } from "vitest";
import { createMemoryCache } from "./cache";

describe("memory cache", () => {
  it("expires entries lazily using the injected clock", () => {
    let t = 0;
    const c = createMemoryCache({ now: () => t });
    c.set("a", 1, 100);
    t = 99;
    expect(c.get("a")).toBe(1);
    t = 100;
    expect(c.get("a")).toBeUndefined();
  });

  it("evicts least recently used at maxEntries", () => {
    const c = createMemoryCache({ maxEntries: 2, now: () => 0 });
    c.set("a", 1, 1000);
    c.set("b", 2, 1000);
    c.get("a"); // a is now most recent
    c.set("c", 3, 1000);
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBe(1);
    expect(c.get("c")).toBe(3);
  });

  it("overwriting a key does not grow the cache", () => {
    const c = createMemoryCache({ maxEntries: 2, now: () => 0 });
    c.set("a", 1, 1000);
    c.set("a", 2, 1000);
    c.set("b", 3, 1000);
    expect(c.get("a")).toBe(2);
    expect(c.get("b")).toBe(3);
  });

  it("defaults work without options", () => {
    const c = createMemoryCache();
    c.set("a", 1, 10_000);
    expect(c.get("a")).toBe(1);
  });
});
