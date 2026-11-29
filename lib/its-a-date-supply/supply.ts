import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, FRESH_MS, RateLimiter, SupplyCache } from "./cache";
import { dedupeEvents } from "./dedupe";
import { fetchFoursquare } from "./foursquare";
import { parseSupplyQuery } from "./input";
import { fetchSeatgeek } from "./seatgeek";
import { fetchTicketmaster } from "./ticketmaster";
import type { Env, FetchLike, SupplyItem, SupplyQuery, SupplyResponse } from "./types";

export const PROVIDER_TIMEOUT_MS = 4000;
export const MAX_ITEMS = 100;
export const EDGE_CACHE_CONTROL = "s-maxage=21600, stale-while-revalidate";
export const DEGRADED_CACHE_CONTROL = "s-maxage=300, stale-while-revalidate";

export interface SupplyDeps {
  fetch: FetchLike;
  env: Env;
  now: () => number;
  cache: SupplyCache<SupplyResponse>;
  limiter: RateLimiter;
  log: (line: string) => void;
  timeoutMs?: number;
}

export function cacheKey(query: SupplyQuery): string {
  return `${query.cell}|${query.from}|${query.to}|${query.kinds.join(",")}`;
}

function byStart(a: SupplyItem, b: SupplyItem): number {
  return (a.start ?? "").localeCompare(b.start ?? "") || a.name.localeCompare(b.name);
}

export async function buildSupply(query: SupplyQuery, deps: Pick<SupplyDeps, "fetch" | "env" | "now" | "timeoutMs">): Promise<SupplyResponse> {
  const ctx = { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? PROVIDER_TIMEOUT_MS };
  const [tm, sg, fsq] = await Promise.all([fetchTicketmaster(query, ctx), fetchSeatgeek(query, ctx), fetchFoursquare(query, ctx)]);
  const events = dedupeEvents(tm.items, sg.items).sort(byStart);
  return {
    v: 1,
    cell: query.cell,
    fetched: new Date(deps.now()).toISOString().replace(/\.\d{3}Z$/, "Z"),
    items: [...events, ...fsq.items].slice(0, MAX_ITEMS),
    sources: { ticketmaster: tm.status, seatgeek: sg.status, foursquare: fsq.status },
  };
}

function degraded(response: SupplyResponse): boolean {
  return Object.values(response.sources).some((status) => status === "timeout" || status === "error");
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", ...headers },
  });
}

/**
 * GET /api/its-a-date/supply. Logs carry only the outcome and per-source statuses:
 * never coordinates, the cell, the query string, the client address or provider URLs.
 */
export async function handleSupplyRequest(request: Request, deps: SupplyDeps): Promise<Response> {
  const retryAfter = deps.limiter.consume(trustedClientKey(request));
  if (retryAfter) {
    deps.log(JSON.stringify({ scope: "its-a-date-supply", event: "rate_limited" }));
    return json({ v: 1, error: "Too many requests." }, 429, { "cache-control": "no-store", "retry-after": String(retryAfter) });
  }

  const parsed = parseSupplyQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    deps.log(JSON.stringify({ scope: "its-a-date-supply", event: "bad_input" }));
    return json({ v: 1, error: parsed.error }, 400, { "cache-control": "no-store" });
  }

  const { value, cache } = await deps.cache.get(cacheKey(parsed.query), async () => {
    const response = await buildSupply(parsed.query, deps);
    return { value: response, ttl: degraded(response) ? DEGRADED_MS : FRESH_MS };
  });
  deps.log(JSON.stringify({ scope: "its-a-date-supply", event: "served", cache, sources: value.sources, items: value.items.length }));
  return json(value, 200, { "cache-control": degraded(value) ? DEGRADED_CACHE_CONTROL : EDGE_CACHE_CONTROL });
}
