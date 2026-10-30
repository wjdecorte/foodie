import type { ReactNode } from "react";
import type { RestaurantView } from "@askkevin/core";
import { CheckIcon, MapPinIcon } from "@/components/icons";
import { cuisineLabel } from "@/lib/cuisines";
import { markerLabel, ratingState } from "@/lib/row-format";
import { HealthBadge } from "./HealthBadge";
import { MileMarker } from "./MileMarker";
import { PriceTier } from "./PriceTier";
import { GoogleLabel, RatingValue } from "./RatingBlock";
import { SaveButton } from "./SaveButton";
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
  showSave = true,
  actions,
  trailing,
}: {
  view: RestaurantView;
  origin: { lat: number; lng: number } | null;
  /** This restaurant is the one selected on the map (aria-current + the keylined check badge). */
  selected?: boolean;
  onShowOnMap?: (id: string) => void;
  /** The Save toggle in the actions row (default). The shortlist page has its own Remove instead. */
  showSave?: boolean;
  /** Extra controls at the left of the actions row (the shortlist page's Move up / Move down). */
  actions?: ReactNode;
  /** Extra controls at the right of the actions row, after Show on map and Save (the shortlist page's Remove). */
  trailing?: ReactNode;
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
            {/* Selected on the map: the keylined yellow badge with its check (shape cue). It lives here, not in the actions row, which must fit Show on map and Save on a 390px phone. */}
            {selected && (
              <span data-testid="selected-badge" className="ak-sel-badge shrink-0 !min-h-6">
                <CheckIcon className="size-4" />
                Selected
              </span>
            )}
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
      {/*
        The actions row: always present so every row (and the skeleton's matching spacer) has the
        same height. Extra controls (the shortlist page's Move up / Move down) at the left; Show on map, then Save, at the right
        (DOM order = tab order: name, Google, health, Official record, Show on map, Save).
      */}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 md:min-h-9">
        <div className="flex items-center gap-2">
          {actions}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onShowOnMap && (
            <button
              type="button"
              aria-label={`Show on map: ${e.name}`}
              className="ak-btn ak-btn-sign f-sign px-3 text-sm md:min-h-9"
              onClick={() => onShowOnMap(e.id)}
            >
              <MapPinIcon className="size-4" />
              Show on map
            </button>
          )}
          {showSave && <SaveButton id={e.id} name={e.name} />}
          {trailing}
        </div>
      </div>
    </li>
  );
}
