import type { RatingInfo } from "@askkevin/core";
import { GoogleLabel, RatingValue } from "@/components/RatingBlock";
import { ratingState } from "@/lib/row-format";

/** The Google rating with its visible attribution. Same states as the result rows. */
export function GoogleBlock({ google, restaurant }: { google: RatingInfo | null; restaurant: string }) {
  const rating = ratingState(google);
  return (
    <section
      data-testid="detail-google"
      data-block="google"
      aria-labelledby="google-heading"
      className="flex min-h-[14.25rem] flex-col items-start gap-2.5 rounded-sm border-2 border-border-strong bg-surface-raised p-4"
    >
      <h2 id="google-heading" className="text-md font-bold">
        Google rating
      </h2>
      <div className="flex min-h-10 items-center">
        <RatingValue google={google} />
      </div>
      <p className="flex items-center gap-1.5 text-sm text-ink-muted">
        Source:
        <GoogleLabel url={rating.url} restaurant={restaurant} />
      </p>
    </section>
  );
}
