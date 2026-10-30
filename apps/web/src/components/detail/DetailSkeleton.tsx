/**
 * Loading placeholder with the same blocks and block heights as the loaded page (header panel, the two
 * stat blocks, the fixed-height map), so nothing moves when the restaurant arrives. Only the inspection
 * history below the map has a data-dependent height.
 */
export function DetailSkeleton() {
  return (
    <div data-testid="detail-skeleton" role="status" aria-label="Loading restaurant" className="flex flex-col gap-5">
      {/* Panel-level reservation: the same min-height as the loaded header panel, so spare room falls at its bottom. */}
      <div data-block="head" className="ak-row flex min-h-[15.5rem] flex-col items-start gap-3 p-5 md:min-h-[12.6rem]">
        <div className="ak-skel h-7 w-3/5 !bg-panel-keyline/30" />
        <div className="ak-skel h-8 w-32 !bg-panel-keyline/30" />
        <div className="ak-skel h-4 w-2/5 !bg-panel-keyline/30" />
      </div>
      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <div data-block="health" className="min-h-[14.25rem] rounded-sm border-2 border-border-strong bg-surface-raised p-4">
          <div className="ak-skel h-5 w-16" />
          <div className="ak-skel mt-4 h-10 w-40" />
        </div>
        <div data-block="google" className="min-h-[9.5rem] rounded-sm border-2 border-border-strong bg-surface-raised p-4">
          <div className="ak-skel h-5 w-28" />
          <div className="ak-skel mt-4 h-10 w-24" />
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="text-md font-bold">
          <span className="ak-skel inline-block w-20">&nbsp;</span>
        </div>
        <div data-block="map" className="h-72 rounded-sm border-2 border-border-strong bg-surface-sunken md:h-96" />
      </div>
      <div data-block="history" className="flex flex-col gap-2.5">
        <div className="text-md font-bold">
          <span className="ak-skel inline-block w-40">&nbsp;</span>
        </div>
        <div className="ak-skel h-40 w-full" />
      </div>
    </div>
  );
}
