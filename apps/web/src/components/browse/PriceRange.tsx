"use client";

import { useId } from "react";
import type { PriceTier } from "@askkevin/core";
import { CheckIcon } from "@/components/icons";

const TIERS: PriceTier[] = [1, 2, 3, 4];

/**
 * Four segmented buttons ($ to $$$$) that form a range. Pressed buttons carry a check marker and
 * the yellow keylined fill. Toggle buttons (aria-pressed); the logic is `nextPriceRange`.
 */
export function PriceRange({
  min,
  max,
  onPick,
}: {
  min: PriceTier | undefined;
  max: PriceTier | undefined;
  onPick: (tier: PriceTier) => void;
}) {
  const labelId = useId();
  const lo = min ?? max;
  const hi = max ?? min;
  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className="text-xs font-semibold">
        Price range
      </span>
      <div role="group" aria-labelledby={labelId} className="flex">
        {TIERS.map((t, i) => {
          const pressed = lo !== undefined && hi !== undefined && t >= lo && t <= hi;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={pressed}
              className={`ak-btn ak-btn-sign f-sign relative px-3 tabular-nums focus-visible:z-10 ${
                i === 0 ? "rounded-r-none" : i === TIERS.length - 1 ? "-ml-0.5 rounded-l-none" : "-ml-0.5 rounded-none"
              }`}
              onClick={() => onPick(t)}
            >
              {pressed && <CheckIcon className="size-4 shrink-0" />}
              {"$".repeat(t)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
