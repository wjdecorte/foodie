"use client";

import { useEffect } from "react";
import type { DetailResponse } from "@askkevin/api";
import { ExternalLinkIcon } from "@/components/icons";
import { InspectionHistory } from "@/components/InspectionHistory";
import { LocationMap } from "@/components/map/LocationMap";
import { PriceTier } from "@/components/PriceTier";
import { SaveButton } from "@/components/SaveButton";
import { useRestaurant } from "@/hooks/use-restaurant";
import { cuisineLabel } from "@/lib/cuisines";
import { detailTitle, inspectionRows } from "@/lib/detail-format";
import { viewsToMarkers } from "@/lib/map";
import { ratingState } from "@/lib/row-format";
import { HealthBlock } from "./DetailHealth";
import { DetailSkeleton } from "./DetailSkeleton";
import { GoogleBlock } from "./GoogleBlock";

const NOT_FOUND_TITLE = "Restaurant not found";

// The title is set by hand: the restaurant is fetched in the browser, so there is no server-side generateMetadata
// that could know the name. The static metadata ("Restaurant – Ask Kevin") covers the loading state.
function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

function NotFound() {
  useDocumentTitle(detailTitle(NOT_FOUND_TITLE));
  return (
    <>
      {/* Client-side fetching cannot change the HTTP status (it stays 200), so keep this state out of search indexes. */}
      <meta name="robots" content="noindex" />
      <div data-testid="not-found" className="flex flex-col items-start gap-3 rounded-sm border-2 border-border-strong bg-surface-raised p-5">
        <h1 className="text-2xl font-bold leading-tight">Restaurant not found</h1>
        <p>This restaurant is not in the list. The link may be old or mistyped. Use Back to results to keep looking.</p>
      </div>
    </>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <>
      <h1 className="sr-only">Restaurant</h1>
      <div role="alert" data-testid="error-state" className="flex flex-col items-start gap-3 rounded-panel border-2 border-error p-4">
        <p className="font-semibold text-error">Could not load this restaurant.</p>
        <p className="text-sm">The page did not load. Check your connection, then try again.</p>
        <button type="button" className="ak-btn ak-btn-primary f-fill" onClick={onRetry}>
          Retry
        </button>
      </div>
    </>
  );
}

function Loaded({ data }: { data: DetailResponse }) {
  const { item, inspections, sourceUrl } = data;
  const e = item.establishment;
  useDocumentTitle(detailTitle(e.name));
  // Only an ok Google block may speak for cuisine and price.
  const google = item.google?.status === "ok" ? item.google : null;
  const cuisines = google?.cuisines ?? [];
  const mapsUrl = ratingState(item.google).url;
  const marker = viewsToMarkers([item])[0];
  const rows = inspectionRows(inspections, item.health.count);

  return (
    <div data-testid="detail-content" className="flex flex-col gap-5">
      <div data-testid="detail-head" data-block="head" className="ak-row flex min-h-[15.5rem] flex-col items-start gap-3 p-5 md:min-h-[12.6rem]">
        <div className="flex w-full items-start justify-between gap-4">
          <h1 className="min-w-0 text-2xl font-bold leading-tight [overflow-wrap:anywhere]">{e.name}</h1>
          {/* Task 20 renders its Share control in this slot (nothing there yet, no width). */}
          <div data-slot="share" className="shrink-0" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {cuisines.length > 0 && (
            <p className="flex flex-wrap gap-1.5">
              <span className="sr-only">Cuisine: </span>
              {cuisines.map((c) => (
                <span key={c} data-testid="cuisine-tag" className="rounded-sm border border-panel-keyline px-1.5 text-sm leading-6">
                  {cuisineLabel(c)}
                </span>
              ))}
            </p>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-sm border-2 border-panel-keyline bg-surface-raised px-2 text-ink">
            <span className="text-xs text-ink-muted">Price</span>
            <PriceTier tier={google?.priceTier} unavailable={google === null} />
          </span>
        </div>
        <address data-testid="address" className="text-sm not-italic">
          {e.address}, {e.city}
        </address>
        {/* The actions row is always there (a missing Google URL leaves its left side empty), so the panel keeps its height. */}
        <div className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 md:min-h-9">
          <div>
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="f-sign inline-flex min-h-6 items-center gap-1 font-semibold text-on-panel max-sm:min-h-11"
              >
                Open in Google Maps
                <ExternalLinkIcon className="size-3.5" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </div>
          <div data-slot="save" className="flex flex-wrap items-center justify-end gap-2">
            <SaveButton id={e.id} name={e.name} />
          </div>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <HealthBlock health={item.health} sourceUrl={sourceUrl} />
        <GoogleBlock google={item.google} restaurant={e.name} />
      </div>

      <section aria-labelledby="location-heading" className="flex flex-col gap-2.5">
        <h2 id="location-heading" className="text-md font-bold">
          Location
        </h2>
        {marker && <LocationMap marker={marker} />}
      </section>

      <InspectionHistory rows={rows} />
    </div>
  );
}

/** The restaurant page body: fetches `GET /api/restaurants/:id` and shows loading, error, not-found or the detail. */
export function RestaurantDetail({ id }: { id: string }) {
  const { state, retry } = useRestaurant(id);
  if (state.status === "loading") return <DetailSkeleton />;
  if (state.status === "not-found") return <NotFound />;
  if (state.status === "error") return <LoadError onRetry={retry} />;
  return <Loaded data={state.data} />;
}
