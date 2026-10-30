import { describe, expect, it } from "vitest";
import { INITIAL_SELECTION, selectionReducer, selectedIdIn } from "./selection";

describe("selectionReducer", () => {
  it("toggles on marker click: select, then a second click clears", () => {
    const a = selectionReducer(INITIAL_SELECTION, { type: "toggle", id: "x" });
    expect(a.id).toBe("x");
    expect(selectionReducer(a, { type: "toggle", id: "x" }).id).toBeNull();
    expect(selectionReducer(a, { type: "toggle", id: "y" }).id).toBe("y");
  });
  it("marker clicks do not request a pan", () => {
    expect(selectionReducer(INITIAL_SELECTION, { type: "toggle", id: "x" }).pan).toBe(0);
  });
  it("show selects and requests a pan every time, even for the same restaurant", () => {
    const a = selectionReducer(INITIAL_SELECTION, { type: "show", id: "x" });
    expect(a).toEqual({ id: "x", pan: 1 });
    expect(selectionReducer(a, { type: "show", id: "x" })).toEqual({ id: "x", pan: 2 });
  });
  it("clear drops the selection and keeps the pan counter", () => {
    const a = selectionReducer(INITIAL_SELECTION, { type: "show", id: "x" });
    expect(selectionReducer(a, { type: "clear" })).toEqual({ id: null, pan: 1 });
    expect(selectionReducer(INITIAL_SELECTION, { type: "clear" })).toBe(INITIAL_SELECTION);
  });
  it("selectedIdIn ignores a selection that is no longer listed", () => {
    expect(selectedIdIn({ id: "x", pan: 0 }, ["x", "y"])).toBe("x");
    expect(selectedIdIn({ id: "z", pan: 0 }, ["x", "y"])).toBeNull();
    expect(selectedIdIn(INITIAL_SELECTION, ["x"])).toBeNull();
  });
});
