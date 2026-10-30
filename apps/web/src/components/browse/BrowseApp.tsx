"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { APP_NAME } from "@askkevin/core";
import { activeFilterLabels, apiQueryString, applyMapArea, clearFilter, clearMapArea, joinList, mapAreaDrops, type BrowseState } from "@/lib/filter-url";
import { INITIAL_SELECTION, selectedIdIn, selectionReducer } from "@/lib/selection";
import { useBrowseState, useHydrated } from "@/hooks/use-browse-state";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useNearMe } from "@/hooks/use-near-me";
import { usePick } from "@/hooks/use-pick";
import { useRestaurants } from "@/hooks/use-restaurants";
import { pickSortFreeQuery } from "@/lib/pick-session";
import { ShortlistLink, StorageNotice } from "@/components/ShortlistLink";
import { CloseIcon, ListIcon, MapPinIcon, SlidersIcon } from "@/components/icons";
import { MapView } from "@/components/map/MapView";
import { AreaTabs, areaTabId } from "./AreaTabs";
import { FilterControls } from "./FilterControls";
import { FiltersSheet } from "./FiltersSheet";
import { ResultList } from "./ResultList";

const DEFAULT_RADIUS_MI = 5;
const RESULTS_ID = "results";

export function BrowseApp() {
  const [state, update] = useBrowseState();
  const hydrated = useHydrated();
  const near = useNearMe();
  const [sheetOpen, setSheetOpen] = useState(false);
  // Which pane shows below md (from md up both are always on screen).
  const [tab, setTab] = useState<"list" | "map">("list");
  const isWide = useMediaQuery("(min-width: 64rem)");
  const [mapAreaNote, setMapAreaNote] = useState("");
  const [selection, dispatch] = useReducer(selectionReducer, INITIAL_SELECTION);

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
  // Pick one for me: the same canonical filters (near-me merged exactly as for the list), minus sort.
  const pickBase = pickSortFreeQuery(state, near.coords);
  const pickSession = usePick(pickBase);
  const pickButton = useRef<HTMLButtonElement>(null);
  // A filter change that closes an open panel must not drop focus to <body> (the focused control was in the panel).
  const { consumeReset } = pickSession;
  const pickPhase = pickSession.state.phase;
  useEffect(() => {
    if (pickPhase === "idle" && consumeReset() && (!document.activeElement || document.activeElement === document.body)) {
      pickButton.current?.focus();
    }
  }, [pickPhase, consumeReset]);
  const closePick = useCallback(() => {
    pickSession.close();
    pickButton.current?.focus();
  }, [pickSession]);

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
  const selectedId = selectedIdIn(
    selection,
    items.map((v) => v.establishment.id),
  );
  const listVisible = isWide || tab === "list";
  const mapVisible = isWide || tab === "map";

  // Selecting from the map brings the row into view (nearest edge, no jump when it already is).
  useEffect(() => {
    if (!selectedId || !listVisible) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    document.getElementById(`row-${selectedId}`)?.scrollIntoView({ block: "nearest", behavior });
  }, [selectedId, listVisible]);

  // Escape clears the selection, unless it is closing something else first (popover, dialog, disclosure).
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(":popover-open, dialog[open], details[open]")) return;
      dispatch({ type: "clear" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  const showOnMap = useCallback(
    (id: string) => {
      dispatch({ type: "show", id });
      if (!isWide) setTab("map");
    },
    [isWide],
  );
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
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 md:px-6">
          <h1 className="rounded-sm border-2 border-panel-keyline px-3 py-0.5 text-xl font-bold leading-tight tracking-tight max-sm:px-2 max-sm:text-base">{APP_NAME}</h1>
          <div className="hidden sm:block">
            <AreaTabs
              idPrefix="header"
              controls={RESULTS_ID}
              areas={areas}
              onSelect={(a) =>
                updateState((s) => {
                  const next = { ...s, filters: { ...s.filters, ...(a ? { areas: [a] } : { areas: undefined }) } };
                  return a ? clearMapArea(next) : next; // an Area replaces the map area
                })
              }
            />
          </div>
          <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            className="ak-btn ak-btn-sign f-sign max-sm:gap-1.5 max-sm:px-2 max-sm:text-sm sm:hidden"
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
          <ShortlistLink />
          </div>
        </div>
        <p data-testid="span-in-view" className="hidden px-4 pb-3 text-sm sm:block md:px-6">
          Span in view: {span}
        </p>
      </header>

      <StorageNotice />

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

      <p role="status" aria-live="polite" data-testid="map-area-note" className="sr-only">
        {mapAreaNote}
      </p>

      {state.filters.bounds && (
        <div className="flex items-center gap-3 px-4 py-2 md:px-6">
          <button
            type="button"
            className="ak-btn ak-btn-page f-page text-sm"
            aria-label="Map area, remove"
            onClick={() => {
              setMapAreaNote("");
              updateState(clearMapArea);
            }}
          >
            Map area
            <CloseIcon className="size-4" />
          </button>
          <span className="text-sm text-ink-muted">Showing only restaurants inside the map area.</span>
        </div>
      )}

      <main className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(24rem,36rem)_1fr]">
        <div role="group" aria-label="View" className="flex gap-2 border-b-2 border-panel-keyline bg-panel p-2 text-on-panel md:hidden">
          <button type="button" aria-pressed={tab === "list"} className="ak-btn ak-btn-sign f-sign flex-1" onClick={() => setTab("list")}>
            <ListIcon className="size-5" />
            List
          </button>
          <button type="button" aria-pressed={tab === "map"} className="ak-btn ak-btn-sign f-sign flex-1" onClick={() => setTab("map")}>
            <MapPinIcon className="size-5" />
            Map
          </button>
        </div>
        <div
          id={RESULTS_ID}
          role="tabpanel"
          tabIndex={0}
          aria-label={selectedArea ? undefined : "Restaurants"}
          aria-labelledby={selectedArea ? areaTabId("header", selectedArea) : undefined}
          className={`f-inset min-h-0 p-4 max-md:pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:overflow-y-auto md:p-6 ${tab === "map" ? "hidden md:block" : ""}`}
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
            selectedId={selectedId}
            onShowOnMap={showOnMap}
            pick={{ state: pickSession.state, buttonRef: pickButton, onPick: pickSession.pick, onStartOver: pickSession.startOver, onClose: closePick }}
          />
        </div>
        <MapView
          items={items}
          ready={data.status === "ready"}
          queryKey={query}
          boundsActive={state.filters.bounds !== undefined}
          visible={mapVisible}
          selectedId={selectedId}
          panToken={selection.pan}
          onToggle={(id) => dispatch({ type: "toggle", id })}
          onSearchArea={(b) => {
            const dropped = mapAreaDrops(state);
            setMapAreaNote(dropped.length > 0 ? `Replaced ${joinList(dropped)} with the map area` : "");
            updateState((s) => applyMapArea(s, b));
          }}
          className={`h-[calc(100dvh-8.5rem)] min-h-80 md:h-auto md:border-l-2 md:border-border-strong ${tab === "list" ? "hidden md:block" : ""}`}
        />
      </main>
    </div>
  );
}
