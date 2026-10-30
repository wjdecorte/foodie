"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { RestaurantView } from "@askkevin/core";
import { MapPinIcon } from "@/components/icons";
import { boundsOfPoints, roundMapBounds, viewsToMarkers } from "@/lib/map";
import { MAPS_KEY, MAP_ID, loadMapsLibs, type MapsLibs } from "./google-maps";
import { MarkerLayer } from "./marker-layer";
import { ViewTracker } from "./view-tracker";

/** Georgia metro, used until the first fit. */
const DEFAULT_CENTER = { lat: 33.95, lng: -84.3 };
const DEFAULT_ZOOM = 9;
const FIT_PADDING_PX = 56;
const PAN_ZOOM = 13;

type LoadState = { status: "idle" } | { status: "loading" } | { status: "ready"; libs: MapsLibs } | { status: "error" };

/**
 * Loads Google Maps once the pane is visible; never loads without a key. A failed load is retried
 * when the pane is shown again (phone tab) or by `retry`. Google reports a rejected key by calling
 * the global `gm_authFailure`; the handler lives only while this hook is mounted.
 */
function useMapsLibs(visible: boolean): { lib: LoadState; authFailed: boolean; retry: () => void } {
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [authFailed, setAuthFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const wanted = visible && MAPS_KEY !== "";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    const w = window as unknown as { gm_authFailure?: () => void };
    w.gm_authFailure = () => alive && setAuthFailed(true);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starting a load
    setState((s) => (s.status === "ready" ? s : { status: "loading" }));
    loadMapsLibs(MAPS_KEY).then(
      (libs) => alive && setState({ status: "ready", libs }),
      () => alive && setState({ status: "error" }),
    );
    return () => {
      alive = false;
      delete w.gm_authFailure;
    };
  }, [wanted, attempt]);
  const retry = () => setAttempt((n) => n + 1);
  return { lib: state, authFailed, retry };
}

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The query without `bounds`: setting the map area must not refit the map the user just framed. */
const withoutBounds = (query: string): string => {
  const p = new URLSearchParams(query);
  p.delete("bounds");
  return p.toString();
};

export interface MapViewProps {
  items: RestaurantView[];
  /** The list has loaded for `queryKey` (markers are hidden while it loads). */
  ready: boolean;
  /** Canonical API query of the current results (without cursor). */
  queryKey: string;
  boundsActive: boolean;
  /** Is the pane on screen (always from md up; on phones only on the Map tab). Nothing loads before this is true. */
  visible: boolean;
  selectedId: string | null;
  /** Increments for every "Show on map" request. */
  panToken: number;
  onToggle: (id: string) => void;
  onSearchArea: (bounds: { n: number; s: number; e: number; w: number }) => void;
  className?: string;
}

/**
 * The Google map pane. Pins are one per loaded result (no clustering in v1; the page size caps them).
 * View behaviour: fit the results on first data and after filter changes, never after the user moved
 * the map until filters change; "Search this area" offers the visible box as the `bounds` filter.
 */
export function MapView({ items, ready, queryKey, boundsActive, visible, selectedId, panToken, onToggle, onSearchArea, className = "" }: MapViewProps) {
  const { lib, authFailed, retry } = useMapsLibs(visible);
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const layerRef = useRef<MarkerLayer | null>(null);
  const [tracker] = useState(() => new ViewTracker());
  const moved = useSyncExternalStore(tracker.subscribe, tracker.getMoved, () => false);
  const [fitNonce, setFitNonce] = useState(0);

  const markers = useMemo(() => viewsToMarkers(items), [items]);
  const onToggleRef = useRef(onToggle);
  useEffect(() => {
    onToggleRef.current = onToggle;
  });

  const fittedKeyRef = useRef<string | null>(null);
  const handledPanRef = useRef(0);

  // Create the map once libs are loaded; tear it down cleanly on unmount.
  const libs = lib.status === "ready" ? lib.libs : null;
  useEffect(() => {
    const el = containerRef.current;
    if (!libs || !el) return;
    let created: google.maps.Map | null = null;
    const handles: google.maps.MapsEventListener[] = [];
    let ro: ResizeObserver | undefined;
    // One tick later: React's dev double-invoke (setup, cleanup, setup) then builds one map, not two.
    const timer = setTimeout(() => {
      const m = new libs.Map(el, {
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        mapId: MAP_ID,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: false,
        clickableIcons: false,
        colorScheme: "FOLLOW_SYSTEM" as google.maps.ColorScheme, // light/dark with the page (vector map ids)
      });
      created = m;
      layerRef.current = new MarkerLayer(libs.AdvancedMarkerElement, m, (id) => onToggleRef.current(id));
      // User moves are recognised causally (see ViewTracker), not by timing.
      handles.push(m.addListener("dragstart", () => tracker.userGesture()));
      handles.push(m.addListener("zoom_changed", () => tracker.zoomChanged()));
      handles.push(
        m.addListener("idle", () => {
          const b = m.getBounds()?.toJSON();
          if (!b || el.clientWidth === 0 || el.clientHeight === 0) return;
          tracker.idle(b);
        }),
      );
      // The pane changes size (phone tab shown again, window resized): re-fit unless the user has framed the map.
      let wasEmpty = el.clientWidth === 0 || el.clientHeight === 0;
      ro = new ResizeObserver(() => {
        const empty = el.clientWidth === 0 || el.clientHeight === 0;
        if (!empty) tracker.resized();
        if (!empty && wasEmpty && !tracker.getMoved()) {
          fittedKeyRef.current = null;
          setFitNonce((n) => n + 1);
        }
        wasEmpty = empty;
      });
      ro.observe(el);
      setMap(m); // the first fit (below) is what marks the camera app-driven; the creation idle just baselines
    }, 0);
    return () => {
      clearTimeout(timer);
      ro?.disconnect();
      for (const h of handles) h.remove();
      if (created) google.maps.event?.clearInstanceListeners(created);
      layerRef.current?.dispose();
      layerRef.current = null;
      if (created) {
        setMap(null);
        el.replaceChildren(); // Google offers no destroy(); drop its DOM so nothing keeps the map alive
      }
      tracker.reset();
      fittedKeyRef.current = null;
    };
  }, [libs, tracker]);

  // Markers follow the listed results. While a refetch is in flight the current markers stay (no flicker);
  // they are diffed by id when the new page arrives.
  useEffect(() => {
    if (!ready) return;
    layerRef.current?.sync(markers, selectedId);
  }, [map, markers, ready, selectedId]);

  // Clearing the Map area refits to the widened results; setting it does not (see withoutBounds).
  const wasBoundsRef = useRef(boundsActive);
  useEffect(() => {
    if (wasBoundsRef.current && !boundsActive) fittedKeyRef.current = null;
    wasBoundsRef.current = boundsActive;
  }, [boundsActive]);

  // Fit on first data and after filter changes, not after the user moved the map (Load more keeps the key).
  const fitKey = withoutBounds(queryKey);
  useEffect(() => {
    if (!map || !ready || fittedKeyRef.current === fitKey) return;
    const box = boundsOfPoints(markers);
    if (!box) return; // nothing to frame yet (an empty page); try again when results arrive
    fittedKeyRef.current = fitKey;
    tracker.programmatic();
    map.fitBounds(box, FIT_PADDING_PX);
  }, [map, ready, fitKey, markers, fitNonce, tracker]);

  // "Show on map": pan to the selected restaurant (after any fit above, in the same commit).
  useEffect(() => {
    if (!map || panToken === 0 || panToken === handledPanRef.current) return;
    handledPanRef.current = panToken;
    const m = markers.find((x) => x.id === selectedId);
    if (!m) return;
    tracker.programmatic();
    const to = { lat: m.lat, lng: m.lng };
    // Zoom first: a setZoom right after panTo would cancel the pan.
    if ((map.getZoom() ?? 0) < PAN_ZOOM) map.setZoom(PAN_ZOOM);
    if (prefersReducedMotion()) map.setCenter(to);
    else map.panTo(to);
  }, [map, panToken, selectedId, markers, tracker]);

  function searchThisArea() {
    const b = map?.getBounds()?.toJSON();
    if (!b) return;
    tracker.adopt(b);
    onSearchArea(roundMapBounds(b));
  }

  const noKey = MAPS_KEY === "";
  const failed = lib.status === "error";
  const unavailable = noKey || failed || authFailed;
  return (
    <section
      aria-label="Map"
      className={`relative min-h-0 bg-surface-sunken ${className}`}
    >
      {/* Google draws its own controls and attribution inside this element; nothing covers them. */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="size-full" />
      </div>

      {unavailable && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <p
            role="status"
            className="flex max-w-xs items-start gap-3 rounded-panel border-2 border-border-strong bg-surface-raised p-4 text-sm text-ink"
          >
            <MapPinIcon className="mt-0.5 size-5 shrink-0" />
            <span>
              <strong>Map unavailable</strong>:{" "}
              {noKey
                ? "no Google Maps key configured."
                : authFailed
                  ? "the Google Maps key was rejected."
                  : "Google Maps failed to load."}{" "}
              The list still works.
              {failed && !authFailed && (
                <button type="button" className="ak-btn ak-btn-page f-page mt-3 block text-sm" onClick={retry}>
                  Try again
                </button>
              )}
            </span>
          </p>
        </div>
      )}

      {!unavailable && lib.status !== "ready" && visible && (
        <p role="status" className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-ink-muted">
          Loading map…
        </p>
      )}

      {moved && (
        <button type="button" className="ak-btn ak-btn-panel f-fill absolute left-1/2 top-3 z-10 -translate-x-1/2" onClick={searchThisArea}>
          Search this area
        </button>
      )}
    </section>
  );
}
