"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, WarningTriangleIcon } from "@/components/icons";
import { RestaurantRow } from "@/components/RestaurantRow";
import { RowSkeleton } from "@/components/RowSkeleton";
import { useHydrated } from "@/hooks/use-browse-state";
import { useSavedRestaurants } from "@/hooks/use-saved-restaurants";
import { useShortlistIds } from "@/hooks/use-shortlist";
import { shortlistStore } from "@/lib/shortlist-store";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Focus = { kind: "move"; id: string; dir: "up" | "down" } | { kind: "remove"; index: number } | { kind: "heading" } | { kind: "clear" };

/**
 * The shortlist page body: the saved restaurants as the same RestaurantRow panels, in saved order,
 * with Move up / Move down (no drag-only interaction), Remove, and an inline-confirmed Clear. Rows come
 * from GET /api/restaurants/by-ids; ids that are no longer candidates are dropped from the display and
 * counted, with one action to remove them.
 */
export function ShortlistView() {
  const hydrated = useHydrated();
  const ids = useShortlistIds();
  const { state, retry } = useSavedRestaurants(ids, hydrated);
  const views = state.status === "ready" ? state.views : [];
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const emptyHeading = useRef<HTMLHeadingElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<Focus | null>(null);

  // After the list re-renders (rows move in the DOM, which drops focus), put focus back where the person was.
  useEffect(() => {
    const f = focusNext.current;
    if (!f) return;
    focusNext.current = null;
    if (f.kind === "move") {
      const first = document.getElementById(`move-${f.dir}-${f.id}`) as HTMLButtonElement | null;
      const other = document.getElementById(`move-${f.dir === "up" ? "down" : "up"}-${f.id}`) as HTMLButtonElement | null;
      (first && !first.disabled ? first : other)?.focus(); // the end of the list disables the pressed direction
    } else if (f.kind === "remove") {
      const buttons = document.querySelectorAll<HTMLButtonElement>("[data-remove]");
      (buttons[Math.min(f.index, buttons.length - 1)] ?? emptyHeading.current)?.focus();
    } else if (f.kind === "clear") {
      clearButton.current?.focus();
    } else {
      emptyHeading.current?.focus();
    }
  });

  // Order and position are over the VISIBLE list; saved ids that are no longer candidates stay hidden
  // (and stay in place). The header count is the total saved, hidden ids included.
  const visibleIds = views.map((v) => v.establishment.id);
  const move = (id: string, name: string, dir: "up" | "down") => {
    shortlistStore.move(id, dir, visibleIds);
    const next = shortlistStore.ids().filter((i) => visibleIds.includes(i));
    setMessage(`Moved ${name} ${dir}. Now ${next.indexOf(id) + 1} of ${next.length}.`);
    focusNext.current = { kind: "move", id, dir };
  };

  const removeOne = useCallback((id: string, name: string, index: number) => {
    shortlistStore.remove(id);
    setMessage(`Removed ${name}. Shortlist has ${shortlistStore.ids().length}.`);
    focusNext.current = shortlistStore.ids().length > 0 ? { kind: "remove", index } : { kind: "heading" };
  }, []);

  const loading = !hydrated || (ids.length > 0 && state.status === "loading");
  const unavailable = state.status === "ready" ? state.unavailable : [];
  const showEmpty = hydrated && (ids.length === 0 || (state.status === "ready" && views.length === 0));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold leading-tight">Shortlist</h1>
        {/* Task 20: "Share" and "Sign in to sync" go here. Nothing is rendered yet. */}
        <div data-slot="share-sync" />
        {ids.length > 0 && !confirming && (
          <button ref={clearButton} type="button" className="ak-btn ak-btn-page f-page" onClick={() => setConfirming(true)}>
            Clear shortlist
          </button>
        )}
      </div>

      {confirming && (
        <div role="group" aria-label="Confirm clearing the shortlist" data-testid="clear-confirm" className="flex flex-col items-start gap-3 rounded-panel border-2 border-border-strong p-4">
          <p className="font-semibold">Remove all {plural(ids.length, "saved place", "saved places")} from the shortlist?</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ak-btn ak-btn-primary f-fill"
              onClick={() => {
                shortlistStore.clear();
                setConfirming(false);
                setMessage("Shortlist cleared.");
                focusNext.current = { kind: "heading" };
              }}
            >
              Yes, clear shortlist
            </button>
            <button type="button" autoFocus className="ak-btn ak-btn-page f-page" onClick={() => {
                setConfirming(false);
                focusNext.current = { kind: "clear" };
              }}
            >
              Keep shortlist
            </button>
          </div>
        </div>
      )}

      <p role="status" aria-live="polite" data-testid="shortlist-status" className="sr-only">
        {message}
      </p>

      {unavailable.length > 0 && (
        <div role="status" data-testid="unavailable-notice" className="flex flex-wrap items-center gap-3 rounded-sm border-2 border-border-strong bg-warn px-3 py-2 text-on-warn">
          <WarningTriangleIcon className="size-5 shrink-0" />
          <p className="text-sm font-semibold">
            {plural(unavailable.length, "saved place is", "saved places are")} no longer available
          </p>
          <button
            type="button"
            className="ak-btn ak-btn-page f-page min-h-11 text-sm"
            onClick={() => {
              unavailable.forEach((id) => shortlistStore.remove(id));
              setMessage(`Removed ${plural(unavailable.length, "unavailable place", "unavailable places")}.`);
            }}
          >
            Remove unavailable
          </button>
        </div>
      )}

      {loading && (
        <div role="status" aria-label="Loading shortlist" aria-busy="true">
          <ul aria-hidden="true" className="flex flex-col gap-3">
            {Array.from({ length: Math.min(Math.max(ids.length, 3), 6) }, (_, i) => (
              <RowSkeleton key={i} />
            ))}
          </ul>
        </div>
      )}

      {!loading && state.status === "error" && (
        <div role="alert" data-testid="error-state" className="flex flex-col items-start gap-3 rounded-panel border-2 border-error p-4">
          <p className="font-semibold text-error">Could not load your shortlist.</p>
          <p className="text-sm">The saved restaurants did not load. Check your connection, then try again.</p>
          <button type="button" className="ak-btn ak-btn-primary f-fill" onClick={retry}>
            Retry
          </button>
        </div>
      )}

      {showEmpty && (
        <div data-testid="shortlist-empty" className="flex flex-col items-start gap-3 rounded-panel border-2 border-border-strong p-4">
          <h2 ref={emptyHeading} tabIndex={-1} className="text-md font-bold outline-none focus-visible:underline focus-visible:decoration-2 focus-visible:underline-offset-4">
            Your shortlist is empty
          </h2>
          <p className="text-sm">Save restaurants with the Save button on a result, then compare them here.</p>
          <Link href="/" className="ak-btn ak-btn-primary f-fill no-underline">
            Back to browse
          </Link>
        </div>
      )}

      {!loading && views.length > 0 && (
        <>
          <h2 className="text-md font-bold" data-testid="shortlist-count">
            {plural(views.length, "saved restaurant", "saved restaurants")}
          </h2>
          <ul aria-label="Saved restaurants" className="flex flex-col gap-3">
            {views.map((v, i) => {
              const id = v.establishment.id;
              const name = v.establishment.name;
              return (
                <RestaurantRow
                  key={id}
                  view={v}
                  origin={null}
                  showSave={false}
                  actions={
                    <>
                      <button
                        id={`move-up-${id}`}
                        type="button"
                        aria-label={`Move up: ${name}`}
                        title="Move up"
                        disabled={i === 0}
                        className="ak-btn ak-btn-sign f-sign px-0 md:min-h-9 md:min-w-9"
                        onClick={() => move(id, name, "up")}
                      >
                        <ArrowUpIcon className="size-5" />
                      </button>
                      <button
                        id={`move-down-${id}`}
                        type="button"
                        aria-label={`Move down: ${name}`}
                        title="Move down"
                        disabled={i === views.length - 1}
                        className="ak-btn ak-btn-sign f-sign px-0 md:min-h-9 md:min-w-9"
                        onClick={() => move(id, name, "down")}
                      >
                        <ArrowDownIcon className="size-5" />
                      </button>
                    </>
                  }
                  trailing={
                    <button
                      type="button"
                      data-remove
                      aria-label={`Remove ${name} from shortlist`}
                      className="ak-btn ak-btn-sign f-sign px-3 text-sm md:min-h-9"
                      onClick={() => removeOne(id, name, i)}
                    >
                      <CloseIcon className="size-4" />
                      Remove
                    </button>
                  }
                />
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
