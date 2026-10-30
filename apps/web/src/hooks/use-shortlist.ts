"use client";

import { useCallback, useSyncExternalStore } from "react";
import { shortlistStore } from "@/lib/shortlist-store";

/** The saved ids in order. Empty on the server and during hydration, then the stored list (and live across tabs). */
export function useShortlistIds(): readonly string[] {
  return useSyncExternalStore(shortlistStore.subscribe, shortlistStore.ids, shortlistStore.serverIds);
}

export function useIsSaved(id: string): boolean {
  const ids = useShortlistIds();
  return ids.includes(id.toLowerCase());
}

/** True while the one-time "Saving is limited to this tab" notice should show. */
export function useStorageNotice(): { visible: boolean; scope: "tab" | "page"; dismiss: () => void } {
  const visible = useSyncExternalStore(shortlistStore.subscribe, shortlistStore.noticePending, () => false);
  const scope = useSyncExternalStore(shortlistStore.subscribe, shortlistStore.scope, () => "tab" as const);
  const dismiss = useCallback(() => shortlistStore.dismissNotice(), []);
  return { visible, scope, dismiss };
}
