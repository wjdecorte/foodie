"use client";

import { useEffect, useRef } from "react";
import { WarningTriangleIcon, CloseIcon } from "@/components/icons";
import { RestaurantRow } from "@/components/RestaurantRow";
import { RowSkeleton } from "@/components/RowSkeleton";
import type { FilterLabel } from "@/lib/filter-url";
import type { PickState } from "@/lib/pick-session";

export const PICK_HEADING = "Kevin says";

/**
 * The Pick reveal: inline at the top of the list column (not a modal), so the list stays reachable and
 * nothing traps focus. It opens on a user action and pushes the list down, a predictable move, not a
 * shift. Focus goes to the heading when the panel opens and for every new answer; a polite live region
 * says what happened; Close hands focus back to the Pick button (done by the parent).
 */
export function PickPanel({
  state,
  origin,
  activeFilters,
  onAgain,
  onStartOver,
  onClose,
  onClearFilter,
}: {
  state: Exclude<PickState, { phase: "idle" }>;
  origin: { lat: number; lng: number } | null;
  activeFilters: FilterLabel[];
  onAgain: () => void;
  onStartOver: () => void;
  onClose: () => void;
  onClearFilter: (label: FilterLabel) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Focus the heading when the panel opens and again for each answer (the button that was pressed is gone by then).
  const answerKey = state.phase === "result" ? state.view.establishment.id : state.phase;
  useEffect(() => {
    heading.current?.focus();
  }, [answerKey]);

  const announcement = (() => {
    switch (state.phase) {
      case "loading":
        return "Picking a restaurant";
      case "result":
        return `${PICK_HEADING}: ${state.view.establishment.name}`;
      case "nomatch":
        return "No restaurants match these filters";
      case "exhausted":
        return "That's every match";
      case "unsure":
        return "Couldn't find one";
      case "error":
        return "Could not pick a restaurant";
    }
  })();

  const block = "flex flex-col items-start gap-3 rounded-panel border-2 border-border-strong p-4";

  return (
    <section aria-labelledby="pick-heading" data-testid="pick-panel" className="ak-reveal flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 rounded-sm bg-guide px-4 py-1 text-on-guide">
        <h2 id="pick-heading" ref={heading} tabIndex={-1} className="text-md font-bold outline-none focus-visible:underline focus-visible:decoration-2 focus-visible:underline-offset-4">
          {PICK_HEADING}
        </h2>
        <button type="button" className="ak-btn ak-btn-sign f-sign px-3 text-sm" onClick={onClose}>
          <CloseIcon className="size-4" />
          Close
        </button>
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {state.phase === "loading" && (
        <ul aria-hidden="true">
          <RowSkeleton />
        </ul>
      )}

      {state.phase === "result" && (
        <>
          <ul>
            <RestaurantRow view={state.view} origin={origin} />
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="ak-btn ak-btn-primary f-fill" onClick={onAgain}>
              <span>Not this one</span>
            </button>
            <a
              href={`/restaurants/${state.view.establishment.id}`}
              data-testid="pick-details"
              className="ak-btn ak-btn-page f-page no-underline"
              aria-label={`View details: ${state.view.establishment.name}`}
            >
              View details
            </a>
          </div>
        </>
      )}

      {state.phase === "nomatch" && (
        <div data-testid="pick-nomatch" className={block}>
          <p className="font-semibold">No restaurants match these filters</p>
          {activeFilters.length > 0 ? (
            <>
              <p className="text-sm">Filters in use: {activeFilters.join(", ")}. Relax one of them and Kevin can pick.</p>
              <div className="flex flex-wrap gap-2">
                {activeFilters.map((l) => (
                  <button key={l} type="button" className="ak-btn ak-btn-page f-page min-h-11 text-sm" onClick={() => onClearFilter(l)}>
                    Clear {l}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm">There are no restaurants in the list yet.</p>
          )}
        </div>
      )}

      {state.phase === "exhausted" && (
        <div data-testid="pick-exhausted" className={block}>
          <p className="font-semibold">That&apos;s every match — start over</p>
          <p className="text-sm">Kevin has shown all {state.shown.length} restaurants that fit these filters.</p>
          <button type="button" className="ak-btn ak-btn-primary f-fill" onClick={onStartOver}>
            Start over
          </button>
        </div>
      )}

      {state.phase === "unsure" && (
        <div data-testid="pick-unsure" className={block}>
          <p className="font-semibold">Couldn&apos;t find one — try again</p>
          <p className="text-sm">Kevin ran out of time searching. Another try often turns one up.</p>
          <button type="button" className="ak-btn ak-btn-primary f-fill" onClick={onAgain}>
            Try again
          </button>
        </div>
      )}

      {state.phase === "error" && (
        <div role="alert" data-testid="pick-error" className="flex flex-col items-start gap-3 rounded-panel border-2 border-error p-4">
          <p className="flex items-center gap-2 font-semibold text-error">
            <WarningTriangleIcon className="size-5" />
            Could not pick a restaurant.
          </p>
          <p className="text-sm">Check your connection, then try again.</p>
          <button type="button" className="ak-btn ak-btn-primary f-fill" onClick={onAgain}>
            Retry
          </button>
        </div>
      )}
    </section>
  );
}
