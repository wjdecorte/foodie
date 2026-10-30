"use client";

import type { Area, Grade, PriceTier } from "@askkevin/core";
import { activeFilterLabels, clearFilter, nextPriceRange, toggleCuisine, type BrowseState } from "@/lib/filter-url";
import type { NearMeProblem } from "@/hooks/use-near-me";
import { AreaTabs } from "./AreaTabs";
import { Checkbox } from "./Checkbox";
import { CuisinePicker } from "./CuisinePicker";
import { NearMe } from "./NearMe";
import { PriceRange } from "./PriceRange";
import { SelectField, type Option } from "./SelectField";

const GOOGLE: Option[] = [
  { value: "", label: "Any" },
  { value: "3.5", label: "3.5+" },
  { value: "4", label: "4.0+" },
  { value: "4.5", label: "4.5+" },
];
const REVIEWS: Option[] = [
  { value: "", label: "Any" },
  { value: "25", label: "25+" },
  { value: "100", label: "100+" },
  { value: "500", label: "500+" },
];
const HEALTH: Option[] = [
  { value: "", label: "Any" },
  { value: "A", label: "A (90+)" },
  { value: "B", label: "B (80+)" },
  { value: "C", label: "C (70+)" },
];

export interface NearMeView {
  coordsKnown: boolean;
  locating: boolean;
  problem: NearMeProblem | null;
  /** Radius to use when Near me is switched on from off. */
  defaultRadius: number;
  onToggle: () => void;
}

/**
 * Every filter control except the area tabs when `withAreas` is false. Rendered inline in the
 * blue filter strip (desktop/tablet) and inside the Filters sheet (phone).
 */
export function FilterControls({
  state,
  update,
  nearMe,
  withAreas,
  withClear = true,
  resultsId,
}: {
  state: BrowseState;
  update: (fn: (s: BrowseState) => BrowseState) => void;
  nearMe: NearMeView;
  withAreas?: boolean;
  /** Show the inline "Clear all" button (the phone sheet puts it in its footer instead). */
  withClear?: boolean;
  resultsId: string;
}) {
  const f = state.filters;
  const hasFilters = activeFilterLabels(state).length > 0;
  const hasPrice = f.priceMin !== undefined || f.priceMax !== undefined;
  const hasHealth = f.minGrade !== undefined || f.minHealth !== undefined;
  const setFilters = (patch: Partial<typeof f>) =>
    update((s) => {
      const filters = { ...s.filters, ...patch };
      for (const k of Object.keys(filters) as (keyof typeof filters)[]) if (filters[k] === undefined) delete filters[k];
      return { ...s, filters };
    });
  const numOrUndef = (v: string): number | undefined => (v === "" ? undefined : Number(v));

  const healthValue = f.minGrade ?? (f.minHealth !== undefined ? `score-${f.minHealth}` : "");
  const healthOptions = f.minHealth !== undefined && !f.minGrade ? [...HEALTH, { value: healthValue, label: `Score ${f.minHealth}+` }] : HEALTH;
  const nearOn = state.nearMe !== null && nearMe.coordsKnown;

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      {withAreas && (
        <div className="flex w-full flex-col gap-1">
          <span className="text-xs font-semibold">Area</span>
          <AreaTabs
            idPrefix="sheet"
            controls={resultsId}
            areas={f.areas}
            onSelect={(a: Area | null) => setFilters({ areas: a ? [a] : undefined })}
          />
        </div>
      )}
      <CuisinePicker
        selected={f.cuisines ?? []}
        onToggle={(slug) => setFilters({ cuisines: toggleCuisine(f.cuisines, slug) })}
        onClear={() => update((s) => clearFilter(s, "Cuisine"))}
      />
      <PriceRange
        min={f.priceMin}
        max={f.priceMax}
        onPick={(t: PriceTier) => {
          const r = nextPriceRange(f, t);
          setFilters({
            priceMin: r.priceMin,
            priceMax: r.priceMax,
            ...(r.priceMin === undefined ? { includeUnknownPrice: undefined } : {}),
          });
        }}
      />
      <SelectField
        label="Min. Google rating"
        className="w-36"
        value={f.minGoogle === undefined ? "" : String(f.minGoogle)}
        options={GOOGLE}
        onChange={(v) => setFilters({ minGoogle: numOrUndef(v) })}
      />
      <SelectField
        label="Min. reviews"
        className="w-32"
        value={f.minReviews === undefined ? "" : String(f.minReviews)}
        options={REVIEWS}
        onChange={(v) => setFilters({ minReviews: numOrUndef(v) })}
      />
      <SelectField
        label="Min. health grade"
        className="w-36"
        value={healthValue}
        options={healthOptions}
        onChange={(v) =>
          setFilters(
            v === ""
              ? { minGrade: undefined, minHealth: undefined, includeNoInspection: undefined }
              : v.startsWith("score-")
                ? {}
                : { minGrade: v as Grade, minHealth: undefined },
          )
        }
      />
      <div className="flex flex-wrap gap-x-4">
        <Checkbox
          label="Include restaurants with no inspection on record"
          checked={f.includeNoInspection === true}
          disabled={!hasHealth}
          onChange={(c) => setFilters({ includeNoInspection: c ? true : undefined })}
        />
        <Checkbox
          label="Include unknown price"
          checked={f.includeUnknownPrice === true}
          disabled={!hasPrice}
          onChange={(c) => setFilters({ includeUnknownPrice: c ? true : undefined })}
        />
      </div>
      <NearMe
        on={nearOn}
        radiusMi={state.nearMe?.radiusMi ?? nearMe.defaultRadius}
        needsLocation={state.nearMe !== null && !nearMe.coordsKnown}
        locating={nearMe.locating}
        problem={nearMe.problem}
        onToggle={nearMe.onToggle}
        onRadius={(r) => update((s) => ({ ...s, nearMe: { radiusMi: r } }))}
      />
      {withClear && (
        <button
          type="button"
          className="ak-btn ak-btn-sign f-sign"
          disabled={!hasFilters}
          onClick={() => update((s) => ({ ...s, filters: {}, nearMe: null }))}
        >
          Clear all
        </button>
      )}
    </div>
  );
}
