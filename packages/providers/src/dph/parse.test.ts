import { describe, expect, it } from "vitest";
import { parseEstablishmentList, parseInspections } from "./parse";
import { DphLayoutError } from "./types";
import cherokee0 from "../../test/fixtures/dph/list-cherokee-p0.json";
import forsyth from "../../test/fixtures/dph/list-forsyth-p0.json";
import cobb from "../../test/fixtures/dph/list-cobb-p0.json";
import fulton from "../../test/fixtures/dph/list-fulton-p0.json";
import dekalb from "../../test/fixtures/dph/list-dekalb-p0.json";
import empty from "../../test/fixtures/dph/list-empty.json";
import several from "../../test/fixtures/dph/detail-several.json";
import two from "../../test/fixtures/dph/detail-two.json";
import none from "../../test/fixtures/dph/detail-none.json";
import changed from "../../test/fixtures/dph/changed-shape.json";

describe("parseEstablishmentList", () => {
  it.each([
    ["Cherokee", cherokee0, "Starbucks 18730", "2030 CUMMING HWY STE 100", "CANTON"],
    ["Forsyth", forsyth, "Smoothie King", "1175 BUFORD HWY STE 200", "CUMMING"],
    ["Cobb", cobb, "DOMINO'S PIZZA #4156", "3505 BAKER RD NW STE 201", "ACWORTH"],
    ["Fulton", fulton, "Houston's", "2166 PEACHTREE N", "ATLANTA"],
    ["DeKalb", dekalb, "COLUMBIA HIGH SCHOOL", "2106 COLUMBIA DR", "DECATUR"],
  ])("%s page: 5 records with known name/address", (county, payload, name, address, city) => {
    const recs = parseEstablishmentList(payload, county);
    expect(recs).toHaveLength(5);
    const r = recs.find((x) => x.name === name);
    expect(r).toMatchObject({ address, city, county, type: "Food Service" });
    expect(r?.dphId.length).toBeGreaterThan(3);
  });

  it("parses the last inspection date to ISO", () => {
    expect(parseEstablishmentList(fulton, "Fulton")[0]?.lastInspectedOn).toBe("2026-10-28");
  });

  it.each([
    ["absent", { "2": "Permit Type: Food Service" }],
    ["blank", { "2": "Permit Type: Food Service", "5": "Last Inspection Date: " }],
    ["unparseable", { "2": "Permit Type: Food Service", "5": "Last Inspection Date: soon" }],
    ["impossible", { "2": "Permit Type: Food Service", "5": "Last Inspection Date: 13-45-2026" }],
  ])("lastInspectedOn is null when %s", (_n, columns) => {
    const p = [{ id: "x", name: "y", mapAddress: "1 A ST \r\nMARIETTA, GA 30060", columns }];
    expect(parseEstablishmentList(p, "Cobb")[0]?.lastInspectedOn).toBeNull();
  });

  it("keeps the portal id verbatim", () => {
    expect(parseEstablishmentList(fulton, "Fulton")[0]?.dphId).toBe("ODc1ODAz");
  });

  it("empty page -> []", () => {
    expect(parseEstablishmentList(empty, "Fulton")).toEqual([]);
  });

  it("takes the city from the last line of a 3-line address", () => {
    const p = [{ id: "x", name: "y", mapAddress: "1 A ST \r\nBLDG 2 \r\nMARIETTA, GA 30060", columns: { "0": "Permit Type: Food Service" } }];
    expect(parseEstablishmentList(p, "Cobb")[0]).toMatchObject({ address: "1 A ST, BLDG 2", city: "MARIETTA" });
  });

  it("splits a zip+4 address", () => {
    const [r] = parseEstablishmentList(cobb, "Cobb");
    expect(r).toMatchObject({ address: "5540 N ALLEN RD NW", city: "MABLETON" });
  });

  it.each([
    ["object instead of array", changed],
    ["string", "<html></html>"],
    ["missing columns", [{ id: "x", name: "y", mapAddress: "1 A ST \r\nB, GA 1" }]],
    ["address without city line", [{ id: "x", name: "y", mapAddress: "no newline", columns: {} }]],
  ])("throws DphLayoutError on %s", (_n, payload) => {
    expect(() => parseEstablishmentList(payload, "Fulton")).toThrow(DphLayoutError);
  });

  it("throws when permit type label is missing", () => {
    const bad = [{ id: "x", name: "y", mapAddress: "1 A ST \r\nB, GA 30000", columns: { "0": "1 A ST" } }];
    expect(() => parseEstablishmentList(bad, "Fulton")).toThrow(DphLayoutError);
  });
});

describe("parseInspections", () => {
  it("parses score and ISO date", () => {
    const r = parseInspections(several);
    expect(r).toHaveLength(6);
    expect(r[0]).toEqual({ id: "57559685", inspectedOn: "2026-10-28", score: 99 });
    expect(r[5]).toEqual({ id: "57393885", inspectedOn: "2024-02-21", score: 93 });
  });

  it("parses a second detail", () => {
    expect(parseInspections(two)).toEqual([
      { id: "57558957", inspectedOn: "2026-10-23", score: 75 },
      { id: "57480142", inspectedOn: "2025-08-08", score: 91 },
    ]);
  });

  it("no inspections -> []", () => {
    expect(parseInspections(none)).toEqual([]);
  });

  it("skips unscored inspections", () => {
    const p = [{ inspectionId: 1, columns: { "0": "Date: 01-02-2026", "1": "Score: " } }];
    expect(parseInspections(p)).toEqual([]);
  });

  it.each([
    ["changed shape", changed],
    ["bad date", [{ inspectionId: 1, columns: { "0": "Date: 2026-01-02", "1": "Score: 90" } }]],
    ["impossible date", [{ inspectionId: 1, columns: { "0": "Date: 13-40-2026", "1": "Score: 90" } }]],
    ["missing date", [{ inspectionId: 1, columns: { "1": "Score: 90" } }]],
    ["score out of range", [{ inspectionId: 1, columns: { "0": "Date: 01-02-2026", "1": "Score: 190" } }]],
    ["non-numeric score", [{ inspectionId: 1, columns: { "0": "Date: 01-02-2026", "1": "Score: abc" } }]],
  ])("throws DphLayoutError on %s", (_n, payload) => {
    expect(() => parseInspections(payload)).toThrow(DphLayoutError);
  });
});
