"use client";

import { useEffect, useRef } from "react";
import type { MarkerData } from "@/lib/map";
import { MAPS_KEY, MAP_ID } from "./google-maps";
import { MapNotice } from "./MapNotice";
import { MarkerLayer } from "./marker-layer";
import { useMapsLibs } from "./use-maps-libs";

const ZOOM = 15;

/**
 * A single-restaurant map: one exit-style marker with the Google rating, centred on the restaurant.
 * Not interactive beyond Google's own controls: no list, no selection, no clickable marker, so nothing
 * here adds a tab stop of ours and the page's keyboard flow passes straight through. Cooperative
 * gestures keep one-finger scrolling (and the wheel) on the page. No key means the same quiet notice
 * as the browse map and nothing is requested from Google.
 */
export function LocationMap({ marker, className = "" }: { marker: MarkerData; className?: string }) {
  const { lib, authFailed, retry } = useMapsLibs(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const libs = lib.status === "ready" ? lib.libs : null;
  const { id, name, lat, lng, rating } = marker;

  useEffect(() => {
    const el = containerRef.current;
    if (!libs || !el) return;
    let created: google.maps.Map | null = null;
    let layer: MarkerLayer | null = null;
    // One tick later: React's dev double-invoke (setup, cleanup, setup) then builds one map, not two.
    const timer = setTimeout(() => {
      const m = new libs.Map(el, {
        center: { lat, lng },
        zoom: ZOOM,
        mapId: MAP_ID,
        gestureHandling: "cooperative",
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: false,
        clickableIcons: false,
        colorScheme: "FOLLOW_SYSTEM" as google.maps.ColorScheme,
      });
      created = m;
      layer = new MarkerLayer(libs.AdvancedMarkerElement, m, () => undefined, false);
      layer.sync([{ id, name, lat, lng, rating }], null);
    }, 0);
    return () => {
      clearTimeout(timer);
      layer?.dispose();
      if (created) {
        google.maps.event?.clearInstanceListeners(created);
        el.replaceChildren(); // Google offers no destroy(); drop its DOM so nothing keeps the map alive
      }
    };
  }, [libs, id, name, lat, lng, rating]);

  const noKey = MAPS_KEY === "";
  const failed = lib.status === "error";
  const unavailable = noKey || failed || authFailed;
  return (
    <section
      aria-label="Location map"
      data-testid="detail-map"
      data-block="map"
      className={`relative h-72 rounded-sm border-2 border-border-strong bg-surface-sunken md:h-96 ${className}`}
    >
      {/* Google draws its own controls and attribution inside this element; nothing covers them. */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="size-full" />
      </div>
      {unavailable && (
        <MapNotice reason={noKey ? "no-key" : authFailed ? "auth" : "load"} rest="The rest of the page still works." onRetry={failed && !authFailed ? retry : undefined} />
      )}
      {!unavailable && lib.status !== "ready" && (
        <p role="status" className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-ink-muted">
          Loading map…
        </p>
      )}
    </section>
  );
}
