import { describe, expect, it } from "vitest";
import type { RestaurantView } from "@askkevin/core";
import { EMPTY_BROWSE_STATE } from "./filter-url";
import { INITIAL_PICK, pickQuery, pickReducer, pickSortFreeQuery, type PickState } from "./pick-session";

const view = (id: string) => ({ establishment: { id, name: `n-${id}` } }) as unknown as RestaurantView;

describe("pickReducer", () => {
  it("opens loading, then shows a result and remembers it as shown", () => {
    let s: PickState = pickReducer(INITIAL_PICK, { type: "start" });
    expect(s).toMatchObject({ phase: "loading", shown: [] });
    s = pickReducer(s, { type: "result", view: view("a") });
    expect(s).toMatchObject({ phase: "result", shown: ["a"] });
    s = pickReducer(s, { type: "start" }); // Not this one
    expect(s).toMatchObject({ phase: "loading", shown: ["a"] });
    s = pickReducer(s, { type: "result", view: view("b") });
    expect(s).toMatchObject({ phase: "result", shown: ["a", "b"] });
  });

  it("does not list an id twice", () => {
    let s = pickReducer(INITIAL_PICK, { type: "start" });
    s = pickReducer(s, { type: "result", view: view("a") });
    s = pickReducer(pickReducer(s, { type: "start" }), { type: "result", view: view("a") });
    expect(s.shown).toEqual(["a"]);
  });

  it("maps a null item: searchedAll with nothing shown = no match, with shown = exhausted, otherwise unsure", () => {
    const loading = pickReducer(INITIAL_PICK, { type: "start" });
    expect(pickReducer(loading, { type: "none", searchedAll: true })).toMatchObject({ phase: "nomatch" });
    expect(pickReducer(loading, { type: "none", searchedAll: false })).toMatchObject({ phase: "unsure" });
    const after = pickReducer(pickReducer(loading, { type: "result", view: view("a") }), { type: "start" });
    expect(pickReducer(after, { type: "none", searchedAll: true })).toMatchObject({ phase: "exhausted", shown: ["a"] });
    expect(pickReducer(after, { type: "none", searchedAll: false })).toMatchObject({ phase: "unsure", shown: ["a"] });
  });

  it("error keeps the shown ids so Retry does not repeat a restaurant", () => {
    const s = pickReducer(pickReducer(pickReducer(INITIAL_PICK, { type: "start" }), { type: "result", view: view("a") }), { type: "start" });
    expect(pickReducer(s, { type: "error" })).toMatchObject({ phase: "error", shown: ["a"] });
  });

  it("close hides the panel but keeps the shown ids; startOver clears them; reset clears and closes", () => {
    let s = pickReducer(pickReducer(INITIAL_PICK, { type: "start" }), { type: "result", view: view("a") });
    const closed = pickReducer(s, { type: "close" });
    expect(closed).toMatchObject({ phase: "idle", shown: ["a"] });
    s = pickReducer(pickReducer(s, { type: "start" }), { type: "none", searchedAll: true });
    expect(pickReducer(s, { type: "startOver" })).toMatchObject({ phase: "loading", shown: [] });
    expect(pickReducer(s, { type: "reset" })).toBe(INITIAL_PICK);
    expect(pickReducer(INITIAL_PICK, { type: "reset" })).toBe(INITIAL_PICK);
  });
});

describe("Close keeps the session", () => {
  it("Pick after Close continues the old exclude set; only startOver or reset clears it", () => {
    let s = pickReducer(pickReducer(INITIAL_PICK, { type: "start" }), { type: "result", view: view("a") });
    s = pickReducer(pickReducer(s, { type: "close" }), { type: "start" });
    expect(s).toMatchObject({ phase: "loading", shown: ["a"] });
    expect(pickQuery("areas=cobb", s.shown)).toContain("exclude=a");
  });
});

describe("pickQuery", () => {
  it("carries the canonical filters with exclude only when something was shown", () => {
    const state = { ...EMPTY_BROWSE_STATE, filters: { areas: ["cobb" as const], priceMax: 2 as const } };
    const base = pickSortFreeQuery(state, null);
    expect(pickQuery(base, [])).toBe(base);
    const q = new URLSearchParams(pickQuery(base, ["a", "b"]));
    expect(q.get("areas")).toBe("cobb");
    expect(q.get("exclude")).toBe("a,b");
  });

  it("merges near-me coordinates like the list does and ignores sort", () => {
    const state = { ...EMPTY_BROWSE_STATE, sort: "price" as const, nearMe: { radiusMi: 5 } };
    const q = new URLSearchParams(pickSortFreeQuery(state, { lat: 34.0712, lng: -84.2987 }));
    expect(q.get("near")).toBe("34.07,-84.3,5");
    expect(q.has("sort")).toBe(false);
  });
});
