"use client";

import { useSyncExternalStore, type MouseEvent } from "react";
import { ArrowLeftIcon } from "@/components/icons";
import { backAction } from "@/lib/detail-format";

const noSubscribe = () => () => undefined;
const referrerNow = () => document.referrer;
const referrerOnServer = () => "";

/** How long to wait for history.back() to leave the page before falling back to the link. */
const BACK_GRACE_MS = 400;

/**
 * "Back to results". When the previous page was the browse page it steps back in history (the browser
 * restores its filters and scroll); otherwise (direct visit, shared link, another site) it is a plain link
 * to "/". The href is always a real browse URL, so middle-click and "open in new tab" work, and so does the
 * click when there is nothing to go back to (a new tab: `history.back()` does nothing, so we navigate after
 * a short grace period).
 */
export function BackLink() {
  const referrer = useSyncExternalStore(noSubscribe, referrerNow, referrerOnServer);
  const action = backAction(referrer, typeof window === "undefined" ? "" : window.location.origin);

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (action.kind !== "history" || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const here = window.location.href;
    window.history.back();
    window.setTimeout(() => {
      if (window.location.href === here) window.location.assign(action.href);
    }, BACK_GRACE_MS);
  };

  return (
    <a href={action.href} onClick={onClick} className="f-page inline-flex min-h-11 w-fit items-center gap-2 font-semibold md:min-h-8">
      <ArrowLeftIcon className="size-5" />
      Back to results
    </a>
  );
}
