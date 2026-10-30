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
  /** Markers constructed so far (reuse is asserted by counting these). */
  createdMarkers: number;
  /** Every programmatic view call, in order. */
  calls: Array<{ type: "setCenter" | "panTo" | "setZoom" | "fitBounds"; arg: unknown; padding?: number }>;
  /** Listeners added minus removed, across maps. */
  activeListeners(): number;
  /** `idle` events scheduled but not yet delivered (they arrive 600-1800ms after a camera change, like a real map). */
  idlePending(): number;
  markers(): Array<{ lat: number; lng: number; text: string; attached: boolean }>;
  attachedMarkerCount(): number;
  center(): { lat: number; lng: number };
  zoom(): number;
  bounds(): FakeBounds;
  /**
   * Simulates the user moving the map to this viewport: `dragstart` (pan) or `zoom_changed` (pinch/wheel)
   * fire first, the camera changes, and `idle` follows after the usual late delay.
   */
  moveTo(b: FakeBounds, gesture?: "drag" | "zoom"): void;
}

declare global {
  interface Window {
    __fakeMaps: FakeMapsApi;
    /** Test override for the idle delay (ms); unset = seeded random 600-1800ms. */
    __fakeIdleDelayMs?: number;
  }
}

/** Runs in the page. Must be self-contained (it is serialised with toString). */
function fakeGoogleMaps(): void {
  type LL = { lat: number; lng: number };
  const w = window as unknown as Record<string, unknown> & { google?: { maps?: Record<string, unknown> } };
  const calls: FakeMapsApi["calls"] = [];
  let listeners = 0;
  let idlePending = 0;
  let created = 0;
  const allMarkers: Marker[] = [];
  let mapCount = 0;
  let latest: FakeMap | null = null;
  const options: Array<Record<string, unknown>> = [];
  const state = { loadedScripts: 0 };

  let seed = 20260101;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const idleDelay = () => {
    const o = (window as unknown as { __fakeIdleDelayMs?: number }).__fakeIdleDelayMs;
    return typeof o === "number" ? o : 600 + rnd() * 1200;
  };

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
    markers = new Set<Marker>();
    lastKey = "";
    constructor(container: HTMLElement, opts: Record<string, unknown>) {
      mapCount++;
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      latest = this;
      options.push(JSON.parse(JSON.stringify(opts)));
      this.container = container;
      if (getComputedStyle(container).position === "static") container.style.position = "relative";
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
      this.lastKey = this.viewKey();
      new ResizeObserver(() => {
        this.paint();
        this.changed();
      }).observe(container);
      this.scheduleIdle();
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
      const { w: cw, h: ch } = this.size();
      return `${this.center.lat.toFixed(6)},${this.center.lng.toFixed(6)},${this.zoom.toFixed(4)},${Math.round(cw)}x${Math.round(ch)}`;
    }
    fire(name: string) {
      for (const h of [...(this.handlers.get(name) ?? [])]) h();
    }
    /** Every camera change (app or user) is followed by its own late `idle`, like a real map (idle only when something changed). */
    changed() {
      this.paint();
      const key = this.viewKey();
      if (key === this.lastKey) return;
      this.lastKey = key;
      this.scheduleIdle();
    }
    scheduleIdle() {
      idlePending++;
      setTimeout(() => {
        idlePending--;
        this.fire("idle");
      }, idleDelay());
    }
    setZoomInternal(z: number) {
      const before = this.zoom;
      this.zoom = z;
      if (Math.abs(before - z) > 1e-9) this.fire("zoom_changed");
    }
    setCenter(c: unknown) {
      calls.push({ type: "setCenter", arg: toLL(c) });
      this.center = toLL(c);
      this.changed();
    }
    panTo(c: unknown) {
      calls.push({ type: "panTo", arg: toLL(c) });
      this.center = toLL(c);
      this.changed();
    }
    setZoom(z: number) {
      calls.push({ type: "setZoom", arg: z });
      this.setZoomInternal(z);
      this.changed();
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
      this.setZoomInternal(Math.min(20, Math.max(0, z)));
      this.center = { lat: (b.north + b.south) / 2, lng: (b.east + b.west) / 2 };
      this.changed();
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
      return {
        remove: () => {
          const cur = this.handlers.get(name) ?? [];
          if (!cur.includes(fn)) return; // already removed (or cleared with the instance)
          listeners--;
          this.handlers.set(name, cur.filter((f) => f !== fn));
        },
      };
    }
  }

  /**
   * Faithful to google.maps.marker.AdvancedMarkerElement: the marker IS a `gmp-advanced-marker` element.
   * Only a marker with `gmpClickable` gets role=button, tabindex=0 and an aria-label from `title`, and only
   * such a marker dispatches `gmp-click` (on click, and on Enter/Space). DOM clicks on the content of a
   * non-clickable marker do nothing.
   */
  class Marker extends HTMLElement {
    private _map: FakeMap | null = null;
    private _clickable = false;
    private _z: number | null = null;
    private _content: HTMLElement | null = null;
    position: LL | null = null;
    constructor(opts: { map?: FakeMap | null; position?: unknown; content?: HTMLElement; zIndex?: number; title?: string; gmpClickable?: boolean } = {}) {
      super();
      created++;
      allMarkers.push(this);
      this.setAttribute("data-fake-marker", "");
      this.style.cssText = "position:absolute;left:0;top:0;display:block;transform:translate(-50%,-100%)";
      this.addEventListener("click", () => {
        if (this._clickable) this.dispatchEvent(new Event("gmp-click"));
      });
      this.addEventListener("keydown", (e) => {
        if (this._clickable && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          this.dispatchEvent(new Event("gmp-click"));
        }
      });
      if (opts.content) this.content = opts.content;
      if (opts.position) this.position = toLL(opts.position);
      if (typeof opts.zIndex === "number") this._z = opts.zIndex;
      if (opts.title !== undefined) this.title = opts.title;
      this.gmpClickable = opts.gmpClickable === true;
      this.map = opts.map ?? null;
    }
    get content() {
      return this._content;
    }
    set content(c: HTMLElement | null) {
      this._content?.remove();
      this._content = c;
      if (c) this.append(c);
    }
    get gmpClickable() {
      return this._clickable;
    }
    set gmpClickable(v: boolean) {
      this._clickable = v;
      if (v) {
        this.setAttribute("role", "button");
        this.setAttribute("tabindex", "0");
        const t = this.getAttribute("title");
        if (t) this.setAttribute("aria-label", t);
      } else {
        this.removeAttribute("role");
        this.removeAttribute("tabindex");
        this.removeAttribute("aria-label");
      }
    }
    get title() {
      return this.getAttribute("title") ?? "";
    }
    set title(v: string) {
      this.setAttribute("title", v);
      if (this._clickable) this.setAttribute("aria-label", v);
    }
    get zIndex() {
      return this._z;
    }
    set zIndex(z: number | null) {
      this._z = z;
      this.style.zIndex = String(z ?? 0);
    }
    get map() {
      return this._map;
    }
    set map(m: FakeMap | null) {
      if (this._map === m) return;
      if (this._map) {
        this._map.markers.delete(this);
        this.remove();
      }
      this._map = m;
      if (m) {
        m.markers.add(this);
        m.layer.append(this);
        this.place();
      }
    }
    place() {
      if (!this._map || !this.position) return;
      const { x, y } = this._map.project(this.position);
      this.style.left = `${x}px`;
      this.style.top = `${y}px`;
      this.style.zIndex = String(this._z ?? 0);
    }
  }
  customElements.define("gmp-advanced-marker", Marker);

  const api: FakeMapsApi = {
    get loadedScripts() {
      return state.loadedScripts;
    },
    options,
    get maps() {
      return mapCount;
    },
    get createdMarkers() {
      return created;
    },
    calls,
    activeListeners: () => listeners,
    idlePending: () => idlePending,
    markers: () =>
      allMarkers.map((m) => ({ lat: m.position?.lat ?? NaN, lng: m.position?.lng ?? NaN, text: m.content?.textContent?.trim() ?? "", attached: m.map !== null })),
    attachedMarkerCount: () => allMarkers.filter((m) => m.map !== null).length,
    center: () => ({ ...latest!.center }),
    zoom: () => latest!.zoom,
    bounds: () => latest!.getBoundsLiteral(),
    moveTo(b, gesture = "drag") {
      const m = latest!;
      const { w: cw, h: ch } = m.size();
      const z = Math.log2(Math.min((cw * 360) / (256 * (b.east - b.west)), (ch * 360) / (256 * (b.north - b.south))));
      if (gesture === "drag") m.fire("dragstart");
      m.center = { lat: (b.north + b.south) / 2, lng: (b.east + b.west) / 2 };
      m.setZoomInternal(z);
      m.changed();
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
  maps["event"] = {
    clearInstanceListeners: (m: FakeMap) => {
      for (const list of m.handlers.values()) listeners -= list.length;
      m.handlers.clear();
    },
  };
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
