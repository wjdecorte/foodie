"use client";

import type { RestaurantView } from "@askkevin/core";
import { activeFilterLabels, type BrowseState, type FilterLabel } from "@/lib/filter-url";
import { cuisineLabel } from "@/lib/cuisines";
import { WarningTriangleIcon } from "@/components/icons";
import type { RestaurantsState } from "@/hooks/use-restaurants";

/** Minimal result row (Task 16 replaces it with the real RestaurantRow, HealthBadge and RatingBlock). */
function ResultRow({ view }: { view: RestaurantView }) {
  const e = view.establishment;
  const cuisines = view.google?.status === "ok" ? view.google.cuisines : [];
  return (
    <li className="ak-row px-5 py-4">
      <h3 className="text-md font-semibold leading-snug">{e.name}</h3>
      <p className="mt-0.5 text-sm">{e.city}</p>
      {cuisines.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-1.5">
          {cuisines.map((c) => (
            <span key={c} className="rounded-sm border border-panel-keyline px-1.5 text-xs">
              {cuisineLabel(c)}
            </span>
          ))}
        </p>
      )}
    </li>
  );
}

function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <ul aria-hidden="true" className="flex flex-col gap-3">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} data-testid="skeleton-row" className="ak-row px-5 py-4 opacity-90">
          <div className="ak-skel h-5 w-3/5" />
          <div className="ak-skel mt-2 h-4 w-1/4" />
          <div className="mt-3 flex gap-2">
            <div className="ak-skel h-5 w-14" />
            <div className="ak-skel h-5 w-12" />
          </div>
        </li>
      ))}
    </ul>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function resultCountText(state: RestaurantsState): string {
  if (state.status === "loading") return state.searching ? "Still searching" : "Loading restaurants";
  if (state.status === "error") return "Restaurants could not be loaded";
  const n = state.items.length;
  if (n === 0) return state.stalled ? "No matches yet, still more to search" : "No restaurants";
  return `${plural(n, "restaurant", "restaurants")} shown${state.nextCursor ? ", more available" : ""}`;
}

/**
 * The results region: count (aria-live), notices, skeleton / error / empty states, the list, and
 * Load more or Keep searching. `PickSlot` is reserved for Task 19's "Pick one for me" button
 * (top right of the list column per the Direction contract).
 */
export function ResultList({
  data,
  browse,
  nearPending,
  onRetry,
  onLoadMore,
  onClearFilter,
  onClearAll,
}: {
  data: RestaurantsState;
  browse: BrowseState;
  /** nearme is in the URL but this tab has no position, so the list is not filtered by distance. */
  nearPending: boolean;
  onRetry: () => void;
  onLoadMore: () => void;
  onClearFilter: (label: FilterLabel) => void;
  onClearAll: () => void;
}) {
  const active = activeFilterLabels(browse);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Restaurants</h2>
        {/* Task 19: "Pick one for me" goes here (primary action, top right of the list column). */}
        <div data-slot="pick" />
      </div>
      <p role="status" aria-live="polite" data-testid="result-count" className="text-sm text-ink-muted">
        {resultCountText(data)}
        {nearPending && data.status === "ready" && ". Showing all results; share your location to filter by distance."}
      </p>

      {data.status === "ready" && data.ratingsSkipped && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-sm border-2 border-border-strong bg-warn px-3 py-2 text-sm font-semibold text-on-warn"
        >
          <WarningTriangleIcon className="mt-0.5 size-5 shrink-0" />
          <span>
            Google ratings unavailable for some results. Rating and review filters were not applied to those restaurants.
          </span>
        </p>
      )}

      {data.status === "loading" && (
<SkeletonRows />
      )}

      {data.status === "error" && (
        <div role="alert" data-testid="error-state" className="flex flex-col items-start gap-3 rounded-panel border-2 border-error p-4">
          <p className="font-semibold text-error">Could not load restaurants.</p>
          <p className="text-sm">The list did not load. Check your connection, then try again.</p>
          <button type="button" className="ak-btn ak-btn-primary f-fill" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {data.status === "ready" && data.items.length === 0 && !data.stalled && (
        <div data-testid="empty-state" className="flex flex-col items-start gap-3 rounded-panel border-2 border-border-strong p-4">
          <p className="font-semibold">No restaurants match.</p>
          {active.length > 0 ? (
            <>
              <p className="text-sm">
                Filters in use: {active.join(", ")}. Relax one of them to see more.
              </p>
              <div className="flex flex-wrap gap-2">
                {active.map((l) => (
                  <button key={l} type="button" className="ak-btn ak-btn-page f-page min-h-11 text-sm" onClick={() => onClearFilter(l)}>
                    Clear {l}
                  </button>
                ))}
                {active.length > 1 && (
                  <button type="button" className="ak-btn ak-btn-page f-page min-h-11 text-sm" onClick={onClearAll}>
                    Clear all
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm">There are no restaurants in the list yet.</p>
          )}
        </div>
      )}

      {data.status === "ready" && data.items.length === 0 && data.stalled && (
        <div className="flex flex-col items-start gap-3 rounded-panel border-2 border-border-strong p-4">
          <p className="font-semibold">Nothing found yet in the part of the list searched so far.</p>
          <p className="text-sm">Matching restaurants may still be further down. Keep searching to look at more of the list.</p>
          <button type="button" className="ak-btn ak-btn-primary f-fill" aria-busy={data.loadingMore} disabled={data.loadingMore} onClick={onLoadMore}>
            {data.loadingMore ? "Searching…" : "Keep searching"}
          </button>
        </div>
      )}

      {data.status === "ready" && data.items.length > 0 && (
        <>
          <ul aria-label="Restaurants" className="flex flex-col gap-3">
            {data.items.map((v) => (
              <ResultRow key={v.establishment.id} view={v} />
            ))}
          </ul>
          {data.moreFailed && (
            <p role="alert" className="text-sm font-semibold text-error">
              Could not load more restaurants. Try again.
            </p>
          )}
          {data.nextCursor && (
            <button
              type="button"
              className="ak-btn ak-btn-primary f-fill self-start"
              aria-busy={data.loadingMore}
              disabled={data.loadingMore}
              onClick={onLoadMore}
            >
              {data.loadingMore ? "Loading…" : data.stalled ? "Keep searching" : "Load more"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export { SkeletonRows };
