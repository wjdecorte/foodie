"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { Area } from "@askkevin/core";
import { CheckIcon } from "@/components/icons";

const TABS: ReadonlyArray<{ key: Area | "all"; label: string }> = [
  { key: "all", label: "All" },
  { key: "cherokee", label: "Cherokee" },
  { key: "forsyth", label: "Forsyth" },
  { key: "cobb", label: "Cobb" },
  { key: "north-fulton", label: "North Fulton" },
  { key: "dunwoody", label: "Dunwoody" },
];

/** DOM id of a tab; the results panel is labelled by the selected tab of the header instance. */
export const areaTabId = (prefix: string, key: string) => `${prefix}-tab-${key}`;

/**
 * Area tabs. Selecting a tab filters the list, so the results region is the tab panel
 * (`controls`). Manual activation: arrow keys / Home / End move focus, Enter or Space selects.
 * The check marker and the yellow keylined fill mark the selected tab (never colour alone).
 */
export function AreaTabs({
  areas,
  onSelect,
  idPrefix,
  controls,
}: {
  areas: Area[] | undefined;
  onSelect: (area: Area | null) => void;
  idPrefix: string;
  controls: string;
}) {
  const selected = !areas || areas.length === 0 ? "all" : areas.length === 1 ? areas[0]! : null;
  const selectedIndex = Math.max(0, TABS.findIndex((t) => t.key === selected));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // The one tab stop follows the selection until the keyboard moves it.
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const stop = focusIndex ?? selectedIndex;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const n = TABS.length;
    const next =
      e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (next === null) return;
    e.preventDefault();
    setFocusIndex(next);
    refs.current[next]?.focus();
  }

  return (
    <div role="tablist" aria-label="Area" className="flex flex-wrap gap-2">
      {TABS.map((t, i) => {
        const isSelected = t.key === selected;
        return (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={areaTabId(idPrefix, t.key)}
            aria-selected={isSelected}
            aria-controls={controls}
            tabIndex={i === stop ? 0 : -1}
            className="ak-btn ak-btn-sign f-sign px-3"
            onKeyDown={(e) => onKeyDown(e, i)}
            onFocus={() => setFocusIndex(i)}
            onBlur={() => setFocusIndex(null)}
            onClick={() => onSelect(t.key === "all" ? null : t.key)}
          >
            {isSelected && <CheckIcon className="size-4 shrink-0" />}
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
