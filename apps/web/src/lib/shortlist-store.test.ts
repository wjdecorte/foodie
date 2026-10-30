import { describe, expect, it, vi } from "vitest";
import { MAX_SHORTLIST, SHORTLIST_KEY, createShortlistStore, type StorageLike } from "./shortlist-store";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function memStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: StorageLike = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
  return { storage, data };
}

/** An EventTarget stand-in recording storage-event listeners. */
function bus() {
  const listeners = new Set<(e: { key: string | null }) => void>();
  return {
    addEventListener: (_t: "storage", l: (e: { key: string | null }) => void) => void listeners.add(l),
    removeEventListener: (_t: "storage", l: (e: { key: string | null }) => void) => void listeners.delete(l),
    fire: (key: string | null) => listeners.forEach((l) => l({ key })),
    count: () => listeners.size,
  };
}

function make(initial?: Record<string, string>) {
  const m = memStorage(initial);
  const events = bus();
  const store = createShortlistStore({ storage: () => m.storage, events });
  return { ...m, events, store };
}

describe("shortlist store", () => {
  it("adds in order, is idempotent, and persists across a reload (new store, same storage)", () => {
    const { store, storage, events } = make();
    expect(store.add(id(1))).toBe(true);
    store.add(id(2));
    store.add(id(1));
    expect(store.ids()).toEqual([id(1), id(2)]);
    expect(store.has(id(2))).toBe(true);
    expect(store.has(id(3))).toBe(false);
    const reloaded = createShortlistStore({ storage: () => storage, events });
    expect(reloaded.ids()).toEqual([id(1), id(2)]);
  });

  it("stores only a JSON array of ids under the versioned key", () => {
    const { store, data } = make();
    store.add(id(1));
    expect(SHORTLIST_KEY).toBe("ask-kevin:shortlist:v1");
    expect(JSON.parse(data.get(SHORTLIST_KEY)!)).toEqual([id(1)]);
  });

  it("normalises ids to lower case and refuses non-uuid ids", () => {
    const { store } = make();
    store.add(id(1).toUpperCase().replace("-4000-8000-", "-4000-8000-"));
    expect(store.ids()).toEqual([id(1)]);
    expect(store.add("not-a-uuid")).toBe(false);
    expect(store.ids()).toEqual([id(1)]);
  });

  it("removes (and ignores an absent id) and clears", () => {
    const { store } = make();
    [1, 2, 3].forEach((n) => store.add(id(n)));
    store.remove(id(2));
    store.remove(id(9));
    expect(store.ids()).toEqual([id(1), id(3)]);
    store.clear();
    expect(store.ids()).toEqual([]);
  });

  it("moves up and down, and does nothing at the edges or for unknown ids", () => {
    const { store } = make();
    [1, 2, 3].forEach((n) => store.add(id(n)));
    store.move(id(3), "up");
    expect(store.ids()).toEqual([id(1), id(3), id(2)]);
    store.move(id(1), "down");
    expect(store.ids()).toEqual([id(3), id(1), id(2)]);
    const before = store.ids();
    store.move(id(3), "up");
    store.move(id(2), "down");
    store.move(id(9), "up");
    expect(store.ids()).toBe(before); // untouched: same snapshot reference
  });

  it("holds at most 200 ids; adding beyond returns false", () => {
    const { store } = make();
    for (let n = 1; n <= MAX_SHORTLIST; n++) expect(store.add(id(n))).toBe(true);
    expect(store.add(id(999))).toBe(false);
    expect(store.ids()).toHaveLength(MAX_SHORTLIST);
    expect(store.add(id(5))).toBe(true); // already there: not a new entry
  });

  it("drops junk, duplicates and non-strings on read, and survives corrupt JSON", () => {
    const raw = JSON.stringify([id(1), "junk", 5, null, id(1), id(2).toUpperCase(), { a: 1 }]);
    expect(make({ [SHORTLIST_KEY]: raw }).store.ids()).toEqual([id(1), id(2)]);
    for (const bad of ["{not json", '{"a":1}', "null", '"str"', ""]) {
      expect(make({ [SHORTLIST_KEY]: bad }).store.ids()).toEqual([]);
    }
    const tooMany = JSON.stringify(Array.from({ length: 250 }, (_, n) => id(n + 1)));
    expect(make({ [SHORTLIST_KEY]: tooMany }).store.ids()).toHaveLength(MAX_SHORTLIST);
  });

  it("falls back to memory when storage throws on every access, and reports limited", () => {
    const boom = vi.fn(() => {
      throw new Error("blocked");
    });
    const store = createShortlistStore({ storage: () => ({ getItem: boom, setItem: boom }), events: bus() });
    expect(store.ids()).toEqual([]);
    expect(store.limited()).toBe(false); // reading alone says nothing to the user
    expect(store.add(id(1))).toBe(true);
    store.add(id(2));
    store.move(id(2), "up");
    expect(store.ids()).toEqual([id(2), id(1)]);
    expect(store.has(id(1))).toBe(true);
    expect(store.limited()).toBe(true);
  });

  it("falls back to memory when the storage object itself is unavailable (null or throwing getter)", () => {
    for (const storage of [() => null, () => { throw new Error("SecurityError"); }]) {
      const store = createShortlistStore({ storage, events: bus() });
      store.add(id(1));
      expect(store.ids()).toEqual([id(1)]);
      expect(store.limited()).toBe(true);
    }
  });

  it("keeps working in memory when only writes throw (quota)", () => {
    const m = memStorage();
    const store = createShortlistStore({
      storage: () => ({ getItem: m.storage.getItem, setItem: () => { throw new Error("quota"); } }),
      events: bus(),
    });
    store.add(id(1));
    store.add(id(2));
    expect(store.ids()).toEqual([id(1), id(2)]);
    expect(store.limited()).toBe(true);
  });

  it("shows the limited notice once: dismissNotice hides it for good", () => {
    const store = createShortlistStore({ storage: () => null, events: bus() });
    expect(store.noticePending()).toBe(false);
    store.add(id(1));
    expect(store.noticePending()).toBe(true);
    store.dismissNotice();
    store.add(id(2));
    expect(store.noticePending()).toBe(false);
  });

  it("notifies subscribers on change, not on no-ops, and stops after unsubscribe", () => {
    const { store } = make();
    const fn = vi.fn();
    const off = store.subscribe(fn);
    store.add(id(1));
    expect(fn).toHaveBeenCalledTimes(1);
    store.add(id(1));
    store.remove(id(9));
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    store.add(id(2));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("follows the storage event from another tab, ignoring other keys", () => {
    const { store, data, events } = make();
    store.add(id(1));
    const fn = vi.fn();
    store.subscribe(fn);
    data.set(SHORTLIST_KEY, JSON.stringify([id(1), id(2)]));
    events.fire("something-else");
    expect(fn).not.toHaveBeenCalled();
    expect(store.ids()).toEqual([id(1)]);
    events.fire(SHORTLIST_KEY);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(store.ids()).toEqual([id(1), id(2)]);
    data.delete(SHORTLIST_KEY);
    events.fire(null); // storage.clear() in the other tab
    expect(store.ids()).toEqual([]);
  });

  it("only listens for storage events while someone is subscribed", () => {
    const { store, events } = make();
    expect(events.count()).toBe(0);
    const a = store.subscribe(() => undefined);
    const b = store.subscribe(() => undefined);
    expect(events.count()).toBe(1);
    a();
    expect(events.count()).toBe(1);
    b();
    expect(events.count()).toBe(0);
  });

  it("hands React a stable snapshot until something changes, and an empty stable server snapshot", () => {
    const { store } = make();
    const a = store.ids();
    expect(store.ids()).toBe(a);
    store.add(id(1));
    const b = store.ids();
    expect(b).not.toBe(a);
    expect(store.ids()).toBe(b);
    expect(store.serverIds()).toEqual([]);
    expect(store.serverIds()).toBe(store.serverIds());
  });

  it("move with visibleIds swaps with the nearest visible neighbour and leaves hidden ids in place", () => {
    const { store } = make();
    [1, 2, 3, 4].forEach((n) => store.add(id(n))); // 2 is hidden (unavailable)
    const visible = [id(1), id(3), id(4)];
    store.move(id(3), "up", visible);
    expect(store.ids()).toEqual([id(3), id(2), id(1), id(4)]);
    store.move(id(4), "up", [id(3), id(1), id(4)]);
    expect(store.ids()).toEqual([id(3), id(2), id(4), id(1)]);
    // edges of the visible list are no-ops even though a hidden id is adjacent
    const before = store.ids();
    store.move(id(3), "up", [id(3), id(4), id(1)]);
    store.move(id(1), "down", [id(3), id(4), id(1)]);
    store.move(id(2), "up", [id(3), id(4), id(1)]); // hidden id itself
    expect(store.ids()).toBe(before);
    // no visible ids at all: nothing moves
    store.move(id(3), "down", []);
    expect(store.ids()).toBe(before);
    // hidden id at the very end / start
    const e = make();
    [1, 2, 3].forEach((n) => e.store.add(id(n)));
    e.store.move(id(3), "up", [id(1), id(3)]);
    expect(e.store.ids()).toEqual([id(3), id(2), id(1)]);
  });

  it("mergeInto: local order first, then unseen remote ids, no duplicates, capped, and stored", () => {
    const { store, storage, events } = make();
    store.add(id(2));
    store.add(id(1));
    const merged = store.mergeInto([id(3), id(1), id(4), id(3), "junk"]);
    expect(merged).toEqual([id(2), id(1), id(3), id(4)]);
    expect(store.ids()).toEqual(merged);
    expect(createShortlistStore({ storage: () => storage, events }).ids()).toEqual(merged);
    const full = make();
    for (let n = 1; n <= MAX_SHORTLIST - 1; n++) full.store.add(id(n));
    expect(full.store.mergeInto([id(500), id(501)])).toHaveLength(MAX_SHORTLIST);
  });
});

describe("storage tiers", () => {
  const throwing = (): StorageLike => ({
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  });

  it("falls back from localStorage to sessionStorage, which survives a new store (a navigation)", () => {
    const session = memStorage();
    const make2 = () => createShortlistStore({ storages: [() => throwing(), () => session.storage], events: bus() });
    const a = make2();
    expect(a.scope()).toBe("tab");
    a.add(id(1));
    a.add(id(2));
    expect(a.limited()).toBe(true);
    expect(a.noticePending()).toBe(true);
    expect(a.scope()).toBe("tab");
    expect(JSON.parse(session.data.get(SHORTLIST_KEY)!)).toEqual([id(1), id(2)]);
    expect(make2().ids()).toEqual([id(1), id(2)]); // "next page"
  });

  it("uses memory only when both are blocked, and says the scope is the page", () => {
    const a = createShortlistStore({ storages: [() => throwing(), () => throwing()], events: bus() });
    a.add(id(1));
    expect(a.ids()).toEqual([id(1)]);
    expect(a.scope()).toBe("page");
    expect(a.noticePending()).toBe(true);
    expect(createShortlistStore({ storages: [() => throwing(), () => throwing()], events: bus() }).ids()).toEqual([]);
  });

  it("moves a list to the next tier when a write fails (quota) without losing it", () => {
    const local = memStorage();
    let writes = 0;
    const flaky: StorageLike = {
      getItem: local.storage.getItem,
      setItem: (k, v) => {
        if (writes++ > 0) throw new Error("quota");
        local.storage.setItem(k, v);
      },
    };
    const session = memStorage();
    const s = createShortlistStore({ storages: [() => flaky, () => session.storage], events: bus() });
    s.add(id(1));
    expect(s.limited()).toBe(false); // localStorage still works
    s.add(id(2));
    expect(s.ids()).toEqual([id(1), id(2)]);
    expect(JSON.parse(session.data.get(SHORTLIST_KEY)!)).toEqual([id(1), id(2)]);
    expect(s.scope()).toBe("tab");
    expect(s.limited()).toBe(true);
  });

  it("a healthy localStorage is the tab-independent default and reports no limit", () => {
    const s = createShortlistStore({ storages: [() => memStorage().storage], events: bus() });
    s.add(id(1));
    expect(s.limited()).toBe(false);
    expect(s.noticePending()).toBe(false);
  });
});

describe("merged tiers", () => {
  const unwritable = (m: ReturnType<typeof memStorage>): StorageLike => ({
    getItem: m.storage.getItem,
    setItem: () => {
      throw new Error("quota");
    },
  });
  const open = (storages: StorageLike[]) => createShortlistStore({ storages: storages.map((s) => () => s), events: bus() });

  it("readable-but-unwritable localStorage: saves persist in sessionStorage and the next page reads both", () => {
    const local = memStorage({ [SHORTLIST_KEY]: JSON.stringify([id(1)]) });
    const session = memStorage();
    const a = open([unwritable(local), session.storage]);
    expect(a.ids()).toEqual([id(1)]);
    a.add(id(2));
    expect(a.scope()).toBe("tab");
    expect(a.noticePending()).toBe(true);
    expect(JSON.parse(session.data.get(SHORTLIST_KEY)!)).toEqual([id(1), id(2)]);
    expect(open([unwritable(local), session.storage]).ids()).toEqual([id(1), id(2)]); // fresh store = next page
  });

  it("when localStorage becomes writable the next commit migrates the list and clears sessionStorage", () => {
    const local = memStorage({ [SHORTLIST_KEY]: JSON.stringify([id(1)]) });
    const session = memStorage({ [SHORTLIST_KEY]: JSON.stringify([id(2)]) });
    const sessionWithRemove: StorageLike = { ...session.storage, removeItem: (k) => void session.data.delete(k) };
    const s = open([{ ...local.storage, removeItem: (k) => void local.data.delete(k) }, sessionWithRemove]);
    expect(s.ids()).toEqual([id(1), id(2)]);
    s.add(id(3));
    expect(JSON.parse(local.data.get(SHORTLIST_KEY)!)).toEqual([id(1), id(2), id(3)]);
    expect(session.data.has(SHORTLIST_KEY)).toBe(false);
    expect(s.scope()).toBe("tab");
    expect(s.limited()).toBe(false);
  });

  it("first tier order wins; duplicates across tiers are dropped", () => {
    const local = memStorage({ [SHORTLIST_KEY]: JSON.stringify([id(3), id(1)]) });
    const session = memStorage({ [SHORTLIST_KEY]: JSON.stringify([id(1), id(2), id(3), id(4)]) });
    expect(open([local.storage, session.storage]).ids()).toEqual([id(3), id(1), id(2), id(4)]);
  });

  it("corrupt JSON in either tier is ignored", () => {
    const good = JSON.stringify([id(1)]);
    expect(open([memStorage({ [SHORTLIST_KEY]: "{{" }).storage, memStorage({ [SHORTLIST_KEY]: good }).storage]).ids()).toEqual([id(1)]);
    expect(open([memStorage({ [SHORTLIST_KEY]: good }).storage, memStorage({ [SHORTLIST_KEY]: "nope" }).storage]).ids()).toEqual([id(1)]);
  });

  it("the 200 cap applies to the merged list", () => {
    const a = JSON.stringify(Array.from({ length: 150 }, (_, n) => id(n + 1)));
    const b = JSON.stringify(Array.from({ length: 150 }, (_, n) => id(n + 101)));
    const s = open([memStorage({ [SHORTLIST_KEY]: a }).storage, memStorage({ [SHORTLIST_KEY]: b }).storage]);
    expect(s.ids()).toHaveLength(MAX_SHORTLIST);
    expect(s.add(id(999))).toBe(false);
  });

  it("memory-only lists are not rolled back by a later read", () => {
    const local = memStorage({ [SHORTLIST_KEY]: JSON.stringify([id(1)]) });
    const s = open([unwritable(local), unwritable(memStorage())]);
    s.add(id(2));
    expect(s.scope()).toBe("page");
    const off = s.subscribe(() => undefined); // re-reads on first subscribe
    expect(s.ids()).toEqual([id(1), id(2)]);
    off();
  });
});

describe("authoritative fallback tier", () => {
  const AUTH = `${SHORTLIST_KEY}:authoritative`;
  const unwritable = (m: ReturnType<typeof memStorage>): StorageLike => ({
    getItem: m.storage.getItem,
    setItem: () => {
      throw new Error("quota");
    },
  });
  const withRemove = (m: ReturnType<typeof memStorage>): StorageLike => ({ ...m.storage, removeItem: (k) => void m.data.delete(k) });
  const mk = (local: StorageLike, session: StorageLike, events = bus()) =>
    createShortlistStore({ storages: [() => local, () => session], events });
  const stale = (...n: number[]) => memStorage({ [SHORTLIST_KEY]: JSON.stringify(n.map(id)) });

  it("a removal made while localStorage is unwritable persists to the next page", () => {
    const local = stale(1, 2);
    const session = memStorage();
    const a = mk(unwritable(local), withRemove(session));
    a.remove(id(1));
    expect(a.ids()).toEqual([id(2)]);
    expect(session.data.get(AUTH)).toBe("1");
    expect(mk(unwritable(local), withRemove(session)).ids()).toEqual([id(2)]);
  });

  it("Clear persists, and a reorder persists", () => {
    const local = stale(1, 2, 3);
    const session = memStorage();
    const a = mk(unwritable(local), withRemove(session));
    a.move(id(3), "up");
    expect(mk(unwritable(local), withRemove(session)).ids()).toEqual([id(1), id(3), id(2)]);
    a.clear();
    expect(mk(unwritable(local), withRemove(session)).ids()).toEqual([]);
  });

  it("the cap applies to the authoritative tier only, so the newest save survives", () => {
    const full = Array.from({ length: MAX_SHORTLIST }, (_, n) => n + 1);
    const local = stale(...full);
    const session = memStorage();
    const a = mk(unwritable(local), withRemove(session));
    a.remove(id(1));
    expect(a.add(id(999))).toBe(true);
    const next = mk(unwritable(local), withRemove(session)).ids();
    expect(next).toHaveLength(MAX_SHORTLIST);
    expect(next).toContain(id(999));
    expect(next).not.toContain(id(1));
  });

  it("recovery: when localStorage is writable again the next commit migrates and removes the marker and the session list", () => {
    const local = stale(1, 2);
    const session = memStorage();
    let writable = false;
    const flaky: StorageLike = {
      getItem: local.storage.getItem,
      setItem: (k, v) => {
        if (!writable) throw new Error("quota");
        local.storage.setItem(k, v);
      },
    };
    const a = mk(flaky, withRemove(session));
    a.remove(id(1));
    expect(session.data.has(AUTH)).toBe(true);
    writable = true;
    a.add(id(3));
    expect(JSON.parse(local.data.get(SHORTLIST_KEY)!)).toEqual([id(2), id(3)]);
    expect(session.data.has(SHORTLIST_KEY)).toBe(false);
    expect(session.data.has(AUTH)).toBe(false);
    expect(a.limited()).toBe(true); // it did land in a fallback once; the notice was owed
    expect(mk(flaky, withRemove(session)).ids()).toEqual([id(2), id(3)]);
  });

  it("without the marker the merge rules still apply", () => {
    const local = stale(3, 1);
    const session = memStorage({ [SHORTLIST_KEY]: JSON.stringify([id(1), id(2)]) });
    expect(mk(local.storage, session.storage).ids()).toEqual([id(3), id(1), id(2)]);
  });

  it("a failing marker write falls back to memory only, without throwing, and is not rolled back", () => {
    const local = stale(1, 2);
    const sessionData = new Map<string, string>();
    const session: StorageLike = {
      getItem: (k) => sessionData.get(k) ?? null,
      setItem: (k, v) => {
        if (k === AUTH) throw new Error("quota");
        sessionData.set(k, v);
      },
      removeItem: (k) => void sessionData.delete(k),
    };
    const a = mk(unwritable(local), session);
    expect(() => a.remove(id(1))).not.toThrow();
    expect(a.ids()).toEqual([id(2)]);
    expect(a.scope()).toBe("page");
    expect(sessionData.has(SHORTLIST_KEY)).toBe(false); // no half-written, unmarked copy left to be merged
    const off = a.subscribe(() => undefined);
    expect(a.ids()).toEqual([id(2)]);
    off();
  });

  it("a storage event in a session-landed tab does not union the stale localStorage copy back in", () => {
    const local = stale(1, 2);
    const session = memStorage();
    const events = bus();
    const a = mk(unwritable(local), withRemove(session), events);
    a.remove(id(1));
    const fn = vi.fn();
    a.subscribe(fn);
    events.fire(SHORTLIST_KEY);
    expect(a.ids()).toEqual([id(2)]);
    expect(fn).not.toHaveBeenCalled();
  });
});
