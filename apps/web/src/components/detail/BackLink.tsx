"use client";

import { useSyncExternalStore, type MouseEvent } from "react";
import { ArrowLeftIcon } from "@/components/icons";
import { backAction } from "@/lib/detail-format";

const noSubscribe = () => () => undefined;
const referrerNow = () => document.referrer;
const referrerOnServer = () => "";

/** How long to wait for history.back() to leave the page before falling back to the link. */
const BACK_GRACE_MS = 1000;

/**
 * "Back to results". When the previous page was the browse page it steps back in history (the browser
 * restores its filters and scroll); otherwise (direct visit, shared link, another site) it is a plain link
 * to "/". The href is always a real browse URL, so middle-click and "open in new tab" work, and so does the
 * click when there is nothing to go back to (a new tab: `history.back()` does nothing, so we navigate after
 * a grace period).
 *
 * This depends on `document.referrer`, so the browse rows must stay full-page anchors (`<a href>`, see
 * RestaurantRow): a client-side navigation would leave the referrer unchanged.
 */
export function BackLink() {
  const referrer = useSyncExternalStore(noSubscribe, referrerNow, referrerOnServer);
  const action = backAction(referrer, typeof window === "undefined" ? "" : window.location.origin);

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (action.kind !== "history" || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const here = window.location.href;
    const length = window.history.length;
    let left = false;
    const onLeave = () => (left = true);
    window.addEventListener("popstate", onLeave, { once: true });
    window.addEventListener("pagehide", onLeave, { once: true });
    window.history.back();
    // Only when nothing happened at all (no popstate, no pagehide, same URL, same history length, page
    // still visible) is there nothing to go back to, so a slow back navigation is never raced.
    window.setTimeout(() => {
      window.removeEventListener("popstate", onLeave);
      window.removeEventListener("pagehide", onLeave);
      if (!left && document.visibilityState === "visible" && window.location.href === here && window.history.length === length) {
        window.location.assign(action.href);
      }
    }, BACK_GRACE_MS);
  };

  return (
    <a href={action.href} onClick={onClick} className="f-page inline-flex min-h-11 w-fit items-center gap-2 font-semibold md:min-h-8">
      <ArrowLeftIcon className="size-5" />
      Back to results
    </a>
  );
}
