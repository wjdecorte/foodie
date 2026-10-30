"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { APP_NAME } from "@askkevin/core";
import { activeFilterLabels, apiQueryString, clearFilter, type BrowseState } from "@/lib/filter-url";
import { useBrowseState, useHydrated } from "@/hooks/use-browse-state";
import { useNearMe } from "@/hooks/use-near-me";
import { useRestaurants } from "@/hooks/use-restaurants";
import { SlidersIcon } from "@/components/icons";
import { AreaTabs, areaTabId } from "./AreaTabs";
import { FilterControls } from "./FilterControls";
import { FiltersSheet } from "./FiltersSheet";
import { MapPlaceholder } from "./MapPlaceholder";
import { ResultList } from "./ResultList";

const DEFAULT_RADIUS_MI = 5;
const RESULTS_ID = "results";

export function BrowseApp() {
  const [state, update] = useBrowseState();
  const hydrated = useHydrated();
  const near = useNearMe();
  const [sheetOpen, setSheetOpen] = useState(false);

  // Turning Near me off by any route also forgets the stored position.
  const { clear: forgetPosition } = near;
  const updateState = useCallback(
    (fn: (s: BrowseState) => BrowseState, mode: "push" | "replace" = "push") =>
      update((s) => {
        const next = fn(s);
        if (s.nearMe && !next.nearMe) forgetPosition();
        return next;
      }, mode),
    [update, forgetPosition],
  );

  // Forget the stored position whenever the URL's near-me goes from set to unset (Back/Forward,
  // an edited URL). Not a plain `nearMe === null` effect: request() stores the position before
  // the URL gains `nearme`.
  const wasNear = useRef(state.nearMe !== null);
  useEffect(() => {
    const on = state.nearMe !== null;
    if (wasNear.current && !on) forgetPosition();
    wasNear.current = on;
  }, [state.nearMe, forgetPosition]);

  const query = apiQueryString(state, near.coords);
  const { state: data, loadMore, retry } = useRestaurants(query, hydrated);

  const nearActive = state.nearMe !== null && near.coords !== null;
  const { request: requestPosition } = near;
  const onNearToggle = useCallback(async () => {
    if (nearActive) {
      updateState((s) => ({ ...s, nearMe: null }));
      return;
    }
    const position = await requestPosition();
    if (position) updateState((s) => ({ ...s, nearMe: { radiusMi: s.nearMe?.radiusMi ?? DEFAULT_RADIUS_MI } }));
    else updateState((s) => ({ ...s, nearMe: null }), "replace"); // never leave a nearme the page cannot honour
  }, [nearActive, requestPosition, updateState]);

  const nearView = {
    coordsKnown: near.coords !== null,
    locating: near.locating,
    problem: near.problem,
    defaultRadius: DEFAULT_RADIUS_MI,
    onToggle: onNearToggle,
  };

  const activeCount = activeFilterLabels(state).length;
  const areas = state.filters.areas;
  const selectedArea = !areas || areas.length === 0 ? "all" : areas.length === 1 ? areas[0]! : null;

  const items = data.status === "ready" ? data.items : [];
  const first = items[0]?.establishment;
  const last = items[items.length - 1]?.establishment;
  const span =
    first && last
      ? `${first.name}, ${first.city} to ${last.name}, ${last.city}`
      : data.status === "loading"
        ? "searching"
        : "nothing in view";

  return (
    <div className="flex min-h-dvh flex-col md:h-dvh md:overflow-hidden">
      <a
        href={`#${RESULTS_ID}`}
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-surface-raised focus:px-3 focus:py-2 f-page"
      >
        Skip to results
      </a>

      <header className="sticky top-0 z-20 bg-guide text-on-guide md:static">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 md:px-6">
          <h1 className="rounded-sm border-2 border-panel-keyline px-3 py-0.5 text-xl font-bold leading-tight tracking-tight">{APP_NAME}</h1>
          <div className="hidden sm:block">
            <AreaTabs
              idPrefix="header"
              controls={RESULTS_ID}
              areas={areas}
              onSelect={(a) => updateState((s) => ({ ...s, filters: { ...s.filters, ...(a ? { areas: [a] } : { areas: undefined }) } }))}
            />
          </div>
          <button
            type="button"
            className="ak-btn ak-btn-sign f-sign ml-auto sm:hidden"
            aria-label={activeCount > 0 ? `Filters, ${activeCount} active` : "Filters"}
            aria-haspopup="dialog"
            onClick={() => setSheetOpen(true)}
          >
            <SlidersIcon className="size-5" />
            <span>Filters</span>
            {activeCount > 0 && (
              <span
                aria-hidden="true"
                className="grid min-w-6 place-items-center rounded-pill border-2 border-panel-keyline bg-selection px-1.5 text-xs font-bold leading-5 text-on-selection tabular-nums"
              >
                {activeCount}
              </span>
            )}
          </button>
        </div>
        <p data-testid="span-in-view" className="hidden px-4 pb-3 text-sm sm:block md:px-6">
          Span in view: {span}
        </p>
      </header>

      <section aria-label="Filters" className="hidden border-y-2 border-panel-keyline bg-panel px-4 py-3 text-on-panel sm:block md:px-6">
        <FilterControls state={state} update={updateState} nearMe={nearView} resultsId={RESULTS_ID} />
      </section>

      {sheetOpen && (
        <FiltersSheet
          onClose={() => setSheetOpen(false)}
          canClear={activeCount > 0}
          onClearAll={() => updateState((s) => ({ ...s, filters: {}, nearMe: null }))}
        >
          <FilterControls state={state} update={updateState} nearMe={nearView} withAreas withClear={false} resultsId={RESULTS_ID} />
        </FiltersSheet>
      )}

      <main className="grid min-h-0 flex-1 md:grid-cols-[minmax(24rem,36rem)_1fr]">
        <div
          id={RESULTS_ID}
          role="tabpanel"
          tabIndex={0}
          aria-label={selectedArea ? undefined : "Restaurants"}
          aria-labelledby={selectedArea ? areaTabId("header", selectedArea) : undefined}
          className="f-inset min-h-0 p-4 md:overflow-y-auto md:p-6"
        >
          <ResultList
            data={data}
            browse={state}
            nearPending={state.nearMe !== null && near.coords === null}
            origin={nearActive ? near.coords : null}
            onRetry={retry}
            onLoadMore={loadMore}
            onClearFilter={(label) => updateState((s) => clearFilter(s, label))}
            onClearAll={() => updateState((s) => ({ ...s, filters: {}, nearMe: null }))}
          />
        </div>
        <MapPlaceholder />
      </main>
    </div>
  );
}
