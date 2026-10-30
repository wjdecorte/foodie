"use client";

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import type { HealthSummary } from "@askkevin/core";
import { DPH_PORTAL_URL, gradeLabel, healthDisclosureText, healthState } from "@/lib/row-format";
import { ChevronDownIcon, ExternalLinkIcon } from "./icons";
import { GradeShape } from "./GradeShape";

export function OfficialRecordLink({ href = DPH_PORTAL_URL }: { href?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="f-page inline-flex items-center gap-1 min-h-6 font-semibold max-sm:min-h-11">
      Official record
      <ExternalLinkIcon className="size-3.5" />
      <span className="sr-only"> (Georgia DPH inspection portal, opens in a new tab)</span>
    </a>
  );
}

/**
 * The health slot: letter + number + shape, an accessible name, and a real `<details>` that says
 * where the number comes from. A restaurant with no inspection shows exactly "No inspection on
 * record" (never 0). The disclosure panel is positioned against the stat box (`relative`), spans
 * it, and closes on Escape or when focus leaves.
 */
export function HealthBadge({ health }: { health: HealthSummary }) {
  const state = healthState(health);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const disclosure = healthDisclosureText(health);
  const [open, setOpen] = useState(false);

  // An outside click closes the panel (Safari does not focus <summary> on click, so blur alone is
  // not enough). The listener exists only while open.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const d = detailsRef.current;
      if (d && !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  const label = gradeLabel(health);

  const noGrade = state.kind !== "graded";
  const shape = <GradeShape grade={state.kind === "graded" ? state.grade : null} />;

  if (!disclosure) {
    // No inspection: nothing to disclose, so no control, just the plain statement.
    return (
      <div data-testid="health" data-state="none" className="flex items-start gap-2">
        {shape}
        <span className="pt-0.5 text-xs font-semibold leading-snug">{label}</span>
      </div>
    );
  }

  const close = (restoreFocus: boolean) => {
    const d = detailsRef.current;
    if (!d?.open) return;
    d.open = false;
    if (restoreFocus) d.querySelector("summary")?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDetailsElement>) => {
    if (e.key === "Escape" && detailsRef.current?.open) {
      e.stopPropagation();
      close(true);
    }
  };
  const onBlur = (e: FocusEvent<HTMLDetailsElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close(false);
  };

  return (
    <details
      ref={detailsRef}
      data-testid="health"
      data-state={state.kind}
      className="group"
      onToggle={(e) => setOpen(e.currentTarget.open)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <summary className="f-page flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-sm [&::-webkit-details-marker]:hidden">
        {shape}
        {state.kind === "graded" ? (
          <span aria-hidden="true" data-testid="health-number" className="text-lg font-bold leading-6 tabular-nums">
            {state.average}
          </span>
        ) : (
          <span aria-hidden="true" className="text-xs font-semibold leading-snug">
            {noGrade ? label : null}
          </span>
        )}
        <ChevronDownIcon className="ak-ease size-4 shrink-0 text-ink-muted group-open:rotate-180" />
        <span className="sr-only">{label}. Show how this is calculated.</span>
      </summary>
      <div
        data-testid="health-disclosure"
        className="absolute inset-x-0 top-full z-10 mt-1 flex flex-col items-start gap-2 rounded-sm border-2 border-border-strong bg-surface-raised p-3 text-sm text-ink shadow-md"
      >
        <p>{disclosure}</p>
        <OfficialRecordLink />
      </div>
    </details>
  );
}
