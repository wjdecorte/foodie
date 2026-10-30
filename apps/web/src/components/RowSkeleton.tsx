/**
 * Loading placeholder with the same structure and heights as RestaurantRow (name + tag block
 * with its reserved height, then the stat box), so the list does not shift when real rows arrive.
 */
export function RowSkeleton() {
  return (
    <li data-testid="skeleton-row" className="ak-row flex flex-col gap-2.5 px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-h-[4.96875rem] min-w-0 flex-1 flex-col gap-1.5 md:min-h-[3.421875rem]">
          <div className="flex h-[1.546875rem] items-center">
            <div className="ak-skel h-5 w-3/5" />
          </div>
          <div className="flex min-h-6 items-center">
            <div className="ak-skel h-5 w-16" />
          </div>
        </div>
        <div className="ak-skel h-7 w-20" />
      </div>
      <div className="min-h-[5.75rem] rounded-sm border-2 border-panel-keyline bg-surface-raised p-2.5">
        <div className="ak-skel h-4 w-12" />
        <div className="ak-skel mt-2 h-6 w-20" />
      </div>
      <div className="min-h-11 md:min-h-9" />
    </li>
  );
}
