import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, RateLimiter, SupplyCache } from "./cache";
import { FSQ_V7, isBarCategory, isDaytimeOnly, isFoodCategory, isLateFriendly } from "./daypart";
import { FSQ, KIND_CATEGORY_IDS, categoryRefs, judgeFoursquarePlace, normalizeName, pinDropReasons, type CategoryRef } from "./date-worthy";
import { FOURSQUARE_API_VERSION, FOURSQUARE_ATTR, FOURSQUARE_ENDPOINT, mapFoursquarePlace, placeNameKey } from "./foursquare";
import { blockOf, sharedHoursOverrides, type HoursOverrides } from "./hours-overrides";
import {
  capHours, eveningMinute, isVerifiedOnlyStart, lastCallFor, saneHours, stateFor, tooCloseToClose, trustsLateHours, trustsOnlyAsHotel,
} from "./last-call";
import {
  HoursCache, PremiumMeter, hoursCacheEnabled, isHoursStart, isLateStart, isTimeZone, minutesOpenAfter,
  parseFoursquareHours, placeIdOf, premiumCap, resolveStart, type HoursInterval, type StartPoint,
} from "./hours";
import { arr, errorDetail, getJson, num, obj, statusOf, str, type Json } from "./http";
import { cellOf, round2 } from "./input";
import { sharedFoursquareSpend, underBudget, type FoursquareSpend } from "./spend";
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
 * Hours (FIXES-BUILD-16 A1, WO-0366): for `daypart=evening|late` with a `start` (local HH:MM) and
 * `tz` from 9:30 pm to 5 am, the search itself asks for Foursquare's Premium `hours` field (one
 * Premium call in place of the Pro one). Every item carries `hours`, `openUntil` and
 * `hoursUnknown`. A place closed at the start or closing within 60 minutes of it drops, and from
 * 10:30 pm a place with unknown hours stays only when it is a bar or late-friendly.
 *
 * Build 17 (FIXES-BUILD-17 items 1, 2, 6 and 7, WO-0368): "open 24 hours" on a place that isn't
 * 24-hour friendly is unknown hours; every close is capped at the state's last call; researched
 * hours (./hours-overrides.json) replace Foursquare's; a place open exactly the minimum (60 for
 * dinner, 45 for drinks) drops; adult names and addresses, junk names, government buildings and
 * places sharing a pin with an adult venue or a government building drop; and from 10:30 pm an
 * unknown-hours lead needs Foursquare popularity (Premium, asked on the same hours search, so no
 * extra call) or, without it, a lounge needs a name that reads like a venue.
 *
 * Build 21 (FIXES-BUILD-21 items 3, 5 and 11, WO-0370): every item carries `hoursVerified` (true when
 * a researched override supplied tonight's hours). From a 22:30 start to 5 am only verified places
 * stay, whatever the kind or daypart (Foursquare closes and unknown hours are dropped). An override
 * marked permanently closed or members-only drops its place at every hour. Override hours are capped
 * at last call like Foursquare's (Sister Louisa's 3 am in Georgia is 2:30). A place drops when its
 * close minus the earliest plausible stop start (start + 15) is at or below the minimum, and a hotel's
 * 24-hour record is unknown hours for its bar. The response shape only gains `hoursVerified`.
 *
 * Nothing from Foursquare is cached (its Usage Guidelines allow only ids on a self-service
 * account): no pool cache, no hours cache, and `Cache-Control: no-store` on answers with places.
 * Only failures, which carry no Foursquare fields, are kept for 5 minutes.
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
/** Any answer with Foursquare places: never kept at the edge or in memory (WO-0366). */
export const LEADS_NO_STORE = "no-store";
/** Places Pro fields only, as on the shelf, plus the distance. */
export const LEADS_FIELDS = "fsq_place_id,name,latitude,longitude,categories,chains,location,distance";
/**
 * The Premium search: the same search with `hours` added, in place of the Pro search, made only for
 * evening and late with a start from 9:30 pm, under the daily cap. One search with hours is one
 * Premium call whatever the number of places, which is cheaper than a details call per place.
 * `hours_popular` is Premium as well and is never requested.
 */
export const LEADS_HOURS_FIELDS = `${LEADS_FIELDS},hours,popularity`;
/**
 * Build 17: from 10:30 pm an unknown-hours lead needs Foursquare `popularity` (0–1) at least this.
 * `popularity` is a Premium field; it rides on the hours search, which is already one Premium call
 * counted by the daily cap and the monthly spend cap, so it adds no call and no cost.
 */
export const MIN_LATE_POPULARITY = 0.5;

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

/** Failures (no Foursquare fields) are kept 5 minutes per (cell, kind, daypart). Pools are never cached. */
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

/** Hours are requested only for evening and late with a start from 9:30 pm to 5 am. */
export const needsHours = (daypart: LeadsDaypart | null, at: StartPoint | null) => wantsHours(daypart) && !!at && isHoursStart(at.dayMinute);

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
  /**
   * Build 17: the close as minutes after midnight of the night's date (the requested start on the
   * evening's clock plus `openUntil`, so 1:00 am is 1500), or null. Reflects the last-call cap.
   */
  closeTonight: number | null;
  /** Build 17: where `hours` came from: "foursquare", "override" (our researched hours) or null. */
  hoursSource: "foursquare" | "override" | null;
  /**
   * Build 21: true when a researched override supplied the hours (for the requested night, when there
   * is a start: false on a night the research didn't cover). Foursquare and unknown hours are false.
   */
  hoursVerified: boolean;
  /** Build 17: nights (1 = Monday) a researched override says the place is closed; omitted when none. */
  closedDays?: number[];
  /**
   * Build 17: nights (1 = Monday) the research didn't cover and Foursquare had no hours for either;
   * on those nights the place counts as unknown hours. Omitted when none.
   */
  unknownDays?: number[];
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
      closeTonight: null,
      hoursSource: null,
      hoursVerified: false,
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
  const places = results.map(obj);
  // v9: a place sharing a pin with an adult venue or a government building in the same answer drops.
  const pinned = pinDropReasons(places);
  return places
    .flatMap((place, index) => {
      const judged = place && !pinned.has(index) ? judgeLead(place, kind, env, daypart) : null;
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
  /** Dormant while HOURS_TTL_MS is 0 (see hours.ts); filled again only when caching is allowed. */
  hoursCache: HoursCache;
  meter: PremiumMeter;
  /** The monthly Foursquare cap (WO-0367), on top of the daily Premium cap. */
  spend: FoursquareSpend;
  /** Build 17: researched hours that replace Foursquare's (defaults to ./hours-overrides.json). */
  overrides: HoursOverrides;
  log: (line: string) => void;
}

/**
 * A pool lead before finishLeads: `weakLate` marks an unknown-hours lead with no late signal, and
 * `fsqDays` the nights an override's hours were filled from Foursquare (neither is sent).
 */
export type PoolLead = Lead & { weakLate?: boolean; fsqDays?: number[] };

/** Words that alone don't make a venue name ("Lobby Lounge", "Mezzanine Bar 2", "VIP Room"). */
const GENERIC_VENUE_WORDS = new Set([
  "a", "an", "the", "at", "of", "and", "on", "in", "lounge", "bar", "lobby", "mezzanine", "room", "floor", "suite", "level", "hall",
  "atrium", "terrace", "deck", "vip", "area", "club", "senate", "house", "chamber", "rotunda", "office", "conference", "ballroom",
  "salon", "private", "event", "events", "space", "upper", "lower", "main", "east", "west", "north", "south", "happy", "hour",
  "st", "nd", "rd", "th", "wing", "tower", "building", "center", "centre",
]);

/**
 * A basic venue check for a name with no other signal: at least one word of three or more letters
 * that isn't generic. "Senate Mezzanine 2" and "Lobby Lounge" fail; "Level 9 Rooftop" and "Room 4
 * Dessert" pass on "rooftop" and "dessert".
 */
export function looksLikeVenueName(name: string): boolean {
  return normalizeName(name).split(" ").some((w) => /^[a-z]{3,}$/.test(w) && !GENERIC_VENUE_WORDS.has(w));
}

const isLoungeCategory = (name: string) => /\blounge\b/i.test(name);

const rawId = (lead: Lead) => lead.id.replace(/^fsq:/, "");

/**
 * One search for the pool: Pro fields, or Pro plus `hours` (one Premium call) when the start is from
 * 9:30 pm and the daily cap allows it. A failed Premium search falls back to the Pro search, so the
 * pool still comes back, with unknown hours.
 *
 * WO-0367: every search also goes through the monthly Foursquare cap. When it can't cover the Premium
 * search, the Pro search runs instead; when it can't cover the Pro search either, nothing is called
 * and the answer is the usual failure (`source: "error"`), so the apps use their curated spots.
 */
export async function buildLeads(
  query: LeadsQuery,
  deps: { fetch: FetchLike; env: Env; now: () => number; timeoutMs?: number; log?: (line: string) => void } & Partial<Omit<HoursDeps, "log">>,
  at: StartPoint | null = null,
): Promise<LeadsResponse & { premium: boolean; budget?: boolean; error?: { httpStatus: number | null; providerCode: string | null } }> {
  const base = {
    v: 1 as const, cell: query.cell, kind: query.kind, daypart: query.daypart, start: null, tz: null,
    fetched: new Date(deps.now()).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  const apiKey = deps.env.FOURSQUARE_API_KEY?.trim();
  if (!apiKey) return { ...base, items: [], source: "no_key", premium: false };
  const headers = { authorization: `Bearer ${apiKey}`, "x-places-api-version": FOURSQUARE_API_VERSION };
  const log = deps.log ?? (() => {});
  const meter = deps.meter ?? new PremiumMeter(deps.now);
  const spend = deps.spend ?? sharedFoursquareSpend();
  const ctx = { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? LEADS_TIMEOUT_MS };
  let premium = false;
  let body: Json | null = null;
  if (needsHours(query.daypart, at)) {
    if (!meter.allow(premiumCap(deps.env))) {
      log(JSON.stringify({ scope: "its-a-date-leads", event: "premium_capped", field: "hours" }));
    } else {
      try {
        const call = await underBudget(spend, "premium", () => {
          meter.record("hours", log);
          return getJson(ctx, leadsUrl(query, true), headers);
        });
        if (call) {
          premium = true;
          body = obj(call.value);
        } else {
          log(JSON.stringify({ scope: "its-a-date-leads", event: "premium_capped", field: "hours", cap: "monthly" }));
        }
      } catch (error) {
        log(JSON.stringify({ scope: "its-a-date-leads", event: "premium_failed", field: "hours", source: statusOf(error), ...errorDetail(error) }));
      }
    }
  }
  if (!body) {
    premium = false;
    try {
      const call = await underBudget(spend, "pro", () => getJson(ctx, leadsUrl(query), headers));
      if (!call) return { ...base, items: [], source: "error", premium: false, budget: true };
      body = obj(call.value);
    } catch (error) {
      return { ...base, items: [], source: statusOf(error), premium: false, error: errorDetail(error) };
    }
  }
  const results = arr(body?.results);
  let pool: PoolLead[] = rankLeads(results, query.kind, deps.env, query.daypart, LEADS_FETCH_LIMIT);
  const overrides = deps.overrides ?? sharedHoursOverrides;
  const raw = new Map<string, { hours: HoursInterval[] | null; region: string | null; popularity: number | null; cats: CategoryRef[] }>();
  for (const place of results.map(obj)) {
    const id = place ? placeIdOf(place) : null;
    if (!place || !id) continue;
    raw.set(id, {
      hours: premium ? parseFoursquareHours(place.hours) : null,
      region: str(obj(place.location)?.region),
      popularity: premium ? num(place.popularity) : null,
      cats: categoryRefs(place),
    });
  }
  // Dormant: kept so a 7-day hours cache can return once Foursquare allows it (HOURS_TTL_MS > 0).
  if (premium && hoursCacheEnabled() && deps.hoursCache) for (const [id, r] of raw) deps.hoursCache.set(id, r.hours);
  const point = { lat: query.lat, lng: query.lng };
  pool = pool.flatMap((lead): PoolLead[] => {
    const r = raw.get(rawId(lead));
    // Build 21: the override decides first. Permanently closed or members-only never leads, at any hour.
    const override = overrides.find(lead.name, lead.lat, lead.lng);
    if (blockOf(override)) return [];
    let next: PoolLead = lead;
    const cats = r?.cats ?? [];
    const lastCall = lastCallFor(stateFor(r?.region, point, query.tz));
    if (premium) {
      // Build 17: "open 24 hours" on a bar or restaurant is unknown; closes are capped at last call.
      const sane = saneHours(r?.hours ?? null, lead.name, cats, lastCall);
      next = { ...lead, hours: sane.hours, hoursUnknown: sane.hours === null, hoursSource: sane.hours ? "foursquare" : null };
    }
    // Build 17: our researched hours replace Foursquare's (and need no Premium call).
    if (override) {
      // Dinner goes by the kitchen when the research has it (Yvonne's bar is open to 1 am, supper ends at 11).
      const researched = query.kind === "dinner" && override.kitchenHours ? override.kitchenHours : override.hours;
      // Build 21: last call caps researched closes too (Sister Louisa's: researched 3 am, Georgia 2:30 am).
      const uncapped = trustsLateHours(lead.name, cats) && !trustsOnlyAsHotel(lead.name, cats);
      const rows = researched && !uncapped ? capHours(researched, lastCall) : researched;
      if (rows) {
        // Days the research didn't cover fall back to Foursquare's (already capped and 24h-checked) hours.
        const unknown = override.unknownDays;
        const fill = (next.hours ?? []).filter((h) => unknown.includes(h.day));
        const fsqDays = [...new Set(fill.map((h) => h.day))];
        const stillUnknown = unknown.filter((d) => !fill.some((h) => h.day === d));
        const hours = [...rows.filter((h) => !unknown.includes(h.day)), ...fill].sort((a, b) => a.day - b.day || a.open.localeCompare(b.open));
        next = {
          ...next, hours, hoursUnknown: false, hoursSource: "override", hoursVerified: true,
          ...(stillUnknown.length ? { unknownDays: stillUnknown } : {}), ...(fsqDays.length ? { fsqDays } : {}),
        };
      }
      // `hours: null` in the research: Foursquare's hours (after the sanity rules) stay.
      if (override.closedDays.length) next = { ...next, closedDays: override.closedDays };
    }
    if (next.hoursUnknown || next.unknownDays) {
      // Build 17: the late signal for an unknown-hours lead (used from 10:30 pm by finishLeads).
      const popularity = r?.popularity ?? null;
      const weakLate = popularity !== null
        ? popularity < MIN_LATE_POPULARITY
        : lead.categories.some(isLoungeCategory) && !looksLikeVenueName(lead.name);
      if (weakLate) next = { ...next, weakLate };
    }
    return [next];
  });
  return { ...base, items: pool, source: "ok", premium };
}

/** Why a place left the pool for this start. */
export type HoursDrop = "closed" | "closing_soon" | "unknown_late" | "weak_late" | "unverified_late";

/**
 * Applies the start to a pool: openUntil for known hours, and the drops. A place closed at the start
 * or open less than 60 more minutes drops. From 10:30 pm to 5 am a place with unknown hours stays
 * only when it is a bar (any drinks lead, or a bar category) or late-friendly. Without a start, or
 * for morning and afternoon, nothing is dropped. Trimmed to MAX_LEADS.
 *
 * Build 17: a place open exactly the minimum (60 for dinner, 45 for drinks) drops too; a researched
 * closed night drops; `closeTonight` is the close on the night's clock; and from 10:30 pm an
 * unknown-hours lead with no late signal (`weakLate`: low popularity, or a lounge with a name that
 * doesn't read like a venue) drops.
 *
 * Build 21: `hoursVerified` is settled for the night (a night filled from Foursquare or not covered by
 * the research isn't verified); the strict boundary drops a place when its close minus the earliest
 * plausible stop start (start + 15 minutes) is at or below the minimum; and from a 22:30 start to
 * 5 am every unverified place drops (`unverified_late`), whatever the daypart.
 */
export function finishLeads(pool: LeadsResponse, query: LeadsQuery, at: StartPoint | null): { response: LeadsResponse; dropped: Record<HoursDrop, number> } {
  const dropped: Record<HoursDrop, number> = { closed: 0, closing_soon: 0, unknown_late: 0, weak_late: 0, unverified_late: 0 };
  // The night's weekday: a start before 5 am belongs to the evening before.
  const night = at ? (at.dayMinute < 5 * 60 ? ((at.isoDay + 5) % 7) + 1 : at.isoDay) : null;
  let items: Lead[] = (pool.items as PoolLead[]).map((lead) => {
    const { weakLate, fsqDays, ...rest } = lead;
    void weakLate;
    // Build 21: tonight's hours are verified only when the research itself covers tonight.
    const verified = rest.hoursSource === "override" && (night === null || (!fsqDays?.includes(night) && !rest.unknownDays?.includes(night)));
    return { ...rest, hoursVerified: verified };
  });
  const weak = new Set((pool.items as PoolLead[]).filter((lead) => lead.weakLate).map((lead) => lead.id));
  if (at && night !== null && wantsHours(query.daypart)) {
    items = items.flatMap((lead): Lead[] => {
      if (lead.closedDays?.includes(night)) { dropped.closed += 1; return []; }
      // A night the research didn't cover and Foursquare didn't know: unknown hours for this answer.
      if (lead.unknownDays?.includes(night)) lead = { ...lead, hours: null, hoursUnknown: true };
      if (lead.hours) {
        const open = minutesOpenAfter(lead.hours, at.weekMinute);
        // Closed at the start, or closing at it.
        if (open === 0) { dropped.closed += 1; return []; }
        // Build 21 strict boundary: closeTonight - (start + 15) must be more than the minimum.
        if (tooCloseToClose(open, query.kind)) { dropped.closing_soon += 1; return []; }
        return [{ ...lead, openUntil: open, closeTonight: eveningMinute(at.dayMinute) + open }];
      }
      if (isLateStart(at.dayMinute)) {
        const bar = query.kind === "drinks" || lead.categories.some((name) => isBarCategory({ id: null, name }));
        if (!bar && !lead.lateFriendly) { dropped.unknown_late += 1; return []; }
        if (weak.has(lead.id)) { dropped.weak_late += 1; return []; }
      }
      return [lead];
    });
  }
  // Build 21: from a 22:30 start to 5 am, only verified hours lead (any kind, any daypart).
  if (at && isVerifiedOnlyStart(at.dayMinute)) {
    items = items.filter((lead) => {
      if (lead.hoursVerified) return true;
      dropped.unverified_late += 1;
      return false;
    });
  }
  const { v, cell, kind, daypart, fetched, source } = pool;
  return {
    response: { v, cell, kind, daypart, start: query.start, tz: query.tz, fetched, items: items.slice(0, MAX_LEADS), source },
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
  /** Per-place hours: dormant while HOURS_TTL_MS is 0. */
  hoursCache?: HoursCache;
  /** Counts Premium calls (in memory and in the logs). */
  meter?: PremiumMeter;
  /** The monthly Foursquare cap (WO-0367). Defaults to the instance-wide gate. */
  spend?: FoursquareSpend;
  /** Build 17: researched hours (defaults to ./hours-overrides.json). */
  overrides?: HoursOverrides;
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
    return json(finishLeads(await buildLeads(parsed.query, deps), parsed.query, null).response, 200, { "cache-control": "no-store" });
  }
  const { query } = parsed;
  const at = query.start && query.tz ? resolveStart(query.start, query.tz, deps.now()) : null;
  const meter = deps.meter ?? new PremiumMeter(deps.now);
  const spend = deps.spend ?? sharedFoursquareSpend();
  // Only a recent failure is cached (it has no Foursquare fields); a pool is built fresh every time.
  const key = leadsKey(query);
  const failed = deps.cache.peek(key);
  let pool: LeadsResponse;
  let cache: "hit" | "miss";
  let premium = false;
  let budget = false;
  let error: { httpStatus: number | null; providerCode: string | null } | undefined;
  if (failed?.fresh) {
    pool = failed.value;
    cache = "hit";
  } else {
    const built = await buildLeads(query, { ...deps, meter, spend }, at);
    premium = built.premium;
    budget = !!built.budget;
    error = built.error;
    pool = built;
    cache = "miss";
    if (built.source !== "ok") deps.cache.set(key, { ...built, items: [] }, DEGRADED_MS);
  }
  const { response: value, dropped } = finishLeads(pool, query, at);
  deps.log(JSON.stringify({
    scope: "its-a-date-leads", event: "served", cache, source: value.source, kind: value.kind, items: value.items.length,
    ...(wantsHours(query.daypart) ? { timed: !!at, premium, dropped, premiumToday: meter.countToday } : {}),
    ...(error ? error : {}),
    ...(budget ? { budget } : {}),
    spend: spend.snapshot(),
  }));
  const cacheControl = value.source !== "ok" ? LEADS_DEGRADED_CACHE_CONTROL : LEADS_NO_STORE;
  return json(value, 200, { "cache-control": cacheControl });
}
