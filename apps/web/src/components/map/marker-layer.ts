import { markerAccessibleName, markerRampTier, markerRatingText, type MarkerData } from "@/lib/map";

/*
 * The set of exit-style markers on one map, kept in step with the listed restaurants by id:
 * markers are added, updated in place and removed, never rebuilt wholesale (no flicker, no leaks).
 *
 * Uses the documented clickable-marker API: `gmpClickable: true`, `title` (the accessible name) and the
 * `gmp-click` event. Google then gives the marker element role="button" and tabindex="0", so Tab,
 * Enter and Space work natively. The marker content is a NON-interactive `.ak-pin` (styled in
 * globals.css; focus ring on `gmp-advanced-marker:focus-visible .ak-pin`). It carries the Google rating
 * and nothing else.
 */

const CHECK_SVG =
  '<svg data-check viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

interface Entry {
  marker: google.maps.marker.AdvancedMarkerElement;
  el: HTMLDivElement;
  data: MarkerData;
  selected: boolean;
  onClick: () => void;
}

function paint(entry: Pick<Entry, "marker" | "el">, data: MarkerData, selected: boolean): void {
  const { marker, el } = entry;
  marker.title = markerAccessibleName(data.name, data.rating);
  if (selected) marker.setAttribute("aria-current", "true");
  else marker.removeAttribute("aria-current");
  el.dataset["tier"] = String(markerRampTier(data.rating));
  el.dataset["selected"] = String(selected);
  // Selected is a shape cue (check) as well as the yellow keylined fill.
  el.innerHTML = `<span class="ak-pin-face">${selected ? CHECK_SVG : ""}<span class="ak-pin-num"></span></span>`;
  el.querySelector(".ak-pin-num")!.textContent = markerRatingText(data.rating);
}

export class MarkerLayer {
  private entries = new Map<string, Entry>();

  constructor(
    private readonly Marker: typeof google.maps.marker.AdvancedMarkerElement,
    private readonly map: google.maps.Map,
    private readonly onToggle: (id: string) => void,
    /** false = a plain, non-clickable marker (no role, no tab stop, no click): the single-marker detail map. */
    private readonly interactive = true,
  ) {}

  sync(items: readonly MarkerData[], selectedId: string | null): void {
    const wanted = new Set(items.map((i) => i.id));
    for (const [id, e] of this.entries) {
      if (!wanted.has(id)) this.remove(id, e);
    }
    for (const data of items) {
      const selected = data.id === selectedId;
      const zIndex = selected ? 1000 : markerRampTier(data.rating) + 1;
      const existing = this.entries.get(data.id);
      if (!existing) {
        const el = document.createElement("div");
        el.className = "ak-pin";
        el.setAttribute("aria-hidden", "true"); // the marker element carries the name
        const onClick = () => this.onToggle(data.id);
        const marker = new this.Marker({
          map: this.map,
          position: { lat: data.lat, lng: data.lng },
          content: el,
          zIndex,
          gmpClickable: this.interactive,
        });
        if (!this.interactive) el.dataset["static"] = "true";
        paint({ marker, el }, data, selected);
        if (this.interactive) marker.addEventListener("gmp-click", onClick);
        this.entries.set(data.id, { marker, el, data, selected, onClick });
        continue;
      }
      if (existing.data.lat !== data.lat || existing.data.lng !== data.lng) existing.marker.position = { lat: data.lat, lng: data.lng };
      if (existing.data.rating !== data.rating || existing.data.name !== data.name || existing.selected !== selected) {
        paint(existing, data, selected); // the marker element stays, so keyboard focus is kept
      }
      existing.marker.zIndex = zIndex;
      existing.data = data;
      existing.selected = selected;
    }
  }

  private remove(id: string, e: Entry): void {
    e.marker.removeEventListener("gmp-click", e.onClick);
    e.marker.map = null;
    this.entries.delete(id);
  }

  dispose(): void {
    for (const [id, e] of [...this.entries]) this.remove(id, e);
  }
}
