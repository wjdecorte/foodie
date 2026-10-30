/*
 * The signed-out shortlist: an ORDERED list of establishment ids (uuid strings only, no names or
 * other personal data) in localStorage under SHORTLIST_KEY.
 *
 * Every storage access is wrapped. When storage is blocked or throws (private mode, a sandboxed
 * frame, quota), the list falls back to sessionStorage (survives same-tab navigations, which are full page loads here), then memory, and `limited()` / `noticePending()` say
 * so, so the UI can show a one-time quiet notice. Once a failure is seen, storage is no longer read
 * (memory is then the truth), so a half-working storage cannot roll the list back.
 *
 * The store is framework-free; `useShortlist` (hooks/use-shortlist.ts) wires it to React with
 * useSyncExternalStore. `ids()` returns the same array reference until the list changes.
 */

export const SHORTLIST_KEY = "ask-kevin:shortlist:v1";
export const MAX_SHORTLIST = 200;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}
export interface StorageEventSource {
  addEventListener(type: "storage", listener: (e: { key: string | null }) => void): void;
  removeEventListener(type: "storage", listener: (e: { key: string | null }) => void): void;
}

export interface ShortlistStore {
  ids(): readonly string[];
  /** Stable empty list for server rendering and the hydration pass. */
  serverIds(): readonly string[];
  has(id: string): boolean;
  /** Appends; true when the id is on the list afterwards, false when the id is invalid or the list is full. */
  add(id: string): boolean;
  remove(id: string): void;
  /**
   * Swaps with the adjacent id, or, given `visibleIds` (the displayed order), with the nearest visible
   * neighbour in that direction (hidden ids keep their positions). No-op at the ends of the visible list.
   */
  move(id: string, direction: "up" | "down", visibleIds?: readonly string[]): void;
  clear(): void;
  /** Union of this list and `remote`: local order first, then unseen remote ids, capped. Stores it and returns it. */
  mergeInto(remote: readonly string[]): readonly string[];
  subscribe(listener: () => void): () => void;
  /** A save landed on a fallback: localStorage is unusable, so the list does not outlive this tab ("tab", sessionStorage) or this page ("page", memory only). */
  limited(): boolean;
  scope(): "tab" | "page";
  /** The one-time "Saving is limited to this tab" notice should be on screen. */
  noticePending(): boolean;
  dismissNotice(): void;
}

const EMPTY: readonly string[] = Object.freeze([]);

/** Valid, lower-cased, de-duplicated ids in order, capped at MAX_SHORTLIST. Never throws. */
export function sanitizeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const v of value) {
    if (typeof v !== "string" || !UUID_RE.test(v)) continue;
    seen.add(v.toLowerCase());
    if (seen.size >= MAX_SHORTLIST) break;
  }
  return [...seen];
}

function parse(raw: string | null): string[] {
  if (!raw) return [];
  try {
    return sanitizeIds(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function createShortlistStore(
  opts: {
    /** One tier shorthand (tests). */
    storage?: () => StorageLike | null;
    /** Tiers tried in order; memory is the last resort after them. Default: localStorage, then sessionStorage. */
    storages?: (() => StorageLike | null)[];
    events?: StorageEventSource | null;
  } = {},
): ShortlistStore {
  const tiers: (() => StorageLike | null)[] =
    opts.storages ??
    (opts.storage
      ? [opts.storage]
      : [() => (typeof window === "undefined" ? null : window.localStorage), () => (typeof window === "undefined" ? null : window.sessionStorage)]);
  // `window` satisfies this (a StorageEvent has `key`); the cast only narrows the listener type.
  const events = opts.events === undefined ? (typeof window === "undefined" ? null : (window as unknown as StorageEventSource)) : opts.events;

  let cache: readonly string[] = EMPTY;
  let loaded = false;
  // Where the last read/write landed: 0 = the first tier (localStorage), tiers.length = memory only.
  let landed = 0;
  let limitedWrite = false; // a save landed on a fallback tier (sessionStorage or memory)
  let noticeDismissed = false;
  const listeners = new Set<() => void>();

  const storageAt = (i: number): StorageLike | null => {
    try {
      return tiers[i]?.() ?? null;
    } catch {
      return null;
    }
  };

  /**
   * Reads EVERY tier and merges: the first tier's ids in its order, then ids only a later tier holds (in
   * that tier's order); duplicates dropped, corrupt tiers ignored, capped at MAX_SHORTLIST. So a save
   * that had to land in sessionStorage (localStorage readable but unwritable) is still found on the next
   * page, and where the tiers disagree on order the first tier's order wins.
   * Known edge: while localStorage is unwritable a removal lives only in sessionStorage, so the removed id
   * can reappear from the stale localStorage copy on the next page.
   */
  function readThrough(): void {
    if (loaded && landed >= tiers.length) return; // memory only: it is the truth, storage cannot roll it back
    const lists: string[][] = [];
    let firstReadable = -1;
    for (let i = 0; i < tiers.length; i++) {
      const s = storageAt(i);
      try {
        if (!s) throw new Error("no storage");
        lists.push(parse(s.getItem(SHORTLIST_KEY)));
        if (firstReadable < 0) firstReadable = i;
      } catch {
        /* unreadable tier: contributes nothing */
      }
    }
    const merged = sanitizeIds(lists.flat());
    if (!loaded || !sameList(cache, merged)) cache = merged;
    if (!loaded) landed = firstReadable < 0 ? tiers.length : firstReadable;
    loaded = true;
  }

  function ids(): readonly string[] {
    if (!loaded) readThrough();
    return cache;
  }

  function commit(next: readonly string[]): void {
    if (sameList(cache, next)) return;
    cache = next;
    loaded = true;
    const value = JSON.stringify(next);
    let at = 0;
    // Best tier first, every time (a localStorage that recovered gets the list back).
    for (; at < tiers.length; at++) {
      const s = storageAt(at);
      try {
        if (!s) throw new Error("no storage");
        s.setItem(SHORTLIST_KEY, value);
        break;
      } catch {
        /* try the next tier */
      }
    }
    // The list now lives in tier `at`; clear the copies in lower tiers so nothing is duplicated or resurrected.
    for (let j = at + 1; j < tiers.length; j++) {
      try {
        storageAt(j)?.removeItem?.(SHORTLIST_KEY);
      } catch {
        /* ignore */
      }
    }
    landed = at;
    if (at > 0) limitedWrite = true;
    listeners.forEach((l) => l());
  }

  const onStorage = (e: { key: string | null }): void => {
    if (e.key !== null && e.key !== SHORTLIST_KEY) return; // only localStorage fires this, and only for other tabs
    const before = cache;
    readThrough();
    if (before !== cache) listeners.forEach((l) => l());
  };

  const norm = (id: string) => id.toLowerCase();

  return {
    ids,
    serverIds: () => EMPTY,
    has: (id) => ids().includes(norm(id)),
    add(id) {
      if (!UUID_RE.test(id)) return false;
      const cur = ids();
      const n = norm(id);
      if (cur.includes(n)) return true;
      if (cur.length >= MAX_SHORTLIST) return false;
      commit([...cur, n]);
      return true;
    },
    remove(id) {
      const cur = ids();
      const n = norm(id);
      if (cur.includes(n)) commit(cur.filter((v) => v !== n));
    },
    move(id, direction, visibleIds) {
      const cur = ids();
      const n = norm(id);
      const i = cur.indexOf(n);
      if (i < 0) return;
      let j: number;
      if (visibleIds) {
        // Swap with the nearest VISIBLE neighbour; hidden ids keep their own positions.
        const v = visibleIds.map(norm);
        const k = v.indexOf(n);
        const target = k < 0 ? undefined : v[direction === "up" ? k - 1 : k + 1];
        j = target === undefined ? -1 : cur.indexOf(target);
      } else {
        j = direction === "up" ? i - 1 : i + 1;
      }
      if (j < 0 || j >= cur.length) return;
      const next = [...cur];
      [next[i], next[j]] = [next[j]!, next[i]!];
      commit(next);
    },
    clear() {
      if (ids().length > 0) commit([]);
    },
    mergeInto(remote) {
      const merged = sanitizeIds([...ids(), ...sanitizeIds(remote)]);
      commit(merged);
      return ids();
    },
    subscribe(listener) {
      if (listeners.size === 0) {
        events?.addEventListener("storage", onStorage);
        readThrough(); // changes made while nobody listened
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) events?.removeEventListener("storage", onStorage);
      };
    },
    limited: () => limitedWrite,
    scope: () => (!loaded ? "tab" : landed >= tiers.length ? "page" : "tab"),
    noticePending: () => limitedWrite && !noticeDismissed,
    dismissNotice() {
      if (noticeDismissed) return;
      noticeDismissed = true;
      listeners.forEach((l) => l());
    },
  };
}

/** The app-wide store (browser localStorage, `storage` events from other tabs). */
export const shortlistStore: ShortlistStore = createShortlistStore();
