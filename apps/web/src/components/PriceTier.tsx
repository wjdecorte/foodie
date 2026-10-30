import { priceLabel } from "@/lib/row-format";
import type { PriceTier as Tier } from "@askkevin/core";

/** `$`-`$$$$` with the unused tiers dimmed; the tier is also spoken, not only shown. */
export function PriceTier({ tier }: { tier: Tier | null | undefined }) {
  const p = priceLabel(tier);
  if (!p) return <span className="block text-xs leading-4 text-ink-muted">Price not listed</span>;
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
