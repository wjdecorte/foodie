"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CUISINES, cuisineLabel, filterCuisines } from "@/lib/cuisines";
import { CheckIcon, ChevronDownIcon, CloseIcon, SearchIcon } from "@/components/icons";

/**
 * Cuisine multi-select (OR semantics): a button that opens a searchable checklist in a native
 * `popover`. The popover lives in the top layer, so no overflow container can clip it, and the
 * browser provides Escape / outside-click dismissal and returns focus to the button.
 * Keyboard: Enter or Space opens; the search field takes focus; ArrowDown/ArrowUp move through
 * the checkboxes; Space toggles; Escape closes.
 */
export function CuisinePicker({ selected, onToggle, onClear }: { selected: string[]; onToggle: (slug: string) => void; onClear: () => void }) {
  const popId = useId();
  const popRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const matches = useMemo(() => filterCuisines(query), [query]);

  // Place the popover under (or above) the button before it is shown, and focus the search field.
  useEffect(() => {
    const pop = popRef.current;
    const btn = btnRef.current;
    if (!pop || !btn) return;
    const place = () => {
      const r = btn.getBoundingClientRect();
      const margin = 8;
      const width = Math.min(352, window.innerWidth - margin * 2);
      const left = Math.max(margin, Math.min(r.left, window.innerWidth - width - margin));
      const below = window.innerHeight - r.bottom - margin * 2;
      const above = r.top - margin * 2;
      const useAbove = below < 260 && above > below;
      const height = Math.max(160, Math.min(448, useAbove ? above : below));
      pop.style.left = `${left}px`;
      pop.style.width = `${width}px`;
      pop.style.maxHeight = `${height}px`;
      if (useAbove) {
        pop.style.top = "auto";
        pop.style.bottom = `${window.innerHeight - r.top + margin}px`;
      } else {
        pop.style.bottom = "auto";
        pop.style.top = `${r.bottom + margin}px`;
      }
    };
    const onBefore = (e: Event) => {
      if ((e as ToggleEvent).newState === "open") place();
    };
    const onToggle = (e: Event) => {
      const open = (e as ToggleEvent).newState === "open";
      setExpanded(open);
      if (open) searchRef.current?.focus();
      else setQuery("");
    };
    pop.addEventListener("beforetoggle", onBefore);
    pop.addEventListener("toggle", onToggle);
    return () => {
      pop.removeEventListener("beforetoggle", onBefore);
      pop.removeEventListener("toggle", onToggle);
    };
  }, []);

  function boxes(): HTMLInputElement[] {
    return Array.from(listRef.current?.querySelectorAll<HTMLInputElement>("input[type=checkbox]") ?? []);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = boxes();
    const i = list.indexOf(document.activeElement as HTMLInputElement);
    if (e.target === searchRef.current) {
      if (e.key === "ArrowDown" && list[0]) {
        e.preventDefault();
        list[0].focus();
      }
      return;
    }
    if (i === -1) return;
    e.preventDefault();
    if (e.key === "ArrowDown") list[Math.min(list.length - 1, i + 1)]?.focus();
    else if (i === 0) searchRef.current?.focus();
    else list[i - 1]?.focus();
  }

  const count = selected.length;
  const unknown = selected.filter((s) => !CUISINES.some((c) => c.slug === s));
  return (
    <div className="flex flex-col gap-1">
      <button
        ref={btnRef}
        type="button"
        className="ak-btn ak-btn-sign f-sign justify-between gap-3"
        popoverTarget={popId}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-label={count > 0 ? `Cuisine, ${count} selected` : "Cuisine"}
      >
        <span>Cuisine</span>
        {count > 0 && (
          <span
            aria-hidden="true"
            className="grid min-w-6 place-items-center rounded-pill border-2 border-panel-keyline bg-selection px-1.5 text-xs font-bold leading-5 text-on-selection tabular-nums"
          >
            {count}
          </span>
        )}
        <ChevronDownIcon className="size-5 shrink-0" />
      </button>
      <div ref={popRef} id={popId} popover="auto" role="dialog" aria-label="Cuisine" className="ak-popover" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2 border-b border-border p-3">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-5 -translate-y-1/2 text-ink-muted" />
            <input
              ref={searchRef}
              type="search"
              aria-label="Search cuisines"
              placeholder="Search cuisines"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 w-full rounded-sm border border-input-border bg-input-surface pl-9 pr-2 text-ink f-page"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 px-3 pt-2 text-sm text-ink-muted">
          <span aria-live="polite">
            {count === 0 ? "None selected: all cuisines" : `${count} selected (any of these)`}
          </span>
          <button type="button" className="ak-btn ak-btn-page f-page min-h-9 px-2 text-sm" onClick={onClear} disabled={count === 0}>
            Clear
          </button>
        </div>
        {unknown.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-2">
            {unknown.map((slug) => (
              <button
                key={slug}
                type="button"
                aria-label={`Remove ${cuisineLabel(slug)}`}
                className="ak-btn ak-btn-page f-page min-h-11 gap-1.5 px-2 text-sm"
                onClick={() => onToggle(slug)}
              >
                {cuisineLabel(slug)}
                <CloseIcon className="size-4" />
              </button>
            ))}
          </div>
        )}
        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-2 py-1" aria-label="Cuisines">
          {matches.length === 0 && <li className="px-2 py-3 text-sm text-ink-muted">No cuisine matches &ldquo;{query.trim()}&rdquo;.</li>}
          {matches.map((c) => {
            const checked = selected.includes(c.slug);
            return (
              <li key={c.slug}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 hover:bg-hover-overlay active:bg-active-overlay">
                  <span className="relative inline-grid size-6 shrink-0 place-items-center">
                    <input
                      type="checkbox"
                      className="ak-check ak-check-page f-page peer"
                      checked={checked}
                      onChange={() => onToggle(c.slug)}
                    />
                    <CheckIcon className="pointer-events-none absolute size-4 text-on-selection opacity-0 peer-checked:opacity-100" />
                  </span>
                  <span>{c.label}</span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-border p-3">
          <button
            type="button"
            className="ak-btn ak-btn-page f-page w-full"
            popoverTarget={popId}
            popoverTargetAction="hide"
          >
            Close list
          </button>
        </div>
      </div>
    </div>
  );
}
