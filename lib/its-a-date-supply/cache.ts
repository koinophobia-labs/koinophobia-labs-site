/**
 * Small per-instance caches. The edge cache (Cache-Control) does most of the work; these
 * cover cache misses that land on a warm function and keep providers far under their limits.
 */

export const FRESH_MS = 6 * 60 * 60 * 1000;
/** Degraded responses (a provider timed out or failed) are kept only briefly so they recover. */
export const DEGRADED_MS = 5 * 60 * 1000;
/** Ticketmaster allows caching only "for reasonable periods": never serve anything older than a day. */
export const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;

interface Entry<T> { value: T; storedAt: number; ttl: number }

export class SupplyCache<T> {
  private entries = new Map<string, Entry<T>>();
  private inflight = new Map<string, Promise<T>>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Returns a fresh value, or a stale one (under a day old) while a refresh runs in the
   * background, or waits for a load. Concurrent loads for one key share a single request.
   */
  async get(key: string, load: () => Promise<{ value: T; ttl: number }>): Promise<{ value: T; cache: "hit" | "stale" | "miss" }> {
    const entry = this.entries.get(key);
    const age = entry ? this.now() - entry.storedAt : Infinity;
    if (entry && age < entry.ttl) return { value: entry.value, cache: "hit" };
    if (entry && age < MAX_STALE_MS) {
      this.refresh(key, load).catch(() => { /* keep serving the stale value */ });
      return { value: entry.value, cache: "stale" };
    }
    if (entry) this.entries.delete(key);
    return { value: await this.refresh(key, load), cache: "miss" };
  }

  /** Reads without loading: the value and whether it is still fresh, or undefined on a miss. */
  peek(key: string): { value: T; fresh: boolean } | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    const age = this.now() - entry.storedAt;
    if (age < entry.ttl) return { value: entry.value, fresh: true };
    return age < MAX_STALE_MS ? { value: entry.value, fresh: false } : undefined;
  }

  /** Stores a value directly (callers that cache only some answers, such as non-matches). */
  set(key: string, value: T, ttl: number) {
    this.entries.delete(key);
    this.entries.set(key, { value, storedAt: this.now(), ttl });
    while (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value as string);
  }

  /** Number of stored entries (for tests and the cache inventory). */
  get size() { return this.entries.size; }

  /** Every stored value, for tests that check what is kept. */
  values(): T[] { return [...this.entries.values()].map((e) => e.value); }

  private refresh(key: string, load: () => Promise<{ value: T; ttl: number }>): Promise<T> {
    const running = this.inflight.get(key);
    if (running) return running;
    const promise = load()
      .then(({ value, ttl }) => {
        this.entries.delete(key);
        this.entries.set(key, { value, storedAt: this.now(), ttl });
        while (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value as string);
        return value;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }

  clear() { this.entries.clear(); this.inflight.clear(); }
}

export const RATE_LIMIT = 60;
export const RATE_WINDOW_MS = 60 * 1000;

/** Fixed-window per-client counter. Keys are client addresses and are never logged. */
export class RateLimiter {
  private windows = new Map<string, { start: number; count: number }>();

  constructor(private readonly limit = RATE_LIMIT, private readonly windowMs = RATE_WINDOW_MS, private readonly now: () => number = Date.now) {}

  /** Returns 0 when allowed, otherwise the seconds until the window resets. */
  consume(key: string): number {
    const now = this.now();
    if (this.windows.size > 10_000) {
      for (const [k, w] of this.windows) if (now - w.start >= this.windowMs) this.windows.delete(k);
    }
    const current = this.windows.get(key);
    if (!current || now - current.start >= this.windowMs) {
      this.windows.set(key, { start: now, count: 1 });
      return 0;
    }
    current.count += 1;
    if (current.count <= this.limit) return 0;
    return Math.max(1, Math.ceil((current.start + this.windowMs - now) / 1000));
  }

  clear() { this.windows.clear(); }
}
