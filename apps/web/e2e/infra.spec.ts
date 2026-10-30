import { SEED } from "./seed-data";
import { expect, test } from "./fixtures";

// Infrastructure smoke test: the seeded database, the fake Google provider and the API mount work.
test("API serves the seeded restaurants with deterministic fake Google data", async ({ request }) => {
  const res = await request.get("/api/restaurants?limit=50");
  expect(res.ok()).toBe(true);
  const body = await res.json();
  expect(body.items).toHaveLength(SEED.length);
  expect(body.nextCursor).toBeNull();
  expect(body.ratingFilterSkipped).toEqual([]);
  const matched = body.items.filter((v: { google: { status: string } | null }) => v.google);
  expect(matched).toHaveLength(SEED.filter((r) => r.googlePlaceId).length);
  expect(matched.every((v: { google: { status: string } }) => v.google.status === "ok")).toBe(true);
});

test("seed covers all five areas and includes restaurants without inspections", () => {
  expect(SEED).toHaveLength(40);
  expect(new Set(SEED.map((r) => r.area)).size).toBe(5);
  expect(SEED.some((r) => r.scores.length === 0)).toBe(true);
  expect(new Set(SEED.map((r) => r.name)).size).toBe(40);
});
