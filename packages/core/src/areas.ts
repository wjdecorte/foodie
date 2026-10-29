import type { Area } from "./types";

const COUNTY_AREAS: Record<string, Area> = {
  cherokee: "cherokee",
  forsyth: "forsyth",
  cobb: "cobb",
};

const NORTH_FULTON_CITIES = new Set(["milton", "alpharetta", "roswell", "johns creek", "sandy springs"]);

function clean(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

export function areaForCity(city: string, county: string): Area | null {
  const c = clean(city);
  const k = clean(county).replace(/ county$/, "");
  const byCounty = COUNTY_AREAS[k];
  if (byCounty) return byCounty;
  if (k === "fulton" && NORTH_FULTON_CITIES.has(c)) return "north-fulton";
  if (k === "dekalb" && c === "dunwoody") return "dunwoody";
  return null;
}
