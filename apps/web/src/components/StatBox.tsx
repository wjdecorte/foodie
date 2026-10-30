import type { ReactNode } from "react";

/**
 * The bordered stat box: three aligned slots (Google rating, price tier, health grade) in tabular
 * numerals. A white-keylined plate on the blue service panel. `relative` so the health disclosure
 * can span the whole box. The slot children must stay in this visual order.
 */
export function StatBox({ rating, price, health }: { rating: ReactNode; price: ReactNode; health: ReactNode }) {
  const slot = "flex min-w-0 flex-col gap-1 px-2.5 py-2";
  const term = "text-xs leading-4 text-ink-muted";
  return (
    <dl
      data-testid="stat-box"
      className="relative grid min-h-[5.75rem] grid-cols-[minmax(0,1.15fr)_minmax(0,0.65fr)_minmax(0,1.5fr)] divide-x divide-border rounded-sm border-2 border-panel-keyline bg-surface-raised text-ink"
    >
      <div className={slot}>{rating}</div>
      <div className={slot}>
        <dt className={term}>Price</dt>
        <dd>{price}</dd>
      </div>
      <div className={slot}>
        <dt className={term}>Health</dt>
        <dd>{health}</dd>
      </div>
    </dl>
  );
}

/** One labelled slot whose label is itself content (the "Google" attribution link). */
export function Slot({ term, children }: { term: ReactNode; children: ReactNode }) {
  return (
    <>
      <dt className="text-xs leading-4 text-ink-muted">{term}</dt>
      <dd>{children}</dd>
    </>
  );
}
