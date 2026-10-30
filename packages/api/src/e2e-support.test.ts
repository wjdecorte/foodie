import { describe, expect, it } from "vitest";
import {
  createFakeGoogleForE2E,
  e2eFakeGoogleEnabled,
  fakeRatingFor,
  FAKE_CUISINES,
  selectE2eFakeGoogle,
} from "./e2e-support";

describe("e2e fake Google guard", () => {
  it("is on only outside production AND with the explicit flag", () => {
    expect(e2eFakeGoogleEnabled({ NODE_ENV: "development", ASK_KEVIN_E2E_FAKE_GOOGLE: "1" })).toBe(true);
    expect(e2eFakeGoogleEnabled({ NODE_ENV: "test", ASK_KEVIN_E2E_FAKE_GOOGLE: "1" })).toBe(true);
    expect(e2eFakeGoogleEnabled({ ASK_KEVIN_E2E_FAKE_GOOGLE: "1" })).toBe(true);
  });

  it("is off in production even with the flag", () => {
    expect(e2eFakeGoogleEnabled({ NODE_ENV: "production", ASK_KEVIN_E2E_FAKE_GOOGLE: "1" })).toBe(false);
    expect(selectE2eFakeGoogle({ NODE_ENV: "production", ASK_KEVIN_E2E_FAKE_GOOGLE: "1" })).toBeNull();
  });

  it("is off without the flag or with any other value", () => {
    expect(e2eFakeGoogleEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(e2eFakeGoogleEnabled({ NODE_ENV: "development", ASK_KEVIN_E2E_FAKE_GOOGLE: "true" })).toBe(false);
    expect(e2eFakeGoogleEnabled({ NODE_ENV: "development", ASK_KEVIN_E2E_FAKE_GOOGLE: "" })).toBe(false);
    expect(selectE2eFakeGoogle({ NODE_ENV: "development" })).toBeNull();
  });

  it("the factory refuses to build in production (defence in depth)", () => {
    expect(() => createFakeGoogleForE2E({ NODE_ENV: "production", ASK_KEVIN_E2E_FAKE_GOOGLE: "1" })).toThrow(
      /production/,
    );
    expect(() => createFakeGoogleForE2E({ NODE_ENV: "development" })).toThrow();
  });

  it("selectE2eFakeGoogle returns a provider when enabled", () => {
    expect(selectE2eFakeGoogle({ NODE_ENV: "development", ASK_KEVIN_E2E_FAKE_GOOGLE: "1" })).not.toBeNull();
  });
});

describe("fakeRatingFor", () => {
  it("is deterministic and well-formed", () => {
    const a = fakeRatingFor("fake-abc");
    expect(fakeRatingFor("fake-abc")).toEqual(a);
    expect(a.provider).toBe("google");
    expect(a.status).toBe("ok");
    expect(a.rating).toBeGreaterThanOrEqual(3);
    expect(a.rating).toBeLessThanOrEqual(5);
    expect(a.reviewCount).toBeGreaterThan(0);
    expect(FAKE_CUISINES).toContain(a.cuisines[0]);
    expect(a.url).toContain("fake-abc");
  });

  it("varies across ids and covers every price tier and an unknown one", () => {
    const tiers = new Set<number | null>();
    const cuisines = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const r = fakeRatingFor(`fake-${i}`);
      tiers.add(r.priceTier);
      cuisines.add(r.cuisines[0]!);
    }
    expect([...tiers].sort()).toEqual([1, 2, 3, 4, null]);
    expect(cuisines.size).toBe(FAKE_CUISINES.length);
  });
});

describe("createFakeGoogleForE2E().fetchMany", () => {
  const google = createFakeGoogleForE2E({ NODE_ENV: "development", ASK_KEVIN_E2E_FAKE_GOOGLE: "1" });

  it("answers fake- ids and omits everything else", async () => {
    const got = await google.fetchMany(["fake-1", "ChIJreal", "fake-2"]);
    expect([...got.keys()]).toEqual(["fake-1", "fake-2"]);
    expect(got.get("fake-1")).toEqual(fakeRatingFor("fake-1"));
  });
});
