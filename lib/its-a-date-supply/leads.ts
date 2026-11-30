import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, FRESH_MS, RateLimiter, SupplyCache } from "./cache";
import { FSQ_V7, isBarCategory, isDaytimeOnly, isFoodCategory, isLateFriendly } from "./daypart";
import { FSQ, KIND_CATEGORY_IDS, categoryRefs, judgeFoursquarePlace } from "./date-worthy";
import { FOURSQUARE_API_VERSION, FOURSQUARE_ATTR, FOURSQUARE_ENDPOINT, mapFoursquarePlace, placeNameKey } from "./foursquare";
import {
  HoursCache, MIN_OPEN_AFTER_START, PremiumMeter, isLateStart, isTimeZone, minutesOpenAfter, parseFoursquareHours,
  placeIdOf, premiumCap, resolveStart, type HoursInterval,
} from "./hours";
import { arr, getJson, obj, statusOf, type Json } from "./http";
import { cellOf, round2 } from "./input";
import type { Env, FetchLike, SourceStatus } from "./types";
import { classifyPlace, type DateWorthy, type TableService } from "./verify";

/**
 * GET /api/its-a-date/leads?lat=39.75&lng=-104.99&kind=dinner|drinks&daypart=evening
 * (date-planner playtest/FIXES-BUILD-12.md S3, shared/SUPPLY-API.md "Leads").
 *
 * The candidate pool for food and drinks leads in cities without curated spots: up to 15
 * Foursquare places near the point that already pass the rules. Dinner uses the shelf's
 * sit-down rule (the /verify rules with tableService "yes"); drinks uses the shelf's bar filter
 * and must also be `keep` or `second` under /verify. The point is rounded to 2 decimals (about
 * 1 km, the supply cell), and nothing about the user is sent or logged.
 *
 * v7 (FIXES-BUILD-15 items 2 and 3): `daypart=evening|late` drops daytime-only places (breakfast,
 * bagel, brunch, bakery, juice bar, café-only, and diners that don't say late-night or 24-hour),
 * and `daypart=late` ranks late-friendly places first (restaurant plus bar, gastropub, pizza,
 * izakaya, late-night diner, cocktail bar with food).
 *
 * Hours (FIXES-BUILD-16 A1): for `daypart=evening|late` the proxy also gets Foursquare's Premium
 * `hours` field, cached per place for 7 days, and every item carries `hours`, `openUntil` and
 * `hoursUnknown`. With an optional `start` (local HH:MM) and `tz`, a place closed at the start or
 * closing within 60 minutes of it drops, and from 10:30 pm a place with unknown hours stays only
 * when it is a bar or late-friendly. Morning and afternoon never request hours (cost guard).
 */
export const LEADS_KINDS = ["dinner", "drinks"] as const;
export type LeadsKind = (typeof LEADS_KINDS)[number];
/** The catalogue's dayparts (shared/catalogue.json kinds[].dayparts). */
export const LEADS_DAYPARTS = ["morning", "afternoon", "evening", "late"] as const;
export type LeadsDaypart = (typeof LEADS_DAYPARTS)[number];

export const MAX_LEADS = 15;
/** Foursquare's maximum page: only part of it survives the rules. */
export const LEADS_FETCH_LIMIT = 50;
export const LEADS_RADIUS_METERS = 2000;
export const LEADS_TIMEOUT_MS = 4000;
export const LEADS_CACHE_CONTROL = "s-maxage=21600, stale-while-revalidate";
export const LEADS_DEGRADED_CACHE_CONTROL = "s-maxage=300, stale-while-revalidate";
/** A response filtered for a start time depends on today's weekday, so the edge keeps it briefly. */
export const LEADS_TIMED_CACHE_CONTROL = "s-maxage=300, stale-while-revalidate";
/** Places Pro fields only, as on the shelf, plus the distance. */
export const LEADS_FIELDS = "fsq_place_id,name,latitude,longitude,categories,chains,location,distance";
/**
 * The one Premium request: the same search with `hours` added, made only for evening and late,
 * and only when a candidate's hours aren't already cached. `hours_popular` is Premium as well and
 * is never requested.
 */
export const LEADS_HOURS_FIELDS = `${LEADS_FIELDS},hours`;

export interface LeadsQuery {
  lat: number;
  lng: number;
  cell: string;
  kind: LeadsKind;
  daypart: LeadsDaypart | null;
  /** The plan's local start, "HH:MM" (optional; needs `tz`). */
  start: string | null;
  /** The IANA time zone of `start`, such as "America/New_York". */
  tz: string | null;
}
export type LeadsParse = { ok: true; query: LeadsQuery } | { ok: false; error: string };
const NUMBER_RE = /^-?\d{1,3}(\.\d+)?$/;
const START_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseLeadsQuery(params: URLSearchParams): LeadsParse {
  const latRaw = params.get("lat")?.trim() ?? "";
  const lngRaw = params.get("lng")?.trim() ?? "";
  if (!NUMBER_RE.test(latRaw) || !NUMBER_RE.test(lngRaw)) return { ok: false, error: "lat and lng must be decimal numbers." };
  const lat = round2(Number(latRaw));
  const lng = round2(Number(lngRaw));
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) return { ok: false, error: "lat or lng is out of range." };
  const kind = params.get("kind")?.trim().toLowerCase() ?? "";
  if (!(LEADS_KINDS as readonly string[]).includes(kind)) return { ok: false, error: `kind must be one of: ${LEADS_KINDS.join(", ")}.` };
  const daypartRaw = params.get("daypart")?.trim().toLowerCase() || null;
  if (daypartRaw && !(LEADS_DAYPARTS as readonly string[]).includes(daypartRaw)) {
    return { ok: false, error: `daypart must be one of: ${LEADS_DAYPARTS.join(", ")}.` };
  }
  const start = params.get("start")?.trim() || null;
  if (start && !START_RE.test(start)) return { ok: false, error: "start must be a local time (HH:MM, 24-hour)." };
  const tz = params.get("tz")?.trim() || null;
  if (tz && (tz.length > 64 || !isTimeZone(tz))) return { ok: false, error: "tz must be an IANA time zone, such as America/Chicago." };
  if (start && !tz) return { ok: false, error: "start needs tz." };
  return {
    ok: true,
    query: { lat, lng, cell: cellOf(lat, lng), kind: kind as LeadsKind, daypart: daypartRaw as LeadsDaypart | null, start, tz: start ? tz : null },
  };
}

/** The pool is cached per (cell, kind, daypart) for 6 hours; `start` filters it per request. */
export function leadsKey(query: LeadsQuery): string {
  return `${query.cell}|${query.kind}|${query.daypart ?? ""}`;
}

/**
 * Search text by daypart. Foursquare hours are a Premium field, so the proxy can't check that a
 * place is open; the daypart only steers the search ("brunch" in the morning, "lunch" in the
 * afternoon). Evening and late dinner, and every drinks search, rely on the categories alone.
 */
export function leadsSearchText(query: Pick<LeadsQuery, "kind" | "daypart">): string | null {
  if (query.kind !== "dinner") return null;
  if (query.daypart === "morning") return "brunch";
  if (query.daypart === "afternoon") return "lunch";
  return null;
}

/** Late dinner also asks for the late-running kinds: diners, pizza and cocktail bars (judged below). */
export const LATE_DINNER_EXTRA_IDS = [FSQ.pizzeria, FSQ_V7.diner, FSQ.cocktailBar];

/** Evening and late: the dayparts after 4 pm, when daytime-only places never lead or follow. */
export const isAfterFour = (daypart: LeadsDaypart | null) => daypart === "evening" || daypart === "late";
/** Cost guard: only evening and late ever pay for hours. */
export const wantsHours = isAfterFour;

export function leadsCategoryIds(query: Pick<LeadsQuery, "kind" | "daypart">): string[] {
  if (query.kind === "drinks") return KIND_CATEGORY_IDS.drinks ?? [];
  const food = KIND_CATEGORY_IDS.food ?? [];
  return query.daypart === "late" ? [...food, ...LATE_DINNER_EXTRA_IDS] : food;
}

export function leadsUrl(query: Pick<LeadsQuery, "lat" | "lng" | "kind" | "daypart">, withHours = false): string {
  const params = new URLSearchParams({
    ll: `${query.lat.toFixed(2)},${query.lng.toFixed(2)}`,
    radius: String(LEADS_RADIUS_METERS),
    limit: String(LEADS_FETCH_LIMIT),
    fields: withHours ? LEADS_HOURS_FIELDS : LEADS_FIELDS,
    fsq_category_ids: leadsCategoryIds(query).join(","),
  });
  const text = leadsSearchText(query);
  if (text) params.set("query", text);
  return `${FOURSQUARE_ENDPOINT}?${params}`;
}

export interface Lead {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  /** The neighbourhood or locality when Foursquare knows it. */
  area: string | null;
  categories: string[];
  chain: boolean;
  chainName: string | null;
  dateWorthy: Extract<DateWorthy, "keep" | "second">;
  tableService: TableService;
  /** v7: runs late (restaurant plus bar, gastropub, pizza, izakaya, late-night diner, cocktail bar with food). */
  lateFriendly: boolean;
  /**
   * Weekly open intervals in the place's local time (day 1 = Monday … 7 = Sunday; `nextDay` when the
   * close is after midnight), or null when unknown. Only evening and late request hours.
   */
  hours: HoursInterval[] | null;
  /** Minutes the place stays open after the requested `start` (capped at 1440), or null (no start, or unknown hours). */
  openUntil: number | null;
  /** True when Foursquare has no hours for the place (or hours weren't requested: morning and afternoon). */
  hoursUnknown: boolean;
  url: string;
  attr: string;
}

export interface LeadsResponse {
  v: 1;
  cell: string;
  kind: LeadsKind;
  daypart: LeadsDaypart | null;
  /** The `start` and `tz` the items were filtered for, or null. */
  start: string | null;
  tz: string | null;
  fetched: string;
  items: Lead[];
  source: SourceStatus;
}

/**
 * A place that can lead, or null. Dinner: a sit-down category (tableService "yes") and `keep`
 * or `second`. Drinks: the shelf's bar filter, and `keep` or `second`. Adult venues and
 * non-venues are dropped by both (not-date-worthy.json v5).
 *
 * v7: evening and late drop daytime-only places. A dinner lead needs a food category (a cocktail
 * bar alone isn't dinner). Late dinner also takes a late-friendly place whose table service
 * Foursquare can't tell (an izakaya, a 24-hour diner), but never a counter (`tableService` `no`).
 * Late ranks late-friendly places first: tier 0 and 1 late-friendly, 2 and 3 the rest.
 */
export function judgeLead(place: Json, kind: LeadsKind, env: Env, daypart: LeadsDaypart | null = null): { lead: Lead; tier: number } | null {
  const verdict = classifyPlace(place);
  if (verdict.dateWorthy !== "keep" && verdict.dateWorthy !== "second") return null;
  const name = typeof place.name === "string" ? place.name : "";
  const refs = categoryRefs(place).filter((c) => c.id || c.name);
  if (isAfterFour(daypart) && isDaytimeOnly(name, refs)) return null;
  const lateFriendly = isLateFriendly(name, refs);
  if (kind === "dinner") {
    if (!refs.some(isFoodCategory)) return null;
    const lateUnknown = daypart === "late" && lateFriendly && verdict.tableService === "unknown";
    if (verdict.tableService !== "yes" && !lateUnknown) return null;
  }
  if (kind === "drinks" && !judgeFoursquarePlace(place).keep) return null;
  const item = mapFoursquarePlace(place, kind === "dinner" ? "food" : "drinks", env);
  if (!item) return null;
  return {
    tier: (daypart === "late" && !lateFriendly ? 2 : 0) + (verdict.dateWorthy === "keep" ? 0 : 1),
    lead: {
      id: item.id,
      name: item.name,
      lat: item.lat,
      lng: item.lng,
      area: item.area,
      categories: verdict.categories,
      chain: verdict.chain,
      chainName: verdict.chainName,
      dateWorthy: verdict.dateWorthy,
      tableService: verdict.tableService,
      lateFriendly,
      hours: null,
      openUntil: null,
      hoursUnknown: true,
      url: item.url,
      attr: FOURSQUARE_ATTR,
    },
  };
}

/**
 * Independents (`keep`) first, then sit-down chains (`second`); Foursquare's order within each. One
 * per place name. For daypart `late`, late-friendly places come before all the others.
 */
export function rankLeads(results: unknown[], kind: LeadsKind, env: Env, daypart: LeadsDaypart | null = null, limit = MAX_LEADS): Lead[] {
  const seen = new Set<string>();
  return results
    .map(obj)
    .flatMap((place) => {
      const judged = place ? judgeLead(place, kind, env, daypart) : null;
      return judged ? [judged] : [];
    })
    .filter(({ lead }) => {
      const key = placeNameKey(lead.name);
      if (seen.has(lead.id) || seen.has(key)) return false;
      seen.add(lead.id);
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.tier - b.tier)
    .slice(0, limit)
    .map(({ lead }) => lead);
}

export interface HoursDeps {
  hoursCache: HoursCache;
  meter: PremiumMeter;
  log: (line: string) => void;
}

const rawId = (lead: Lead) => lead.id.replace(/^fsq:/, "");

/**
 * Fills `hours` from the 7-day per-place cache. When a candidate isn't cached, one Premium search
 * (the same search with `hours`) fills the cache for every place it returns, under the daily cap.
 * A failed or capped Premium call leaves those places `hoursUnknown`; it never fails the pool.
 */
export async function attachHours(
  pool: Lead[], query: LeadsQuery, deps: { fetch: FetchLike; env: Env; timeoutMs?: number } & HoursDeps, headers: Record<string, string>,
): Promise<Lead[]> {
  const missing = pool.filter((lead) => deps.hoursCache.get(rawId(lead)) === undefined);
  const fetched = new Map<string, HoursInterval[] | null>();
  if (missing.length) {
    if (!deps.meter.allow(premiumCap(deps.env))) {
      deps.log(JSON.stringify({ scope: "its-a-date-leads", event: "premium_capped", field: "hours", missing: missing.length }));
    } else {
      deps.meter.record("hours", deps.log);
      try {
        const body = obj(await getJson({ fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? LEADS_TIMEOUT_MS }, leadsUrl(query, true), headers));
        for (const place of arr(body?.results).map(obj)) {
          const id = place ? placeIdOf(place) : null;
          if (!place || !id) continue;
          const hours = parseFoursquareHours(place.hours);
          fetched.set(id, hours);
          deps.hoursCache.set(id, hours);
        }
      } catch (error) {
        deps.log(JSON.stringify({ scope: "its-a-date-leads", event: "premium_failed", field: "hours", source: statusOf(error) }));
      }
    }
  }
  return pool.map((lead) => {
    const id = rawId(lead);
    const cached = deps.hoursCache.get(id);
    const hours = cached !== undefined ? cached : fetched.get(id) ?? null;
    return { ...lead, hours, openUntil: null, hoursUnknown: hours === null };
  });
}

/**
 * The cached pool, unfiltered by time: up to LEADS_FETCH_LIMIT ranked places, with hours for
 * evening and late. `finishLeads` applies the start and trims it to MAX_LEADS.
 */
export async function buildLeads(
  query: LeadsQuery, deps: { fetch: FetchLike; env: Env; now: () => number; timeoutMs?: number; log?: (line: string) => void } & Partial<Omit<HoursDeps, "log">>,
): Promise<LeadsResponse> {
  const base = {
    v: 1 as const, cell: query.cell, kind: query.kind, daypart: query.daypart, start: null, tz: null,
    fetched: new Date(deps.now()).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  const apiKey = deps.env.FOURSQUARE_API_KEY?.trim();
  if (!apiKey) return { ...base, items: [], source: "no_key" };
  const headers = { authorization: `Bearer ${apiKey}`, "x-places-api-version": FOURSQUARE_API_VERSION };
  let pool: Lead[];
  try {
    const body = obj(await getJson({ fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? LEADS_TIMEOUT_MS }, leadsUrl(query), headers));
    pool = rankLeads(arr(body?.results), query.kind, deps.env, query.daypart, LEADS_FETCH_LIMIT);
  } catch (error) {
    return { ...base, items: [], source: statusOf(error) };
  }
  if (wantsHours(query.daypart) && pool.length) {
    const hoursDeps: HoursDeps = {
      hoursCache: deps.hoursCache ?? new HoursCache(deps.now),
      meter: deps.meter ?? new PremiumMeter(deps.now),
      log: deps.log ?? (() => {}),
    };
    pool = await attachHours(pool, query, { ...deps, ...hoursDeps }, headers);
  }
  return { ...base, items: pool, source: "ok" };
}

/** Why a place left the pool for this start. */
export type HoursDrop = "closed" | "closing_soon" | "unknown_late";

/**
 * Applies the start to a pool: openUntil for known hours, and the drops. A place closed at the start
 * or open less than 60 more minutes drops. From 10:30 pm to 5 am a place with unknown hours stays
 * only when it is a bar (any drinks lead, or a bar category) or late-friendly. Without a start, or
 * for morning and afternoon, nothing is dropped. Trimmed to MAX_LEADS.
 */
export function finishLeads(pool: LeadsResponse, query: LeadsQuery, nowMs: number): { response: LeadsResponse; dropped: Record<HoursDrop, number> } {
  const dropped: Record<HoursDrop, number> = { closed: 0, closing_soon: 0, unknown_late: 0 };
  let items = pool.items;
  if (query.start && query.tz && wantsHours(query.daypart)) {
    const at = resolveStart(query.start, query.tz, nowMs);
    items = items.flatMap((lead): Lead[] => {
      if (lead.hours) {
        const open = minutesOpenAfter(lead.hours, at.weekMinute);
        if (open === 0) { dropped.closed += 1; return []; }
        if (open < MIN_OPEN_AFTER_START) { dropped.closing_soon += 1; return []; }
        return [{ ...lead, openUntil: open }];
      }
      if (isLateStart(at.dayMinute)) {
        const bar = query.kind === "drinks" || lead.categories.some((name) => isBarCategory({ id: null, name }));
        if (!bar && !lead.lateFriendly) { dropped.unknown_late += 1; return []; }
      }
      return [lead];
    });
  }
  return {
    response: { ...pool, start: query.start, tz: query.tz, items: items.slice(0, MAX_LEADS) },
    dropped,
  };
}

export interface LeadsDeps {
  fetch: FetchLike;
  env: Env;
  now: () => number;
  cache: SupplyCache<LeadsResponse>;
  limiter: RateLimiter;
  log: (line: string) => void;
  timeoutMs?: number;
  /** Per-place hours, kept 7 days. The route passes one per instance; tests may omit it. */
  hoursCache?: HoursCache;
  /** Counts Premium calls (in memory and in the logs). */
  meter?: PremiumMeter;
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", ...headers },
  });
}

/** Logs carry only the outcome: never coordinates, the cell, names, the query string or the client address. */
export async function handleLeadsRequest(request: Request, deps: LeadsDeps): Promise<Response> {
  const retryAfter = deps.limiter.consume(trustedClientKey(request));
  if (retryAfter) {
    deps.log(JSON.stringify({ scope: "its-a-date-leads", event: "rate_limited" }));
    return json({ v: 1, error: "Too many requests." }, 429, { "cache-control": "no-store", "retry-after": String(retryAfter) });
  }
  const parsed = parseLeadsQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    deps.log(JSON.stringify({ scope: "its-a-date-leads", event: "bad_input" }));
    return json({ v: 1, error: parsed.error }, 400, { "cache-control": "no-store" });
  }
  // No key: answer at once, never cached, so leads start as soon as the key is added.
  if (!deps.env.FOURSQUARE_API_KEY?.trim()) {
    deps.log(JSON.stringify({ scope: "its-a-date-leads", event: "served", source: "no_key" }));
    return json(finishLeads(await buildLeads(parsed.query, deps), parsed.query, deps.now()).response, 200, { "cache-control": "no-store" });
  }
  const hoursDeps = { hoursCache: deps.hoursCache ?? new HoursCache(deps.now), meter: deps.meter ?? new PremiumMeter(deps.now) };
  const { value: pool, cache } = await deps.cache.get(leadsKey(parsed.query), async () => {
    const response = await buildLeads(parsed.query, { ...deps, ...hoursDeps });
    return { value: response, ttl: response.source === "ok" ? FRESH_MS : DEGRADED_MS };
  });
  const { response: value, dropped } = finishLeads(pool, parsed.query, deps.now());
  deps.log(JSON.stringify({
    scope: "its-a-date-leads", event: "served", cache, source: value.source, kind: value.kind, items: value.items.length,
    ...(wantsHours(parsed.query.daypart) ? { timed: !!parsed.query.start, dropped, premiumToday: hoursDeps.meter.countToday } : {}),
  }));
  const cacheControl = value.source !== "ok" ? LEADS_DEGRADED_CACHE_CONTROL : parsed.query.start ? LEADS_TIMED_CACHE_CONTROL : LEADS_CACHE_CONTROL;
  return json(value, 200, { "cache-control": cacheControl });
}
