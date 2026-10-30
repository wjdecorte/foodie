import { MapPinIcon } from "@/components/icons";

export type MapNoticeReason = "no-key" | "auth" | "load";

const TEXT: Record<MapNoticeReason, string> = {
  "no-key": "no Google Maps key configured.",
  auth: "the Google Maps key was rejected.",
  load: "Google Maps failed to load.",
};

/**
 * The quiet "Map unavailable" notice drawn over a map pane (browse and detail share it). `rest` says what
 * still works; `onRetry` adds "Try again" (only for a failed load, never for a missing or rejected key).
 */
export function MapNotice({ reason, rest, onRetry }: { reason: MapNoticeReason; rest: string; onRetry?: (() => void) | undefined }) {
  return (
    <div className="absolute inset-0 grid place-items-center p-6">
      <p role="status" className="flex max-w-xs items-start gap-3 rounded-panel border-2 border-border-strong bg-surface-raised p-4 text-sm text-ink">
        <MapPinIcon className="mt-0.5 size-5 shrink-0" />
        <span>
          <strong>Map unavailable</strong>: {TEXT[reason]} {rest}
          {onRetry && (
            <button type="button" className="ak-btn ak-btn-page f-page mt-3 block text-sm" onClick={onRetry}>
              Try again
            </button>
          )}
        </span>
      </p>
    </div>
  );
}
