"use client";

import { useId } from "react";
import { CheckIcon, LocateIcon } from "@/components/icons";
import type { NearMeProblem } from "@/hooks/use-near-me";
import { SelectField } from "./SelectField";

export const RADII = [1, 3, 5, 10, 25] as const;

const PROBLEM_TEXT: Record<NearMeProblem, string> = {
  denied:
    "Location access was blocked, so Near me stays off. Allow location for this site in your browser settings, then select Near me again.",
  unavailable: "Your location could not be found, so Near me stays off. Try again in a moment.",
  unsupported: "This browser cannot share a location, so Near me is not available.",
};

/**
 * Near me: a toggle button plus a radius select. The URL holds only `nearme=<radius>`; the
 * position is requested only when the button is pressed (see use-near-me.ts).
 * States: off, locating (busy), on, needs permission (shared link), problem (denied/unavailable).
 */
export function NearMe({
  on,
  radiusMi,
  needsLocation,
  locating,
  problem,
  onToggle,
  onRadius,
}: {
  /** Near me is active: on in the URL AND the position is known. */
  on: boolean;
  /** The radius shown (the URL's, or the default while off). */
  radiusMi: number;
  /** `nearme` is in the URL (e.g. a shared link) but this tab has no position yet. */
  needsLocation: boolean;
  locating: boolean;
  problem: NearMeProblem | null;
  onToggle: () => void;
  onRadius: (radiusMi: number) => void;
}) {
  const msgId = useId();
  const message = locating
    ? "Finding your location…"
    : problem
      ? PROBLEM_TEXT[problem]
      : needsLocation
        ? "Share your location to use Near me. Select Near me to allow it; your position stays in this tab and is never put in the link."
        : null;
  const options = (RADII.includes(radiusMi as (typeof RADII)[number]) ? RADII.map(Number) : [...RADII, radiusMi].sort((a, b) => a - b)).map((r) => ({
    value: String(r),
    label: `${r} mi`,
  }));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-end gap-2">
        <button
          type="button"
          className="ak-btn ak-btn-sign f-sign"
          aria-pressed={on}
          aria-busy={locating}
          aria-describedby={message ? msgId : undefined}
          disabled={locating}
          onClick={onToggle}
        >
          {on ? <CheckIcon className="size-4 shrink-0" /> : <LocateIcon className="size-5 shrink-0" />}
          Near me
        </button>
        <SelectField
          label="Radius"
          className="w-28"
          value={String(radiusMi)}
          options={options}
          disabled={!on && !needsLocation && !locating}
          onChange={(v) => onRadius(Number(v))}
        />
      </div>
      {message && (
        <p id={msgId} role="status" data-testid="nearme-message" className="max-w-sm text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
