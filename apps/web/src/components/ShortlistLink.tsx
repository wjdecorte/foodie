"use client";

import { useShortlistIds, useStorageNotice } from "@/hooks/use-shortlist";

/**
 * "Shortlist (n)" in the green guide header on browse, detail and the shortlist page. The count is
 * live (this tab and, through the storage event, other tabs). Zero on the server and while hydrating.
 * Plain anchor, like the rows: a full navigation keeps document.referrer honest for Back to results.
 */
export function ShortlistLink({ current = false }: { current?: boolean }) {
  const n = useShortlistIds().length;
  return (
    <a
      href="/shortlist"
      data-testid="shortlist-link"
      aria-current={current ? "page" : undefined}
      aria-label={`Shortlist, ${n} saved`}
      className="ak-btn ak-btn-sign f-sign px-3 no-underline max-sm:px-2 max-sm:text-sm aria-[current=page]:bg-selection aria-[current=page]:text-on-selection"
    >
      <span aria-hidden="true">
        Shortlist (<span className="tabular-nums">{n}</span>)
      </span>
    </a>
  );
}

/** The one-time, quiet "Saving is limited to this tab" notice (localStorage blocked: sessionStorage keeps the list for this tab), or "this page" when only memory works. */
export function StorageNotice() {
  const { visible, scope, dismiss } = useStorageNotice();
  return (
    <div role="status" aria-live="polite" data-testid="storage-notice-region">
      {visible && (
        <p
          data-testid="storage-notice"
          className="flex flex-wrap items-center gap-x-3 border-b-2 border-border-strong bg-surface-sunken px-4 py-1 text-sm md:px-6"
        >
          <span>Saving is limited to this {scope}</span>
          <button type="button" className="f-page min-h-11 font-semibold underline md:min-h-8" onClick={dismiss}>
            Got it
          </button>
        </p>
      )}
    </div>
  );
}
