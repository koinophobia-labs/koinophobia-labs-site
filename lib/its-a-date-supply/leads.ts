import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, FRESH_MS, RateLimiter, SupplyCache } from "./cache";
import { FSQ_V7, isDaytimeOnly, isFoodCategory, isLateFriendly } from "./daypart";
import { FSQ, KIND_CATEGORY_IDS, categoryRefs, judgeFoursquarePlace } from "./date-worthy";
import { FOURSQUARE_API_VERSION, FOURSQUARE_ATTR, FOURSQUARE_ENDPOINT, mapFoursquarePlace, placeNameKey } from "./foursquare";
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
/** Places Pro fields only, as on the shelf, plus the distance. */
export const LEADS_FIELDS = "fsq_place_id,name,latitude,longitude,categories,chains,location,distance";

export interface LeadsQuery { lat: number; lng: number; cell: string; kind: LeadsKind; daypart: LeadsDaypart | null }
export type LeadsParse = { ok: true; query: LeadsQuery } | { ok: false; error: string };
const NUMBER_RE = /^-?\d{1,3}(\.\d+)?$/;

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
  return { ok: true, query: { lat, lng, cell: cellOf(lat, lng), kind: kind as LeadsKind, daypart: daypartRaw as LeadsDaypart | null } };
}

/** Cached per (cell, kind, daypart) for 6 hours. */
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

export function leadsCategoryIds(query: Pick<LeadsQuery, "kind" | "daypart">): string[] {
  if (query.kind === "drinks") return KIND_CATEGORY_IDS.drinks ?? [];
  const food = KIND_CATEGORY_IDS.food ?? [];
  return query.daypart === "late" ? [...food, ...LATE_DINNER_EXTRA_IDS] : food;
}

export function leadsUrl(query: LeadsQuery): string {
  const params = new URLSearchParams({
    ll: `${query.lat.toFixed(2)},${query.lng.toFixed(2)}`,
    radius: String(LEADS_RADIUS_METERS),
    limit: String(LEADS_FETCH_LIMIT),
    fields: LEADS_FIELDS,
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
  url: string;
  attr: string;
}

export interface LeadsResponse {
  v: 1;
  cell: string;
  kind: LeadsKind;
  daypart: LeadsDaypart | null;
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
      url: item.url,
      attr: FOURSQUARE_ATTR,
    },
  };
}

/**
 * Independents (`keep`) first, then sit-down chains (`second`); Foursquare's order within each. One
 * per place name. For daypart `late`, late-friendly places come before all the others.
 */
export function rankLeads(results: unknown[], kind: LeadsKind, env: Env, daypart: LeadsDaypart | null = null): Lead[] {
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
    .slice(0, MAX_LEADS)
    .map(({ lead }) => lead);
}

export async function buildLeads(query: LeadsQuery, deps: { fetch: FetchLike; env: Env; now: () => number; timeoutMs?: number }): Promise<LeadsResponse> {
  const base = { v: 1 as const, cell: query.cell, kind: query.kind, daypart: query.daypart, fetched: new Date(deps.now()).toISOString().replace(/\.\d{3}Z$/, "Z") };
  const apiKey = deps.env.FOURSQUARE_API_KEY?.trim();
  if (!apiKey) return { ...base, items: [], source: "no_key" };
  try {
    const body = obj(await getJson(
      { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? LEADS_TIMEOUT_MS },
      leadsUrl(query),
      { authorization: `Bearer ${apiKey}`, "x-places-api-version": FOURSQUARE_API_VERSION },
    ));
    return { ...base, items: rankLeads(arr(body?.results), query.kind, deps.env, query.daypart), source: "ok" };
  } catch (error) {
    return { ...base, items: [], source: statusOf(error) };
  }
}

export interface LeadsDeps {
  fetch: FetchLike;
  env: Env;
  now: () => number;
  cache: SupplyCache<LeadsResponse>;
  limiter: RateLimiter;
  log: (line: string) => void;
  timeoutMs?: number;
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
    return json(await buildLeads(parsed.query, deps), 200, { "cache-control": "no-store" });
  }
  const { value, cache } = await deps.cache.get(leadsKey(parsed.query), async () => {
    const response = await buildLeads(parsed.query, deps);
    return { value: response, ttl: response.source === "ok" ? FRESH_MS : DEGRADED_MS };
  });
  deps.log(JSON.stringify({ scope: "its-a-date-leads", event: "served", cache, source: value.source, kind: value.kind, items: value.items.length }));
  return json(value, 200, { "cache-control": value.source === "ok" ? LEADS_CACHE_CONTROL : LEADS_DEGRADED_CACHE_CONTROL });
}
