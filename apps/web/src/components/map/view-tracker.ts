import { viewportMoved, type BoundsLiteral } from "@/lib/map";

/**
 * Tracks whether the USER has moved the map away from the view the app last set (fit, pan to a
 * restaurant). Causal, not clock-based:
 *
 *  - Before every app-driven camera call (`fitBounds`, `panTo`, `setCenter`, `setZoom`) the app calls
 *    `programmatic()`. The NEXT `idle` is then app-driven: it is adopted as the baseline, whenever it
 *    arrives (a real map fires it after animation and tile load, often > 1s later). Later idles are
 *    compared with that baseline (`viewportMoved`).
 *  - `dragstart`, and `zoom_changed` while no app-driven change is pending (wheel / pinch / zoom
 *    buttons), are definite user moves: `moved` becomes true at once, independent of idle timing, and
 *    any pending app-driven flag is dropped (the user took over).
 *
 * Known limit: an app call that changes nothing produces no idle, so its flag stays pending until the
 * next idle or user drag; a wheel/pinch zoom in that state is read as app-driven (a drag is not).
 *
 * A plain external store (subscribe / getSnapshot) so React reads `moved` without effect-driven setState.
 */
export class ViewTracker {
  private baseline: BoundsLiteral | null = null;
  private pending: "fit" | "resize" | null = null;
  private movedFlag = false;
  /** The user gestured since the app last framed the map: stays moved until the app frames it again. */
  private gestured = false;
  private readonly listeners = new Set<() => void>();

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getMoved = (): boolean => this.movedFlag;

  private setMoved(v: boolean): void {
    if (this.movedFlag === v) return;
    this.movedFlag = v;
    for (const l of this.listeners) l();
  }

  /** Call right before the app moves the camera on purpose; the map is no longer "user moved". */
  programmatic(): void {
    this.pending = "fit";
    this.gestured = false;
    this.setMoved(false);
  }

  /** The pane was resized: the resulting idle is app-driven but must not forget a user move. */
  resized(): void {
    if (this.pending === null) this.pending = "resize";
  }

  /** `dragstart` (or any other unmistakable user gesture). */
  userGesture(): void {
    this.pending = null;
    this.gestured = true;
    this.setMoved(true);
  }

  /** `zoom_changed`: the user's unless the app caused it. */
  zoomChanged(): void {
    if (this.pending === null) this.userGesture();
  }

  /** The map went idle at `b`. */
  idle(b: BoundsLiteral): void {
    const p = this.pending;
    this.pending = null;
    if (p === "fit") {
      this.baseline = b;
      this.setMoved(false);
      return;
    }
    if (p === "resize") {
      if (!this.movedFlag) this.baseline = b; // keep the user's baseline when they have moved the map
      return;
    }
    if (this.gestured) return; // a late idle must not undo a definite user move
    if (this.baseline === null) {
      this.baseline = b;
      return;
    }
    this.setMoved(viewportMoved(this.baseline, b)); // e.g. keyboard panning, which fires no dragstart
  }

  /** Adopt `b` as the view the app set ("Search this area": the user's box becomes the baseline). */
  adopt(b: BoundsLiteral): void {
    this.baseline = b;
    this.pending = null;
    this.gestured = false;
    this.setMoved(false);
  }

  reset(): void {
    this.baseline = null;
    this.pending = null;
    this.gestured = false;
    this.setMoved(false);
  }
}
