"use client";

import { useEffect, useId, useRef } from "react";
import { CloseIcon } from "@/components/icons";

/**
 * The phone's Filters sheet: a modal <dialog> anchored to the bottom edge. The browser traps
 * focus, makes the page inert and closes it on Escape (a cuisine popover open inside it closes
 * first). Controls inside it apply immediately; "Done" just closes the sheet.
 */
export function FiltersSheet({
  onClose,
  onClearAll,
  canClear,
  children,
}: {
  onClose: () => void;
  onClearAll: () => void;
  canClear: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Closing through the dialog (not by unmounting it) returns focus to the Filters button, as
  // Escape does; the dialog's `close` event then unmounts the sheet via onClose.
  const close = () => (ref.current?.open ? ref.current.close() : onClose());

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // No cleanup close: the dialog is removed with the component, and a close() here would fire a
    // `close` event during React's dev-mode double effect and dismiss the sheet immediately.
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={titleId} className="ak-sheet" onClose={onClose}>
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3">
        <h2 id={titleId} className="text-lg font-bold">
          Filters
        </h2>
        <button type="button" className="ak-btn ak-btn-sign f-sign px-0" aria-label="Close filters" onClick={close}>
          <CloseIcon className="size-6" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
      <div className="flex gap-3 border-t-2 border-panel-keyline px-4 py-3">
        <button type="button" className="ak-btn ak-btn-sign f-sign" disabled={!canClear} onClick={onClearAll}>
          Clear all
        </button>
        <button type="button" className="ak-btn ak-btn-primary f-fill flex-1 border-panel-keyline" onClick={close}>
          Done
        </button>
      </div>
    </dialog>
  );
}
