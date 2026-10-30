"use client";

import { useCallback, useEffect, useState } from "react";
import { roundCoord } from "@/lib/filter-url";

/*
 * "Near me" privacy: coordinates are requested only when the person selects Near me, rounded to
 * 2 decimals (about 1 km), and kept in memory and sessionStorage (this tab only). They are never
 * written to the URL (the URL carries only `nearme=<radiusMi>`) and are merged into the API query
 * by `apiQueryString` alone.
 */

const STORAGE_KEY = "ask-kevin:nearme";

export interface Coords {
  lat: number;
  lng: number;
}
export type NearMeProblem = "denied" | "unavailable" | "unsupported";

function readStored(): Coords | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    if (typeof v === "object" && v !== null) {
      const { lat, lng } = v as Record<string, unknown>;
      if (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
    }
  } catch {
    /* storage blocked or corrupt: treat as no coordinates */
  }
  return null;
}

function writeStored(c: Coords | null): void {
  try {
    if (c) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(c));
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* in-memory only */
  }
}

export function useNearMe() {
  const [coords, setCoords] = useState<Coords | null>(null);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<NearMeProblem | null>(null);

  // sessionStorage is not available during SSR; read it after mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from sessionStorage
    setCoords(readStored());
  }, []);

  /** Asks the browser for the position. Resolves with rounded coordinates, or null (problem is set). */
  const request = useCallback((): Promise<Coords | null> => {
    setProblem(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setProblem("unsupported");
      return Promise.resolve(null);
    }
    setLocating(true);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const c = { lat: roundCoord(pos.coords.latitude), lng: roundCoord(pos.coords.longitude) };
          writeStored(c);
          setCoords(c);
          setLocating(false);
          resolve(c);
        },
        (err) => {
          setProblem(err.code === err.PERMISSION_DENIED ? "denied" : "unavailable");
          setLocating(false);
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
      );
    });
  }, []);

  /** Forgets the position (Near me turned off). */
  const clear = useCallback(() => {
    writeStored(null);
    setCoords(null);
    setProblem(null);
  }, []);

  return { coords, locating, problem, request, clear };
}
