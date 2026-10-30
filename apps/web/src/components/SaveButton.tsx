"use client";

import { useState } from "react";
import { shortlistStore, MAX_SHORTLIST } from "@/lib/shortlist-store";
import { useIsSaved } from "@/hooks/use-shortlist";
import { BookmarkIcon, CheckIcon } from "./icons";

export const FULL_MESSAGE = `Shortlist is full (${MAX_SHORTLIST})`;

/**
 * The one Save / Saved control (rows, the Pick panel, the detail page). Not aria-pressed (that would
 * announce the changing name and the state twice): the accessible name changes and always starts with the
 * visible word ("Save X to shortlist" / "Saved X, remove from shortlist", WCAG 2.5.3). A 44px target on phones, and for
 * "saved" a shape cue (the check marker on the keylined selection fill) beside the visible word,
 * never colour alone. It sits on a blue panel (`f-sign` focus ring). A polite live region announces
 * the result; a full list says so in plain text.
 */
export function SaveButton({ id, name }: { id: string; name: string }) {
  const saved = useIsSaved(id);
  const [message, setMessage] = useState("");
  const [full, setFull] = useState(false);

  const toggle = () => {
    if (saved) {
      shortlistStore.remove(id);
      setFull(false);
      setMessage(`Removed ${name}. Shortlist has ${shortlistStore.ids().length}.`);
      return;
    }
    if (shortlistStore.add(id)) {
      setFull(false);
      setMessage(`Saved ${name}. Shortlist has ${shortlistStore.ids().length}.`);
    } else {
      setFull(true);
      setMessage(FULL_MESSAGE);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label={saved ? `Saved ${name}, remove from shortlist` : `Save ${name} to shortlist`}
        data-saved={saved}
        data-testid="save-button"
        className="ak-btn ak-btn-sign f-sign px-3 text-sm md:min-h-9"
        onClick={toggle}
      >
        {saved ? <CheckIcon className="size-4" /> : <BookmarkIcon className="size-4" />}
        {saved ? "Saved" : "Save"}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {message}
      </span>
      {full && (
        <span data-testid="save-full" className="basis-full text-sm font-semibold">
          {FULL_MESSAGE}
        </span>
      )}
    </>
  );
}
