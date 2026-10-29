import { describe, expect, it } from "vitest";
import { areaForCity } from "./areas";

describe("areaForCity", () => {
  it("county rule wins for Cherokee, Forsyth, Cobb", () => {
    expect(areaForCity("Marietta", "Cobb")).toBe("cobb");
    expect(areaForCity("Cumming", "Forsyth")).toBe("forsyth");
    expect(areaForCity("Canton", "Cherokee")).toBe("cherokee");
    expect(areaForCity("Alpharetta", "Forsyth")).toBe("forsyth");
    expect(areaForCity("Dunwoody", "Cobb")).toBe("cobb");
  });
  it("maps north Fulton cities", () => {
    for (const c of ["Milton", "Alpharetta", "Roswell", "Johns Creek", "Sandy Springs"]) {
      expect(areaForCity(c, "Fulton")).toBe("north-fulton");
    }
  });
  it("is case/whitespace-insensitive and tolerates County suffix", () => {
    expect(areaForCity("  johns   creek ", " FULTON county ")).toBe("north-fulton");
    expect(areaForCity("x", "Cobb County")).toBe("cobb");
  });
  it("maps Dunwoody in DeKalb", () => {
    expect(areaForCity("Dunwoody", "DeKalb")).toBe("dunwoody");
  });
  it("returns null otherwise", () => {
    expect(areaForCity("Atlanta", "Fulton")).toBeNull();
    expect(areaForCity("Decatur", "DeKalb")).toBeNull();
    expect(areaForCity("Athens", "Clarke")).toBeNull();
  });
});
