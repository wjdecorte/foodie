import { importLibrary, setOptions } from "@googlemaps/js-api-loader";

/*
 * Google Maps JS API loading. Browser-only: this module is imported by client components and its
 * functions are called from effects, never during render.
 *
 *   NEXT_PUBLIC_GOOGLE_MAPS_API_KEY   browser key (restrict by HTTP referrer at deploy); no key = no map
 *   NEXT_PUBLIC_GOOGLE_MAP_ID         optional Map ID (AdvancedMarkerElement needs one); default DEMO_MAP_ID
 *
 * NEXT_PUBLIC_* values are inlined at build time, so they must be read as literal property accesses.
 */
export const MAPS_KEY: string = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
export const MAP_ID: string = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || "DEMO_MAP_ID";

export interface MapsLibs {
  Map: typeof google.maps.Map;
  AdvancedMarkerElement: typeof google.maps.marker.AdvancedMarkerElement;
}

let optionsSet = false;
let loading: Promise<MapsLibs> | null = null;

/** Loads the `maps` and `marker` libraries once; a failed load can be retried by calling again. */
export function loadMapsLibs(key: string): Promise<MapsLibs> {
  if (!loading) {
    if (!optionsSet) {
      setOptions({ key, v: "weekly" });
      optionsSet = true;
    }
    loading = Promise.all([importLibrary("maps"), importLibrary("marker")]).then(
      ([maps, marker]) => ({ Map: maps.Map, AdvancedMarkerElement: marker.AdvancedMarkerElement }),
      (err: unknown) => {
        loading = null;
        throw err;
      },
    );
  }
  return loading;
}
