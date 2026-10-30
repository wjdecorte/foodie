/**
 * Loading placeholder with the same structure and heights as RestaurantRow (name line, tag line,
 * stat box), so the list does not shift when real rows arrive.
 */
export function RowSkeleton() {
  return (
    <li data-testid="skeleton-row" className="ak-row flex flex-col gap-2.5 px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 text-md leading-snug">
          {/* Same two-line reserve as the real name block, so wrapping never changes row height. */}
          <div className="min-h-[2lh]">
            <div className="ak-skel h-6 w-3/5" />
          </div>
        </div>
        <div className="ak-skel h-7 w-20" />
      </div>
      <div className="flex min-h-6 items-center">
        <div className="ak-skel h-5 w-16" />
      </div>
      <div className="min-h-[5.75rem] rounded-sm border-2 border-panel-keyline bg-surface-raised p-2.5">
        <div className="ak-skel h-4 w-12" />
        <div className="ak-skel mt-2 h-6 w-20" />
      </div>
    </li>
  );
}
