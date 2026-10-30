import { viewportMoved, type BoundsLiteral } from "@/lib/map";

/** After the app itself moves the view, idle events in this window are not user moves (they re-baseline). */
export const SETTLE_MS = 800;

/**
 * Tracks whether the USER has moved the map away from the view the app last set (fit, pan to a
 * restaurant, "Search this area"). Idle events within SETTLE_MS of an app-driven change adopt the new
 * view as the baseline; later idle events are compared against it (`viewportMoved`). A plain
 * external store (subscribe / getSnapshot) so React reads `moved` without effect-driven setState.
 */
export class ViewTracker {
  private baseline: BoundsLiteral | null = null;
  private quietUntil = 0;
  private movedFlag = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();
  /** The element carrying `data-view="settling|settled"` (the test hook that says when the window has passed). */
  private host: HTMLElement | null = null;
  attach(el: HTMLElement | null): void {
    this.host = el;
  }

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

  /** Call before the app moves or resizes the view. */
  programmatic(): void {
    this.quietUntil = Date.now() + SETTLE_MS;
    this.setMoved(false);
    if (this.host) this.host.dataset["view"] = "settling";
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.host) this.host.dataset["view"] = "settled";
    }, SETTLE_MS + 20);
  }

  /** A resize alone must not look like a user move, but keeps the current `moved` state. */
  resized(): void {
    const keep = this.movedFlag;
    this.programmatic();
    this.setMoved(keep);
  }

  /** The map went idle at `b`. */
  idle(b: BoundsLiteral): void {
    if (Date.now() < this.quietUntil || this.baseline === null) {
      this.baseline = b;
      return;
    }
    this.setMoved(viewportMoved(this.baseline, b));
  }

  /** Adopt `b` as the view the app set (Search this area). */
  adopt(b: BoundsLiteral): void {
    this.baseline = b;
    this.programmatic();
  }

  reset(): void {
    clearTimeout(this.timer);
    this.baseline = null;
    this.quietUntil = 0;
    this.setMoved(false);
  }
}
