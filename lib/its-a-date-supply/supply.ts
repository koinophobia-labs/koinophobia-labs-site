import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, FRESH_MS, RateLimiter, SupplyCache } from "./cache";
import type { PhotoQuery, PhotoResult } from "./commons";
import { dedupeEvents } from "./dedupe";
import { fetchFoursquare } from "./foursquare";
import { sharedHoursOverrides, type HoursOverrides } from "./hours-overrides";
import { parseSupplyQuery } from "./input";
import { lastCallFor, lateStartOf, lateVerdict, parseLateParams, stateFor } from "./last-call";
import { fetchSeatgeek } from "./seatgeek";
import type { FoursquareSpend } from "./spend";
import { fetchTicketmaster } from "./ticketmaster";
import type { Env, FetchLike, ProviderErrorDetail, SupplyItem, SupplyQuery, SupplyResponse } from "./types";

export const PROVIDER_TIMEOUT_MS = 4000;
export const MAX_ITEMS = 100;
export const EDGE_CACHE_CONTROL = "s-maxage=21600, stale-while-revalidate";
export const DEGRADED_CACHE_CONTROL = "s-maxage=300, stale-while-revalidate";
/**
 * Foursquare's Usage Guidelines allow caching only ids (fsq_id) on a self-service account, so a
 * response that carries any Foursquare venue is never kept at the edge (WO-0366).
 */
export const NO_STORE = "no-store";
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
  /** The monthly Foursquare cap (WO-0367). Defaults to the instance-wide gate. */
  spend?: FoursquareSpend;
  /** Build 21: researched hours and flags (defaults to ./hours-overrides.json). */
  overrides?: HoursOverrides;
}

/**
 * Build 21 (FIXES-BUILD-21 item 3, WO-0370): the late pools on the shelf. Food (dinner, dessert),
 * drinks, games (play) and arts (culture) venues are the kinds a late plan can lead with.
 */
export const LATE_VENUE_KINDS: ReadonlySet<SupplyItem["kind"]> = new Set(["food", "drinks", "games", "arts"]);

/**
 * Build 21 on /supply: a Foursquare venue whose override says permanently closed or members-only drops
 * at every hour. With a `start` and `tz` from 22:30 to 5 am, a venue of a late kind stays only with
 * researched hours that keep it open long enough (the /leads rules); events, which have their own
 * start times, and the other kinds are untouched. Without a start, only the flags apply (build 20).
 */
export function applyLateRules(
  items: SupplyItem[], late: { start: string | null; tz: string | null }, nowMs: number, overrides: HoursOverrides,
): { items: SupplyItem[]; blocked: number; unverified: number } {
  const at = lateStartOf(late, nowMs);
  let blocked = 0;
  let unverified = 0;
  const kept = items.filter((item) => {
    if (item.type !== "venue" || item.src !== "foursquare") return true;
    const override = overrides.find(item.name, item.lat, item.lng);
    const start = LATE_VENUE_KINDS.has(item.kind) ? at : null;
    const point = item.lat !== null && item.lng !== null ? { lat: item.lat, lng: item.lng } : null;
    const lastCall = lastCallFor(stateFor(null, point, late.tz));
    const verdict = lateVerdict(override, start, item.kind === "food" ? "dinner" : "drinks", lastCall);
    if (verdict === "blocked") blocked += 1;
    if (verdict === "unverified") unverified += 1;
    return verdict === null;
  });
  return { items: kept, blocked, unverified };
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
    // A Foursquare venue's photo is cached under its id only, never its name or point (WO-0366).
    const query: PhotoQuery = { lat: item.lat, lng: item.lng, name: item.name, kind: item.kind, area: item.area, ...(item.src === "foursquare" ? { cacheId: item.id } : {}) };
    const hit = photos.cached(query);
    if (!hit || !hit.fresh) pending.push(query);
    if (!hit?.value.img) return item;
    matched += 1;
    return { ...item, img: hit.value.img, imgCredit: hit.value.imgCredit };
  });
  return { items: out, pending, matched };
}

/**
 * Ticketmaster and SeatGeek only: the part of a response that may be cached (6 h). Foursquare is
 * fetched fresh on every request (`withFoursquare`) and never stored, because its terms allow
 * caching only ids. The cached value's `foursquare` status is a placeholder.
 */
export async function buildEvents(query: SupplyQuery, deps: Pick<SupplyDeps, "fetch" | "env" | "now" | "timeoutMs">): Promise<SupplyResponse> {
  const ctx = { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? PROVIDER_TIMEOUT_MS };
  const [tm, sg] = await Promise.all([fetchTicketmaster(query, ctx), fetchSeatgeek(query, ctx)]);
  return {
    v: 1,
    cell: query.cell,
    fetched: new Date(deps.now()).toISOString().replace(/\.\d{3}Z$/, "Z"),
    items: dedupeEvents(tm.items, sg.items).sort(byStart),
    sources: { ticketmaster: tm.status, seatgeek: sg.status, foursquare: "no_key" },
  };
}

/** Adds this request's fresh Foursquare venues to the (possibly cached) events. */
export async function withFoursquare(
  events: SupplyResponse, query: SupplyQuery, deps: Pick<SupplyDeps, "fetch" | "env" | "timeoutMs" | "spend">, onError?: (error: ProviderErrorDetail) => void,
  onBudget?: () => void,
): Promise<SupplyResponse> {
  const fsq = await fetchFoursquare(query, { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? PROVIDER_TIMEOUT_MS, spend: deps.spend });
  if (fsq.error && onError) onError(fsq.error);
  if (fsq.budget && onBudget) onBudget();
  return {
    ...events,
    items: [...events.items, ...fsq.items].slice(0, MAX_ITEMS),
    sources: { ...events.sources, foursquare: fsq.status },
  };
}

export async function buildSupply(query: SupplyQuery, deps: Pick<SupplyDeps, "fetch" | "env" | "now" | "timeoutMs" | "spend">): Promise<SupplyResponse> {
  return withFoursquare(await buildEvents(query, deps), query, deps);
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

  const params = new URL(request.url).searchParams;
  const parsed = parseSupplyQuery(params);
  // Build 21: optional start and tz (local), as on /leads.
  const late = parseLateParams(params);
  if (!parsed.ok || !late.ok) {
    deps.log(JSON.stringify({ scope: "its-a-date-supply", event: "bad_input" }));
    return json({ v: 1, error: !parsed.ok ? parsed.error : !late.ok ? late.error : "" }, 400, { "cache-control": "no-store" });
  }

  // Only the Ticketmaster and SeatGeek part is cached; Foursquare runs alongside it, uncached.
  let foursquareError: ProviderErrorDetail | null = null;
  let foursquareBudget = false;
  const [{ value: events, cache }, fresh] = await Promise.all([
    deps.cache.get(cacheKey(parsed.query), async () => {
      const response = await buildEvents(parsed.query, deps);
      return { value: response, ttl: degraded(response) ? DEGRADED_MS : FRESH_MS };
    }),
    withFoursquare({ v: 1, cell: parsed.query.cell, fetched: "", items: [], sources: { ticketmaster: "ok", seatgeek: "ok", foursquare: "no_key" } }, parsed.query, deps,
      (error) => { foursquareError = error; }, () => { foursquareBudget = true; }),
  ]);
  const lateRules = applyLateRules(fresh.items, late, deps.now(), deps.overrides ?? sharedHoursOverrides);
  const value: SupplyResponse = {
    ...events,
    items: [...events.items, ...lateRules.items].slice(0, MAX_ITEMS),
    sources: { ...events.sources, foursquare: fresh.sources.foursquare },
  };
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
  deps.log(JSON.stringify({
    scope: "its-a-date-supply", event: "served", cache, sources: value.sources, items: value.items.length, photosPending: pending,
    ...(lateRules.blocked || lateRules.unverified ? { dropped: { blocked: lateRules.blocked, unverified_late: lateRules.unverified } } : {}),
    ...(foursquareError ? { foursquareError } : {}),
    ...(foursquareBudget ? { foursquareBudget } : {}),
  }));
  // Foursquare venues are never kept at the edge. Otherwise, while photos are still filling, keep
  // the edge copy short so the next request picks them up.
  if (value.items.some((item) => item.src === "foursquare")) return json(body, 200, { "cache-control": NO_STORE });
  const short = degraded(value) || pending > 0;
  return json(body, 200, { "cache-control": short ? DEGRADED_CACHE_CONTROL : EDGE_CACHE_CONTROL });
}
