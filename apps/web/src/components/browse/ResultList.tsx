"use client";

import type { Ref } from "react";
import { activeFilterLabels, type BrowseState, type FilterLabel } from "@/lib/filter-url";
import { WarningTriangleIcon } from "@/components/icons";
import { RestaurantRow } from "@/components/RestaurantRow";
import { RowSkeleton } from "@/components/RowSkeleton";
import { PickButton } from "@/components/pick/PickButton";
import { PickPanel } from "@/components/pick/PickPanel";
import type { PickState } from "@/lib/pick-session";
import type { RestaurantsState } from "@/hooks/use-restaurants";

function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <ul aria-hidden="true" className="flex flex-col gap-3">
      {Array.from({ length: count }, (_, i) => (
        <RowSkeleton key={i} />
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
  origin,
  onRetry,
  onLoadMore,
  onClearFilter,
  onClearAll,
  selectedId,
  onShowOnMap,
  pick,
}: {
  data: RestaurantsState;
  browse: BrowseState;
  /** nearme is in the URL but this tab has no position, so the list is not filtered by distance. */
  nearPending: boolean;
  /** The user's rounded position, held in memory, when Near me is active (else null). Used only to compute badge distances. */
  origin: { lat: number; lng: number } | null;
  onRetry: () => void;
  onLoadMore: () => void;
  onClearFilter: (label: FilterLabel) => void;
  onClearAll: () => void;
  selectedId: string | null;
  onShowOnMap: (id: string) => void;
  pick: {
    state: PickState;
    buttonRef: Ref<HTMLButtonElement>;
    onPick: () => void;
    onStartOver: () => void;
    onClose: () => void;
  };
}) {
  const active = activeFilterLabels(browse);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Restaurants</h2>
        <PickButton onClick={pick.onPick} busy={pick.state.phase === "loading"} buttonRef={pick.buttonRef} />
      </div>
      {pick.state.phase !== "idle" && (
        <PickPanel
          state={pick.state}
          origin={origin}
          activeFilters={active}
          onAgain={pick.onPick}
          onStartOver={pick.onStartOver}
          onClose={pick.onClose}
          onClearFilter={onClearFilter}
        />
      )}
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

      {data.status === "loading" && <SkeletonRows />}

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
              <RestaurantRow key={v.establishment.id} view={v} origin={origin} selected={v.establishment.id === selectedId} onShowOnMap={onShowOnMap} />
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
