import { priceLabel } from "@/lib/row-format";
import type { PriceTier as Tier } from "@askkevin/core";

/** `$`-`$$$$` with the unused tiers dimmed; the tier is also spoken, not only shown. */
export function PriceTier({ tier, unavailable = false }: { tier: Tier | null | undefined; unavailable?: boolean }) {
  // No ok Google block: the price is unknown, not "not listed".
  if (unavailable) {
    return (
      <span data-testid="price-state" data-state="unavailable" className="block text-lg leading-6 text-ink-muted">
        <span aria-hidden="true">—</span>
        <span className="sr-only">Price unavailable</span>
      </span>
    );
  }
  const p = priceLabel(tier);
  if (!p) return <span data-testid="price-state" data-state="unlisted" className="block text-xs leading-4 text-ink-muted">Price not listed</span>;
  return (
    <span data-testid="price" data-tier={tier} className="text-lg font-bold leading-6 tabular-nums">
      <span className="sr-only">{p.name}</span>
      <span aria-hidden="true" data-filled>
        {p.filled}
      </span>
      {p.rest && (
        <span aria-hidden="true" className="font-normal text-ink-muted">
          {p.rest}
        </span>
      )}
    </span>
  );
}
