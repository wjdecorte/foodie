import type { RatingInfo } from "@askkevin/core";
import { ratingState } from "@/lib/row-format";
import { ExternalLinkIcon } from "./icons";

/** The "Google" attribution label: a link to the Google Maps listing whenever one is known. */
export function GoogleLabel({ url, restaurant }: { url: string | null; restaurant: string }) {
  if (!url) return <span>Google</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" data-testid="google-link" className="f-page inline-flex items-center gap-1 font-semibold max-sm:-my-3.5 max-sm:py-3.5">
      <span aria-hidden="true">Google</span>
      <ExternalLinkIcon className="size-3.5" />
      <span className="sr-only">Google listing for {restaurant} (opens in a new tab)</span>
    </a>
  );
}

/** Rating value + review count, or the honest reason there is none. Never invents a number. */
export function RatingValue({ google }: { google: RatingInfo | null | undefined }) {
  const s = ratingState(google);
  if (s.kind === "unavailable") {
    return (
      <span data-testid="rating-state" data-state="unavailable" className="text-sm leading-snug text-ink-muted">
        Ratings unavailable
      </span>
    );
  }
  if (s.kind === "unrated") {
    return (
      <span data-testid="rating-state" data-state="unrated" className="text-sm leading-snug text-ink-muted">
        Not rated yet
      </span>
    );
  }
  return (
    <span className="flex items-baseline gap-1 whitespace-nowrap">
      <span className="sr-only">
        Rated {s.rating} out of 5{s.reviews !== null ? ` from ${s.reviews} ${s.reviews === "1" ? "review" : "reviews"}` : ""}
      </span>
      <span aria-hidden="true" data-testid="rating" className="text-lg font-bold leading-6 tabular-nums">
        {s.rating}
      </span>
      {s.reviews !== null && (
        <span aria-hidden="true" data-testid="review-count" className="text-sm text-ink-muted tabular-nums">
          ({s.reviews})
        </span>
      )}
    </span>
  );
}
