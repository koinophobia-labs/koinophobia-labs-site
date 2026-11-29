import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, RateLimiter, SupplyCache } from "./cache";
import { findCommonsPhoto, type PhotoOutcome, type PhotoQuery, type PhotoResult } from "./commons";
import { SUPPLY_KINDS, type FetchLike, type SupplyKind } from "./types";

/**
 * GET /api/its-a-date/photo?lat=41.91&lng=-87.68&name=Lantern%20Arcade&kind=games
 * Plan stops (MapKit / OSM places that aren't on the shelf) ask for a free Commons photo.
 * The point is the venue's own public location, rounded to 4 decimals; nothing about the user.
 */
export const PHOTO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const PHOTO_CACHE_CONTROL = "s-maxage=604800, stale-while-revalidate";
export const PHOTO_DEGRADED_CACHE_CONTROL = "s-maxage=300, stale-while-revalidate";
export const MAX_NAME_LENGTH = 80;
const NUMBER_RE = /^-?\d{1,3}(\.\d+)?$/;

/** Rounds to 4 decimals (about 11 m) and never returns -0. */
export function round4(value: number): number {
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Whitespace collapsed, at most 80 characters. */
export function cleanName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH).trim();
}

export type PhotoParse = { ok: true; query: PhotoQuery } | { ok: false; error: string };

export function parsePhotoQuery(params: URLSearchParams): PhotoParse {
  const latRaw = params.get("lat")?.trim() ?? "";
  const lngRaw = params.get("lng")?.trim() ?? "";
  if (!NUMBER_RE.test(latRaw) || !NUMBER_RE.test(lngRaw)) return { ok: false, error: "lat and lng must be decimal numbers." };
  const lat = round4(Number(latRaw));
  const lng = round4(Number(lngRaw));
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) return { ok: false, error: "lat or lng is out of range." };
  const name = cleanName(params.get("name") ?? "");
  if (!name) return { ok: false, error: "name is required." };
  const kindRaw = params.get("kind")?.trim().toLowerCase() || null;
  if (kindRaw && !(SUPPLY_KINDS as readonly string[]).includes(kindRaw)) return { ok: false, error: "kind is not a known category." };
  return { ok: true, query: { lat, lng, name, kind: (kindRaw as SupplyKind | null) } };
}

/** Cached per (name, rounded point). Kind changes the rules, so it is part of the key too. */
export function photoKey(query: PhotoQuery): string {
  return `${query.name.toLowerCase()}|${round4(query.lat).toFixed(4)},${round4(query.lng).toFixed(4)}|${query.kind ?? ""}`;
}

export type PhotoFinder = (query: PhotoQuery) => Promise<PhotoOutcome & { cache: "hit" | "stale" | "miss" }>;

/** A finder backed by the in-memory cache: 7 days for answers (match or not), 5 minutes for failures. */
export function cachedPhotoFinder(opts: { fetch: FetchLike; cache: SupplyCache<PhotoOutcome>; timeoutMs?: number }): PhotoFinder {
  return async (query) => {
    const { value, cache } = await opts.cache.get(photoKey(query), async () => {
      const outcome = await findCommonsPhoto(query, { fetch: opts.fetch, timeoutMs: opts.timeoutMs });
      return { value: outcome, ttl: outcome.status === "ok" ? PHOTO_TTL_MS : DEGRADED_MS };
    });
    return { ...value, cache };
  };
}

export interface PhotoDeps {
  find: PhotoFinder;
  limiter: RateLimiter;
  log: (line: string) => void;
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", ...headers },
  });
}

/** Logs carry only the outcome: never coordinates, names, the query string or the client address. */
export async function handlePhotoRequest(request: Request, deps: PhotoDeps): Promise<Response> {
  const retryAfter = deps.limiter.consume(trustedClientKey(request));
  if (retryAfter) {
    deps.log(JSON.stringify({ scope: "its-a-date-photo", event: "rate_limited" }));
    return json({ error: "Too many requests." }, 429, { "cache-control": "no-store", "retry-after": String(retryAfter) });
  }
  const parsed = parsePhotoQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    deps.log(JSON.stringify({ scope: "its-a-date-photo", event: "bad_input" }));
    return json({ error: parsed.error }, 400, { "cache-control": "no-store" });
  }
  const outcome = await deps.find(parsed.query);
  const body: PhotoResult = { img: outcome.img, imgCredit: outcome.imgCredit };
  deps.log(JSON.stringify({ scope: "its-a-date-photo", event: "served", cache: outcome.cache, status: outcome.status, matched: !!outcome.img }));
  return json(body, 200, { "cache-control": outcome.status === "ok" ? PHOTO_CACHE_CONTROL : PHOTO_DEGRADED_CACHE_CONTROL });
}
