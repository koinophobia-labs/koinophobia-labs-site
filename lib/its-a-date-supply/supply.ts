import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, FRESH_MS, RateLimiter, SupplyCache } from "./cache";
import type { PhotoQuery, PhotoResult } from "./commons";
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
/**
 * Free Commons photos for venues without an image: up to 20 per response, so every venue tile
 * is covered (with 8, tiles further down, like The Berghoff, were never looked up).
 */
export const MAX_PHOTO_LOOKUPS = 20;

/**
 * Photos stay off the supply path: the response carries cached photos only, and a miss starts
 * a background fill (6 s per place) that warms the 7-day photo cache for the next request.
 */
export interface SupplyPhotos {
  cached(query: PhotoQuery): { value: PhotoResult; fresh: boolean } | undefined;
  warm(queries: PhotoQuery[]): Promise<void>;
}

export interface SupplyDeps {
  fetch: FetchLike;
  env: Env;
  now: () => number;
  cache: SupplyCache<SupplyResponse>;
  limiter: RateLimiter;
  log: (line: string) => void;
  timeoutMs?: number;
  /** Cached Commons photos. Without it, venues keep `img: null`. */
  photos?: SupplyPhotos;
  /** Runs work after the response is sent (Next's `after`, i.e. waitUntil on Vercel). */
  defer?: (task: () => Promise<unknown>) => void;
}

export function cacheKey(query: SupplyQuery): string {
  return `${query.cell}|${query.from}|${query.to}|${query.kinds.join(",")}`;
}

function byStart(a: SupplyItem, b: SupplyItem): number {
  return (a.start ?? "").localeCompare(b.start ?? "") || a.name.localeCompare(b.name);
}

/**
 * Order of `img` (SUPPLY-API.md): the event's own image, then a strictly matched Commons photo,
 * then null (the apps show the painting). Reads the photo cache only and never calls Commons;
 * returns a copy of the items plus the places (up to 8) that still need a lookup.
 */
export function attachPhotos(items: SupplyItem[], photos: SupplyPhotos): { items: SupplyItem[]; pending: PhotoQuery[]; matched: number } {
  const pending: PhotoQuery[] = [];
  let candidates = 0;
  let matched = 0;
  const out = items.map((item) => {
    if (item.type !== "venue" || item.img || item.lat === null || item.lng === null || candidates >= MAX_PHOTO_LOOKUPS) return item;
    candidates += 1;
    const query: PhotoQuery = { lat: item.lat, lng: item.lng, name: item.name, kind: item.kind, area: item.area };
    const hit = photos.cached(query);
    if (!hit || !hit.fresh) pending.push(query);
    if (!hit?.value.img) return item;
    matched += 1;
    return { ...item, img: hit.value.img, imgCredit: hit.value.imgCredit };
  });
  return { items: out, pending, matched };
}

export async function buildSupply(query: SupplyQuery, deps: Pick<SupplyDeps, "fetch" | "env" | "now" | "timeoutMs">): Promise<SupplyResponse> {
  const ctx = { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? PROVIDER_TIMEOUT_MS };
  const [tm, sg, fsq] = await Promise.all([fetchTicketmaster(query, ctx), fetchSeatgeek(query, ctx), fetchFoursquare(query, ctx)]);
  const events = dedupeEvents(tm.items, sg.items).sort(byStart);
  const items = [...events, ...fsq.items].slice(0, MAX_ITEMS);
  return {
    v: 1,
    cell: query.cell,
    fetched: new Date(deps.now()).toISOString().replace(/\.\d{3}Z$/, "Z"),
    items,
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
  let body = value;
  let pending = 0;
  if (deps.photos) {
    const photos = deps.photos;
    const attached = attachPhotos(value.items, photos);
    body = { ...value, items: attached.items };
    pending = attached.pending.length;
    if (pending) {
      const fill = () => photos.warm(attached.pending);
      if (deps.defer) deps.defer(fill);
      else void fill().catch(() => { /* background fill never fails the response */ });
    }
  }
  deps.log(JSON.stringify({ scope: "its-a-date-supply", event: "served", cache, sources: value.sources, items: value.items.length, photosPending: pending }));
  // While photos are still filling, keep the edge copy short so the next request picks them up.
  const short = degraded(value) || pending > 0;
  return json(body, 200, { "cache-control": short ? DEGRADED_CACHE_CONTROL : EDGE_CACHE_CONTROL });
}
