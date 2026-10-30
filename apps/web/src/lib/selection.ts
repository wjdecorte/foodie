/*
 * The selected restaurant (React state only, never in the URL). `pan` counts "Show on map"
 * requests so the map pans again even when the same restaurant is chosen twice.
 */
export interface Selection {
  id: string | null;
  pan: number;
}

export type SelectionAction =
  | { type: "toggle"; id: string } // marker click: select, or clear on a second click
  | { type: "show"; id: string } // "Show on map": select and pan
  | { type: "clear" };

export const INITIAL_SELECTION: Selection = { id: null, pan: 0 };

export function selectionReducer(s: Selection, a: SelectionAction): Selection {
  switch (a.type) {
    case "toggle":
      return { ...s, id: s.id === a.id ? null : a.id };
    case "show":
      return { id: a.id, pan: s.pan + 1 };
    case "clear":
      return s.id === null ? s : { ...s, id: null };
  }
}

/** A selection only counts while its restaurant is still listed. */
export function selectedIdIn(s: Selection, listedIds: readonly string[]): string | null {
  return s.id !== null && listedIds.includes(s.id) ? s.id : null;
}
