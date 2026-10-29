import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { gradeFor, summarizeHealth } from "./health";
import type { Inspection } from "./types";

const now = new Date("2026-10-29T12:00:00Z");
const insp = (id: string, inspectedOn: string, score: number): Inspection => ({
  id,
  inspectedOn,
  score,
});

describe("gradeFor", () => {
  it.each([
    [100, "A"],
    [90, "A"],
    [89, "B"],
    [80, "B"],
    [79, "C"],
    [70, "C"],
    [69, "F"],
    [0, "F"],
  ])("%i -> %s", (score, grade) => {
    expect(gradeFor(score)).toBe(grade);
  });
});

describe("summarizeHealth", () => {
  it("returns nulls for no inspections", () => {
    expect(summarizeHealth([], now)).toEqual({
      average: null,
      grade: null,
      latestScore: null,
      latestOn: null,
      count: 0,
    });
  });

  it("averages the 5 most recent of 7", () => {
    const list = [
      insp("1", "2026-09-01", 100),
      insp("2", "2026-08-01", 90),
      insp("3", "2026-07-01", 80),
      insp("4", "2026-06-01", 70),
      insp("5", "2026-05-01", 60),
      insp("6", "2026-04-01", 0),
      insp("7", "2026-03-01", 0),
    ];
    const s = summarizeHealth(list, now);
    expect(s.count).toBe(5);
    expect(s.average).toBe(80);
    expect(s.grade).toBe("B");
    expect(s.latestScore).toBe(100);
    expect(s.latestOn).toBe("2026-09-01");
  });

  it("excludes inspections older than 24 months, keeps boundary", () => {
    const s = summarizeHealth(
      [insp("a", "2024-10-29", 90), insp("b", "2024-10-28", 10)],
      now,
    );
    expect(s.count).toBe(1);
    expect(s.average).toBe(90);
  });

  it("only-old inspections: null average but latest set", () => {
    const s = summarizeHealth(
      [insp("a", "2020-01-01", 70), insp("b", "2021-06-01", 95)],
      now,
    );
    expect(s).toEqual({
      average: null,
      grade: null,
      latestScore: 95,
      latestOn: "2021-06-01",
      count: 0,
    });
  });

  it("handles unsorted input and duplicate ids", () => {
    const s = summarizeHealth(
      [
        insp("a", "2026-01-01", 80),
        insp("b", "2026-06-01", 100),
        insp("a", "2026-01-01", 80),
      ],
      now,
    );
    expect(s.count).toBe(2);
    expect(s.average).toBe(90);
    expect(s.latestOn).toBe("2026-06-01");
  });

  it("rounds average to 1 decimal", () => {
    const s = summarizeHealth(
      [
        insp("a", "2026-01-03", 90),
        insp("b", "2026-01-02", 91),
        insp("c", "2026-01-01", 91),
      ],
      now,
    );
    expect(s.average).toBe(90.7);
  });

  it("property: finite and within min/max", () => {
    const arb = fc.array(
      fc.record({
        id: fc.string({ minLength: 1, maxLength: 4 }),
        inspectedOn: fc
          .date({ min: new Date("2020-01-01"), max: new Date("2026-12-31"), noInvalidDate: true })
          .map((d) => d.toISOString().slice(0, 10)),
        score: fc.integer({ min: 0, max: 100 }),
      }),
      { maxLength: 30 },
    );
    fc.assert(
      fc.property(arb, (list) => {
        const s = summarizeHealth(list, now);
        expect(Number.isNaN(s.average)).toBe(false);
        expect(Number.isNaN(s.latestScore)).toBe(false);
        if (s.average !== null) {
          const scores = list.map((i) => i.score);
          expect(s.count).toBeGreaterThan(0);
          expect(s.average).toBeGreaterThanOrEqual(Math.min(...scores));
          expect(s.average).toBeLessThanOrEqual(Math.max(...scores));
        } else {
          expect(s.count).toBe(0);
        }
      }),
    );
  });
});
