"use client";

import { useEffect } from "react";
import type { DetailResponse } from "@askkevin/api";
import { ExternalLinkIcon } from "@/components/icons";
import { InspectionHistory } from "@/components/InspectionHistory";
import { LocationMap } from "@/components/map/LocationMap";
import { PriceTier } from "@/components/PriceTier";
import { useRestaurant } from "@/hooks/use-restaurant";
import { cuisineLabel } from "@/lib/cuisines";
import { detailTitle, inspectionRows } from "@/lib/detail-format";
import { viewsToMarkers } from "@/lib/map";
import { ratingState } from "@/lib/row-format";
import { HealthBlock } from "./DetailHealth";
import { DetailSkeleton } from "./DetailSkeleton";
import { GoogleBlock } from "./GoogleBlock";

const NOT_FOUND_TITLE = "Restaurant not found";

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
  const rows = inspectionRows(inspections, new Date());

  return (
    <div data-testid="detail-content" className="flex flex-col gap-5">
      <div data-testid="detail-head" data-block="head" className="ak-row flex flex-col items-start gap-3 p-5">
        <div className="flex w-full items-start justify-between gap-4">
          {/* Two lines reserved below md, one from md up (like the result rows), so the blocks below do not move for a name that wraps. */}
          <h1 className="min-h-[2lh] min-w-0 text-2xl font-bold leading-tight [overflow-wrap:anywhere] md:min-h-[1lh]">{e.name}</h1>
          {/* Tasks 19 and 20: the Save and Share controls go here (44px boxes). Nothing is rendered yet and the slots have no width. */}
          <div className="flex shrink-0 items-start">
            <div data-slot="save" />
            <div data-slot="share" />
          </div>
        </div>
        <div className="flex min-h-8 flex-wrap items-center gap-2">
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

      <div className="grid gap-5 md:grid-cols-2">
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
