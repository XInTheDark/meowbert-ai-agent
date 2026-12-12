// The time one search may take, measured on the monotonic clock so a wall-clock change
// cannot stretch or cut it.
export interface SearchDeadline {
  remainingMs(): number;
  expired(): boolean;
}

export function createSearchDeadline(budgetMs: number, now: () => number = () => performance.now()): SearchDeadline {
  const endsAt = now() + budgetMs;
  return {
    remainingMs: () => Math.max(0, endsAt - now()),
    expired: () => now() >= endsAt
  };
}

// A deadline that ends after the given share of the time left, for one phase of a search.
export function shareOfDeadline(deadline: SearchDeadline, share: number, now: () => number = () => performance.now()): SearchDeadline {
  return createSearchDeadline(deadline.remainingMs() * share, now);
}

export const UNLIMITED_SEARCH_DEADLINE: SearchDeadline = {
  remainingMs: () => Number.POSITIVE_INFINITY,
  expired: () => false
};
