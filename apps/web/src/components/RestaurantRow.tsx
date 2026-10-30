import type { RestaurantView } from "@askkevin/core";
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
export function RestaurantRow({ view, origin }: { view: RestaurantView; origin: { lat: number; lng: number } | null }) {
  const e = view.establishment;
  const cuisines = view.google?.cuisines ?? [];
  const marker = markerLabel(e, origin);
  const rating = ratingState(view.google);

  return (
    <li data-testid="restaurant-row" className="ak-row flex flex-col gap-2.5 px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-md font-semibold leading-snug">
          <a href={`/restaurants/${e.id}`} className="f-sign text-on-panel [overflow-wrap:anywhere]">
            {e.name}
          </a>
        </h3>
        <MileMarker label={marker} />
      </div>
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
          Task 19: the Save / shortlist control goes here. Nothing is rendered yet; the 44px box
          keeps its layout space (negative margins so it does not add height to the row).
        */}
        <div data-slot="save" className="-my-2.5 size-11 shrink-0" />
      </div>
      <StatBox
        rating={
          <Slot term={<GoogleLabel url={rating.url} restaurant={e.name} />}>
            <RatingValue google={view.google} />
          </Slot>
        }
        price={<PriceTier tier={view.google?.priceTier} />}
        health={<HealthBadge health={view.health} />}
      />
    </li>
  );
}
