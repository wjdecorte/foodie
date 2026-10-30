import type { Ref } from "react";
import { ShuffleIcon } from "@/components/icons";

/**
 * "Pick one for me": the primary action. From md up it sits top right of the list column. Below md it
 * lives in a bar fixed to the bottom of the list view (thumb reach): an opaque strip, so rows scroll behind
 * a clean edge instead of being half-covered by a floating button, and the list keeps room under it
 * (see BrowseApp's bottom padding). The button is right-aligned and about 14rem wide, which leaves
 * the bottom-left corner (Next's dev indicator) clear. One button element, so one tab stop and one name.
 */
export function PickButton({ onClick, busy, buttonRef }: { onClick: () => void; busy: boolean; buttonRef: Ref<HTMLButtonElement> }) {
  return (
    <div
      data-testid="pick-bar"
      className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-10 max-md:flex max-md:justify-end max-md:border-t-2 max-md:border-border-strong max-md:bg-surface max-md:p-2 max-md:pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]"
    >
      <button
        ref={buttonRef}
        type="button"
        data-testid="pick-button"
        aria-busy={busy}
        className="ak-btn ak-btn-primary f-fill max-md:min-h-12 max-md:min-w-56 md:min-h-11"
        onClick={onClick}
      >
        <ShuffleIcon className="size-5" />
        Pick one for me
      </button>
    </div>
  );
}
