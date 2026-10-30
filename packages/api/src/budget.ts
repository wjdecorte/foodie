export type BudgetProvider = "google";

export interface Budget {
  /** All-or-nothing: returns false and consumes nothing if n exceeds what is left today. */
  tryConsume(provider: BudgetProvider, n: number): boolean;
  remaining(provider: BudgetProvider): number;
}

export interface MemoryBudgetOptions {
  daily: { google: number };
  now?: () => Date;
}

/**
 * In-memory daily budget, reset at the UTC day boundary. Per-instance only: with several
 * serverless instances each has its own counter; a shared store is deferred to the deploy task.
 */
export function createMemoryBudget(opts: MemoryBudgetOptions): Budget {
  const now = opts.now ?? (() => new Date());
  let day = now().toISOString().slice(0, 10);
  const used: Record<BudgetProvider, number> = { google: 0 };
  const roll = (): void => {
    const today = now().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      used.google = 0;
    }
  };
  return {
    remaining(provider) {
      roll();
      return Math.max(0, opts.daily[provider] - used[provider]);
    },
    tryConsume(provider, n) {
      roll();
      if (!Number.isInteger(n) || n < 0) return false;
      if (n > opts.daily[provider] - used[provider]) return false;
      used[provider] += n;
      return true;
    },
  };
}
