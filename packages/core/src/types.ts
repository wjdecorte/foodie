export type Area = "cherokee" | "forsyth" | "cobb" | "north-fulton" | "dunwoody";
export type Grade = "A" | "B" | "C" | "F";

export interface Inspection {
  id: string;
  /** ISO date, YYYY-MM-DD */
  inspectedOn: string;
  score: number;
}

export interface HealthSummary {
  average: number | null;
  grade: Grade | null;
  latestScore: number | null;
  latestOn: string | null;
  count: number;
}
