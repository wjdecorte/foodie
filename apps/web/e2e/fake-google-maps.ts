import type { BrowserContext, Page } from "@playwright/test";

/*
 * A FAKE `google.maps` for the e2e suite (there is no Google Maps key in CI). It is served in place
 * of https://maps.googleapis.com/maps/api/js via page.route and implements only what the app uses:
 *   - the loader's bootstrap contract (`google.maps.importLibrary`, and the `__ib__` callback),
 *   - Map: setCenter, panTo, setZoom, getZoom, getCenter, fitBounds, getBounds, addListener
 *     ("idle" only fires when the viewport really changed, like the real API),
 *   - AdvancedMarkerElement: content, map, position, zIndex.
 * It paints a neutral grid and positions marker content with a flat projection, so markers are real,
 * visible, focusable DOM. Everything is recorded on `window.__fakeMaps` for assertions.
 */

export interface FakeBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface FakeMapsApi {
  loadedScripts: number;
  options: Array<Record<string, unknown>>;
  maps: number;
  /** Every programmatic view call, in order. */
  calls: Array<{ type: "setCenter" | "panTo" | "setZoom" | "fitBounds"; arg: unknown; padding?: number }>;
  /** Listeners added minus removed, across maps and markers. */
  activeListeners(): number;
  markers(): Array<{ lat: number; lng: number; text: string; attached: boolean }>;
  attachedMarkerCount(): number;
  center(): { lat: number; lng: number };
  zoom(): number;
  bounds(): FakeBounds;
  /** Simulates the user panning/zooming the map to this viewport. */
  moveTo(b: FakeBounds): void;
}

declare global {
  interface Window {
    __fakeMaps: FakeMapsApi;
  }
}

/** Runs in the page. Must be self-contained (it is serialised with toString). */
function fakeGoogleMaps(): void {
  type LL = { lat: number; lng: number };
  const w = window as unknown as Record<string, unknown> & { google?: { maps?: Record<string, unknown> } };
  const calls: FakeMapsApi["calls"] = [];
  let listeners = 0;
  const allMarkers: Marker[] = [];
  let mapCount = 0;
  let latest: FakeMap | null = null;
  const options: Array<Record<string, unknown>> = [];
  const state = { loadedScripts: 0 };

  const toLL = (p: unknown): LL => {
    const o = p as { lat: number | (() => number); lng: number | (() => number) };
    return { lat: typeof o.lat === "function" ? o.lat() : o.lat, lng: typeof o.lng === "function" ? o.lng() : o.lng };
  };

  class FakeMap {
    container: HTMLElement;
    layer: HTMLElement;
    center: LL = { lat: 0, lng: 0 };
    zoom = 3;
    handlers = new Map<string, Array<() => void>>();
    lastIdleKey = "";
    timer: ReturnType<typeof setTimeout> | undefined;
    markers = new Set<Marker>();
    constructor(container: HTMLElement, opts: Record<string, unknown>) {
      mapCount++;
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      latest = this;
      options.push(JSON.parse(JSON.stringify(opts)));
      this.container = container;
      container.style.position = "relative";
      container.style.overflow = "hidden";
      container.style.background =
        "repeating-linear-gradient(0deg, transparent 0 63px, rgba(90,110,100,.28) 63px 64px), repeating-linear-gradient(90deg, transparent 0 63px, rgba(90,110,100,.28) 63px 64px), #dfe7e2";
      this.layer = document.createElement("div");
      this.layer.setAttribute("data-fake-map-layer", "");
      this.layer.style.cssText = "position:absolute;inset:0";
      const note = document.createElement("span");
      note.textContent = "Fake map (test stub)";
      note.style.cssText = "position:absolute;left:6px;bottom:4px;font:11px sans-serif;color:#33413a;background:#fffd;padding:1px 4px;border-radius:2px";
      container.append(this.layer, note);
      if (opts["center"]) this.center = toLL(opts["center"]);
      if (typeof opts["zoom"] === "number") this.zoom = opts["zoom"];
      new ResizeObserver(() => {
        this.paint();
      }).observe(container);
      this.queueIdle(true);
    }
    size() {
      const r = this.container.getBoundingClientRect();
      return { w: r.width, h: r.height };
    }
    pxPerDeg() {
      return (256 * Math.pow(2, this.zoom)) / 360;
    }
    project(p: LL) {
      const { w: cw, h: ch } = this.size();
      const k = this.pxPerDeg();
      return { x: cw / 2 + (p.lng - this.center.lng) * k, y: ch / 2 - (p.lat - this.center.lat) * k };
    }
    getBoundsLiteral(): FakeBounds {
      const { w: cw, h: ch } = this.size();
      const k = this.pxPerDeg();
      return {
        north: this.center.lat + ch / 2 / k,
        south: this.center.lat - ch / 2 / k,
        east: this.center.lng + cw / 2 / k,
        west: this.center.lng - cw / 2 / k,
      };
    }
    paint() {
      for (const m of this.markers) m.place();
    }
    viewKey() {
      return `${this.center.lat.toFixed(6)},${this.center.lng.toFixed(6)},${this.zoom.toFixed(4)},${Math.round(this.size().w)}x${Math.round(this.size().h)}`;
    }
    queueIdle(force = false) {
      this.paint();
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const key = this.viewKey();
        if (!force && key === this.lastIdleKey) return; // the real API does not fire idle when nothing changed
        this.lastIdleKey = key;
        for (const h of this.handlers.get("idle") ?? []) h();
      }, 30);
    }
    setCenter(c: unknown) {
      calls.push({ type: "setCenter", arg: toLL(c) });
      this.center = toLL(c);
      this.queueIdle();
    }
    panTo(c: unknown) {
      calls.push({ type: "panTo", arg: toLL(c) });
      this.center = toLL(c);
      this.queueIdle();
    }
    setZoom(z: number) {
      calls.push({ type: "setZoom", arg: z });
      this.zoom = z;
      this.queueIdle();
    }
    getZoom() {
      return this.zoom;
    }
    getCenter() {
      const c = this.center;
      return { lat: () => c.lat, lng: () => c.lng, toJSON: () => c };
    }
    fitBounds(b: FakeBounds, padding = 0) {
      calls.push({ type: "fitBounds", arg: b, padding });
      const { w: cw, h: ch } = this.size();
      const spanLat = Math.max(b.north - b.south, 1e-6);
      const spanLng = Math.max(b.east - b.west, 1e-6);
      const availW = Math.max(cw - 2 * padding, 32);
      const availH = Math.max(ch - 2 * padding, 32);
      const z = Math.log2(Math.min((availW * 360) / (256 * spanLng), (availH * 360) / (256 * spanLat)));
      this.zoom = Math.min(20, Math.max(0, z));
      this.center = { lat: (b.north + b.south) / 2, lng: (b.east + b.west) / 2 };
      this.queueIdle();
    }
    getBounds() {
      if (this.size().w === 0) return undefined;
      const b = this.getBoundsLiteral();
      return { toJSON: () => b };
    }
    addListener(name: string, fn: () => void) {
      listeners++;
      const list = this.handlers.get(name) ?? [];
      list.push(fn);
      this.handlers.set(name, list);
      let removed = false;
      return {
        remove: () => {
          if (removed) return;
          removed = true;
          listeners--;
          this.handlers.set(name, (this.handlers.get(name) ?? []).filter((f) => f !== fn));
        },
      };
    }
  }

  class Marker {
    private _map: FakeMap | null = null;
    position: LL | null = null;
    private _z: number | null = null;
    get zIndex() {
      return this._z;
    }
    set zIndex(z: number | null) {
      this._z = z;
      this.wrapper.style.zIndex = String(z ?? 0);
    }
    content: HTMLElement | null = null;
    wrapper = document.createElement("div");
    constructor(opts: { map?: FakeMap | null; position?: unknown; content?: HTMLElement; zIndex?: number } = {}) {
      allMarkers.push(this);
      this.wrapper.setAttribute("data-fake-marker", "");
      this.wrapper.style.cssText = "position:absolute;left:0;top:0;transform:translate(-50%,-100%)";
      this.content = opts.content ?? null;
      if (this.content) this.wrapper.append(this.content);
      if (opts.position) this.position = toLL(opts.position);
      if (typeof opts.zIndex === "number") this._z = opts.zIndex;
      this.map = opts.map ?? null;
    }
    get map() {
      return this._map;
    }
    set map(m: FakeMap | null) {
      if (this._map === m) return;
      if (this._map) {
        this._map.markers.delete(this);
        this.wrapper.remove();
      }
      this._map = m;
      if (m) {
        m.markers.add(this);
        m.layer.append(this.wrapper);
        this.place();
      }
    }
    place() {
      if (!this._map || !this.position) return;
      const { x, y } = this._map.project(this.position);
      this.wrapper.style.left = `${x}px`;
      this.wrapper.style.top = `${y}px`;
      this.wrapper.style.zIndex = String(this.zIndex ?? 0);
    }
  }

  const api: FakeMapsApi = {
    get loadedScripts() {
      return state.loadedScripts;
    },
    options,
    get maps() {
      return mapCount;
    },
    calls,
    activeListeners: () => listeners,
    markers: () =>
      allMarkers.map((m) => ({ lat: m.position?.lat ?? NaN, lng: m.position?.lng ?? NaN, text: m.content?.textContent?.trim() ?? "", attached: m.map !== null })),
    attachedMarkerCount: () => allMarkers.filter((m) => m.map !== null).length,
    center: () => ({ ...latest!.center }),
    zoom: () => latest!.zoom,
    bounds: () => latest!.getBoundsLiteral(),
    moveTo(b) {
      const m = latest!;
      const { w: cw, h: ch } = m.size();
      m.center = { lat: (b.north + b.south) / 2, lng: (b.east + b.west) / 2 };
      m.zoom = Math.log2(Math.min((cw * 360) / (256 * (b.east - b.west)), (ch * 360) / (256 * (b.north - b.south))));
      m.queueIdle();
    },
  };
  w["__fakeMaps"] = api;

  state.loadedScripts++;
  const maps = (w.google = w.google ?? {}).maps ?? ((w.google!.maps = {}) as Record<string, unknown>);
  const libs: Record<string, unknown> = {
    maps: { Map: FakeMap },
    marker: { AdvancedMarkerElement: Marker },
  };
  maps["importLibrary"] = async (name: string) => libs[name];
  // The loader's bootstrap passes `callback=google.maps.__ib__` and resolves its promise from it.
  const cb = maps["__ib__"];
  if (typeof cb === "function") (cb as () => void)();
}

const SCRIPT = `(${fakeGoogleMaps.toString()})();`;

export const MAPS_URL = "https://maps.googleapis.com/maps/api/js*";

/** Serves the fake in place of the Maps JS API. Returns a counter of requests to Google hosts. */
export async function installFakeGoogleMaps(page: Page | BrowserContext): Promise<{ requests: () => string[] }> {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (/googleapis\.com|gstatic\.com|google\.com/.test(new URL(r.url()).hostname)) seen.push(r.url());
  });
  await page.route(MAPS_URL, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: SCRIPT }));
  return { requests: () => seen };
}

/** The script fails to load (network error). */
export async function failGoogleMaps(page: Page | BrowserContext): Promise<{ requests: () => string[] }> {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (/googleapis\.com|gstatic\.com|google\.com/.test(new URL(r.url()).hostname)) seen.push(r.url());
  });
  await page.route(MAPS_URL, (route) => route.abort("failed"));
  return { requests: () => seen };
}
