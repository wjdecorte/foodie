import type { RestaurantView } from "@askkevin/core";
import { CheckIcon, MapPinIcon } from "@/components/icons";
import { cuisineLabel } from "@/lib/cuisines";
import { markerLabel, ratingState } from "@/lib/row-format";
import { HealthBadge } from "./HealthBadge";
import { MileMarker } from "./MileMarker";
import { PriceTier } from "./PriceTier";
import { GoogleLabel, RatingValue } from "./RatingBlock";
import { Slot, StatBox } from "./StatBox";

/**
 * One exit service panel: name + cuisine tags, the mile-marker badge, then the stat box.
 * Pure presentation; `origin` is the user's rounded position held in memory when Near me is
 * active (else null), used only to compute the badge locally.
 */
export function RestaurantRow({
  view,
  origin,
  selected = false,
  onShowOnMap,
}: {
  view: RestaurantView;
  origin: { lat: number; lng: number } | null;
  /** This restaurant is the one selected on the map (aria-current + the keylined check badge). */
  selected?: boolean;
  onShowOnMap?: (id: string) => void;
}) {
  const e = view.establishment;
  // Only an ok Google block may speak for cuisine and price.
  const google = view.google?.status === "ok" ? view.google : null;
  const cuisines = google?.cuisines ?? [];
  const marker = markerLabel(e, origin);
  const rating = ratingState(view.google);

  return (
    <li
      id={`row-${e.id}`}
      data-testid="restaurant-row"
      aria-current={selected ? "true" : undefined}
      className="ak-row flex scroll-mt-20 flex-col gap-2.5 px-4 py-3.5 md:scroll-mt-2"
    >
      <div className="flex items-start justify-between gap-3">
        {/*
          Name + tags are one block with one reserved height (two name lines below md, one at md
          and up, plus the tag row), so rows never change height with name length. The name is
          clamped visually only: the full text stays in the DOM, the accessible name and title.
          Spare space falls at the bottom of the block, above the stat box. The h3 clips (line-clamp
          is overflow:hidden), so px-2/py-1.5 with equal negative margins give the 5px focus ring room
          without changing layout. A tag row that wraps to two lines would exceed the reserved
          min-h (acceptable: tags are 1-2 short words; the all-rows height test would catch it).
        */}
        <div className="flex min-h-[4.96875rem] min-w-0 flex-1 flex-col gap-1.5 md:min-h-[3.421875rem]">
          <h3 className="-mx-2 -my-1.5 line-clamp-2 px-2 py-1.5 text-md font-semibold leading-snug md:line-clamp-1">
            {/* Keep this a full-page anchor (not next/link): the detail page's "Back to results" reads document.referrer. */}
            <a href={`/restaurants/${e.id}`} title={e.name} className="f-sign text-on-panel [overflow-wrap:anywhere]">
              {e.name}
            </a>
          </h3>
          <div className="flex min-h-6 items-center justify-between gap-2">
            <p className="flex flex-wrap gap-1.5">
              {cuisines.length > 0 && <span className="sr-only">Cuisine: </span>}
              {cuisines.map((c) => (
                <span key={c} data-testid="cuisine-tag" className="rounded-sm border border-panel-keyline px-1.5 text-xs leading-5">
                  {cuisineLabel(c)}
                </span>
              ))}
            </p>
            {/*
              Task 19: the Save / shortlist control goes here. Nothing is rendered yet; it will be a
              44px box, zero width until then so it does not narrow the tags.
            */}
            <div data-slot="save" className="w-0 shrink-0" />
          </div>
        </div>
        <MileMarker label={marker} />
      </div>
      <StatBox
        rating={
          <Slot term={<GoogleLabel url={rating.url} restaurant={e.name} />}>
            <RatingValue google={view.google} />
          </Slot>
        }
        price={<PriceTier tier={google?.priceTier} unavailable={google === null} />}
        health={<HealthBadge health={view.health} />}
      />
      {onShowOnMap && (
        <div className="flex min-h-11 items-center justify-between gap-2 md:min-h-9">
          {selected ? (
            <span data-testid="selected-badge" className="ak-sel-badge">
              <CheckIcon className="size-4" />
              Selected
            </span>
          ) : (
            <span />
          )}
          <button
            type="button"
            aria-label={`Show on map: ${e.name}`}
            className="ak-btn ak-btn-sign f-sign text-sm md:min-h-9"
            onClick={() => onShowOnMap(e.id)}
          >
            <MapPinIcon className="size-4" />
            Show on map
          </button>
        </div>
      )}
    </li>
  );
}
