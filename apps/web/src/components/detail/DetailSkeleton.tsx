/**
 * Loading placeholder with the same blocks and block heights as the loaded page (header panel, the two
 * stat blocks, the fixed-height map), so nothing moves when the restaurant arrives. Only the inspection
 * history below the map has a data-dependent height.
 */
export function DetailSkeleton() {
  return (
    <div data-testid="detail-skeleton" role="status" aria-label="Loading restaurant" className="flex flex-col gap-5">
      {/* Same rows, same text sizes and row heights as the loaded header panel (one-line name). */}
      <div data-block="head" className="ak-row flex flex-col items-start gap-3 p-5">
        <div className="min-h-[2lh] w-full text-2xl font-bold leading-tight md:min-h-[1lh]">
          <span className="ak-skel inline-block w-3/5 !bg-panel-keyline/30">&nbsp;</span>
        </div>
        <div className="flex min-h-8 items-center">
          <div className="ak-skel h-6 w-32 !bg-panel-keyline/30" />
        </div>
        <div className="w-full text-sm">
          <span className="ak-skel inline-block w-2/5 !bg-panel-keyline/30">&nbsp;</span>
        </div>
        <div className="min-h-6 max-sm:min-h-11" />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div data-block="health" className="min-h-[14.25rem] rounded-sm border-2 border-border-strong bg-surface-raised p-4">
          <div className="ak-skel h-5 w-16" />
          <div className="ak-skel mt-4 h-10 w-40" />
        </div>
        <div data-block="google" className="min-h-[14.25rem] rounded-sm border-2 border-border-strong bg-surface-raised p-4">
          <div className="ak-skel h-5 w-28" />
          <div className="ak-skel mt-4 h-10 w-24" />
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="flex h-6 items-center">
          <div className="ak-skel h-5 w-20" />
        </div>
        <div data-block="map" className="h-72 rounded-sm border-2 border-border-strong bg-surface-sunken md:h-96" />
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="flex h-6 items-center">
          <div className="ak-skel h-5 w-40" />
        </div>
        <div className="ak-skel h-40 w-full" />
      </div>
    </div>
  );
}
