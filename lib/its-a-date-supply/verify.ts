import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { DEGRADED_MS, RateLimiter, SupplyCache } from "./cache";
import { distinctiveWords, words } from "./commons";
import {
  CHAIN_DROP_CATEGORY_IDS, DROP_CATEGORY_IDS, FSQ, UNSURE_CATEGORY_IDS, categoryRefs, hardDropReason, hasCounterName, hasDiningCategory,
  hasOnlySocialUrls, isBlockedChain, isChainDropCategory, isDropCategory, isFastFoodCategory, isSecondTierChain, isUnsureCategory,
  matchesNamePattern, normalizeName, pinDropReasons, streetAddressOf,
} from "./date-worthy";
import { FOURSQUARE_API_VERSION, FOURSQUARE_ENDPOINT } from "./foursquare";
import type { StartPoint } from "./hours";
import { sharedHoursOverrides, verifiedOn, type HoursOverrides } from "./hours-overrides";
import { isVerifiedOnlyStart, lastCallFor, lateStartOf, lateVerdict, nightOf, parseLateParams, stateFor } from "./last-call";
import { arr, errorDetail, getJson, num, obj, statusOf, str, type Json } from "./http";
import { cleanName, round4 } from "./photo";
import { sharedFoursquareSpend, underBudget, type FoursquareSpend } from "./spend";
import type { Env, FetchLike } from "./types";

/**
 * GET /api/its-a-date/verify?name=…&lat=…&lng=…  (date-planner playtest/FIXES-BUILD-11.md, A3)
 *
 * Can this place lead a dinner, drinks or "Our pick" plan? The apps send a candidate lead stop
 * (a MapKit or OSM place: its name and its own public point, rounded to 4 decimals). The proxy
 * looks it up on Foursquare and judges it with the shared date-worthy rules
 * (shared/DATE-WORTHY.md, shared/not-date-worthy.json). Nothing about the user is sent or logged.
 *
 * Build 21 (FIXES-BUILD-21 items 3 and 11, WO-0370), all optional, so build 20's calls answer as before:
 * - A match whose researched override says permanently closed or members-only is `drop` (not_a_venue)
 *   at every hour.
 * - `url` (the map place's website): a match with no dining or drinks category (a culture venue) whose
 *   only URL is a social page (not-date-worthy v10 socialOnlyHosts: "Mediatainment") is `drop`.
 * - `start` and `tz` (local, as on /leads): the answer adds `hoursVerified`, and from 22:30 to 5 am a
 *   match without researched hours that keep it open long enough is `drop` (reason unverified_late).
 */
export const VERIFY_RADIUS_METERS = 150;
export const VERIFY_LIMIT = 5;
/** Places Pro fields only (no Premium): the name plus categories, chains, location, distance. */
export const VERIFY_FIELDS = "name,categories,chains,location,distance";
export const VERIFY_TIMEOUT_MS = 4000;
/**
 * Answers with no Foursquare fields (no match) are ours and are cached 30 days. A match carries
 * Foursquare's name, categories and chain, which a self-service account may not cache (only ids),
 * so it is never stored and is sent `no-store` (WO-0366).
 */
export const VERIFY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const VERIFY_CACHE_CONTROL = "s-maxage=2592000, stale-while-revalidate";
export const VERIFY_MATCH_CACHE_CONTROL = "no-store";
export const VERIFY_DEGRADED_CACHE_CONTROL = "s-maxage=300, stale-while-revalidate";
/**
 * v5 (FIXES-BUILD-12 S2): a Foursquare result is the same place only when its name has every
 * distinctive word of the asked name, or the two names are at least this similar (0..1).
 */
export const MIN_NAME_SIMILARITY = 0.8;

// ---------------------------------------------------------------------------------------------
// Categories (official Foursquare ids; Place Search returns only the most granular ones)

/**
 * Counter-style categories that can't lead: the shared `unsureNotLead` list (v6: BBQ, hot dog,
 * fried chicken and the other counter joints too) plus taco, dumpling,
 * ramen, noodle, burger, pizza, sandwich, bowl (poke, acai) and food-court places. Sandwich Spot
 * and Food Court are on the shared drop list, so they come out `drop` first. The taxonomy has no
 * "fast casual" category; Fast Food Restaurant is dropped.
 */
export const VERIFY_UNSURE_IDS = new Set<string>([
  ...UNSURE_CATEGORY_IDS,
  FSQ.taco, FSQ.burrito, FSQ.dumpling, FSQ.ramen, FSQ.noodle, FSQ.burgerJoint, FSQ.pizzeria,
  FSQ.sandwichSpot, FSQ.poke, FSQ.acaiHouse, FSQ.foodCourt,
]);

/** Italian Restaurant's children, minus Piadineria (a flatbread counter). */
const ITALIAN_CHILDREN = [
  "55a5a1ebe4b013909087cbb6", "55a5a1ebe4b013909087cb7c", "55a5a1ebe4b013909087cba7", "55a5a1ebe4b013909087cba1",
  "55a5a1ebe4b013909087cba4", "55a5a1ebe4b013909087cb95", "55a5a1ebe4b013909087cb89", "55a5a1ebe4b013909087cb9b",
  "55a5a1ebe4b013909087cb98", "55a5a1ebe4b013909087cbbf", "55a5a1ebe4b013909087cb79", "55a5a1ebe4b013909087cbb0",
  "55a5a1ebe4b013909087cbb3", "55a5a1ebe4b013909087cbaa", "55a5a1ebe4b013909087cb83", "55a5a1ebe4b013909087cb8c",
  "55a5a1ebe4b013909087cb92", "55a5a1ebe4b013909087cb8f", "55a5a1ebe4b013909087cb86", "55a5a1ebe4b013909087cbb9",
  FSQ.trattoria, "55a5a1ebe4b013909087cbbc", "55a5a1ebe4b013909087cb9e", "55a5a1ebe4b013909087cbc2",
  "55a5a1ebe4b013909087cbad",
];
/** French Restaurant's children, minus Labour Canteen. */
const FRENCH_CHILDREN = [
  "57558b36e4b065ecebd306b6", "57558b36e4b065ecebd306b8", "57558b36e4b065ecebd306bc", FSQ.brasserie,
  "57558b36e4b065ecebd306c5", "57558b36e4b065ecebd306c0", "57558b36e4b065ecebd306cb", "57558b36e4b065ecebd306ce",
  "57558b36e4b065ecebd306d1", "57558b36e4b065ecebd306b4", "57558b35e4b065ecebd306ad", "57558b36e4b065ecebd306d4",
  "57558b36e4b065ecebd306d7", "57558b36e4b065ecebd306da", "57558b36e4b065ecebd306ba",
];

/**
 * Sit-down signals: table service or a bar you sit at. Steakhouse, Seafood Restaurant, Italian
 * (and its regional children, Trattoria included), French (and Brasserie etc.), Bistro, Tapas,
 * New American, Gastropub, Wine Bar, Cocktail Bar and Speakeasy.
 */
export const SIT_DOWN_IDS = new Set<string>([
  FSQ.steakhouse, FSQ.seafood, FSQ.italian, ...ITALIAN_CHILDREN, FSQ.french, ...FRENCH_CHILDREN,
  FSQ.bistro, FSQ.tapas, FSQ.newAmerican, FSQ.gastropub, FSQ.wineBar, FSQ.cocktailBar, FSQ.speakeasy,
]);
/**
 * American Restaurant is broad (diners, delis and burger counters use it too): it counts as
 * sit-down only when the place lists no counter category and (v5) its name has no counter word
 * (deli, cafe, market, bagel, grill & go…: 2 Peachtree Cafe, Atlanta Underground Market).
 */
export const BROAD_SIT_DOWN_IDS = new Set<string>([FSQ.american]);

/** Counter service (tableService "no"): every unsure and dropped dining category, plus coffee shops. */
export const COUNTER_IDS = new Set<string>([...VERIFY_UNSURE_IDS, ...DROP_CATEGORY_IDS, ...CHAIN_DROP_CATEGORY_IDS, FSQ.coffeeShop]);

// ---------------------------------------------------------------------------------------------
// Input

export interface VerifyQuery { name: string; lat: number; lng: number }
export type VerifyParse = { ok: true; query: VerifyQuery } | { ok: false; error: string };
const NUMBER_RE = /^-?\d{1,3}(\.\d+)?$/;

export function parseVerifyQuery(params: URLSearchParams): VerifyParse {
  const latRaw = params.get("lat")?.trim() ?? "";
  const lngRaw = params.get("lng")?.trim() ?? "";
  if (!NUMBER_RE.test(latRaw) || !NUMBER_RE.test(lngRaw)) return { ok: false, error: "lat and lng must be decimal numbers." };
  const lat = round4(Number(latRaw));
  const lng = round4(Number(lngRaw));
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) return { ok: false, error: "lat or lng is out of range." };
  const name = cleanName(params.get("name") ?? "");
  if (!name) return { ok: false, error: "name is required." };
  return { ok: true, query: { name, lat, lng } };
}

/** Cached per (normalised name, rounded point). */
export function verifyKey(query: VerifyQuery): string {
  return `${normalizeName(query.name)}|${query.lat.toFixed(4)},${query.lng.toFixed(4)}`;
}

export function verifyUrl(query: VerifyQuery): string {
  const params = new URLSearchParams({
    query: query.name,
    ll: `${query.lat.toFixed(4)},${query.lng.toFixed(4)}`,
    radius: String(VERIFY_RADIUS_METERS),
    limit: String(VERIFY_LIMIT),
    fields: VERIFY_FIELDS,
  });
  return `${FOURSQUARE_ENDPOINT}?${params}`;
}

// ---------------------------------------------------------------------------------------------
// Matching

/** Dice similarity of the normalised word sets; 1 when one name is the other plus a suffix. */
export function nameSimilarity(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb || na.startsWith(`${nb} `) || nb.startsWith(`${na} `)) return 1;
  const wa = new Set(na.split(" "));
  const wb = new Set(nb.split(" "));
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return (2 * shared) / (wa.size + wb.size);
}

/**
 * Every distinctive word of the asked name (no venue-type, city or region words) is in the
 * result's name: "Elliotts Oyster House" -> "elliotts", "oyster"; "Roanoke" -> "roanoke".
 */
export function hasDistinctiveWords(asked: string, placeName: string): boolean {
  const need = distinctiveWords(asked);
  if (!need.length) return false;
  const have = new Set(words(placeName));
  return need.every((w) => have.has(w));
}

/** A one-word name ("Roanoke", "Kumiko") also needs a food or drinks category to match. */
export const isOneWordName = (name: string) => distinctiveWords(name).length <= 1;

/**
 * The best result by name, then distance. A result matches when its name has every distinctive
 * word of the asked name or a similarity of 0.8 or more, within 150 m (no distance counts as the
 * edge). For a one-word name, a result with no food or drinks category is passed over; if that
 * is all there is and it is a hard drop (the Roanoke Building, a Structure), it comes back so the
 * answer is `drop`, never a lead. Otherwise it is no match.
 */
export function pickMatch(name: string, results: unknown[]): Json | null {
  const oneWord = isOneWordName(name);
  let best: { place: Json; score: number } | null = null;
  let hardDrop: { place: Json; score: number } | null = null;
  for (const raw of results) {
    const place = obj(raw);
    const placeName = str(place?.name);
    if (!place || !placeName) continue;
    const distance = num(place.distance) ?? VERIFY_RADIUS_METERS;
    if (distance > VERIFY_RADIUS_METERS) continue;
    const similarity = nameSimilarity(name, placeName);
    if (similarity < MIN_NAME_SIMILARITY && !hasDistinctiveWords(name, placeName)) continue;
    const score = similarity * 0.8 + (1 - distance / VERIFY_RADIUS_METERS) * 0.2;
    const cats = categoryRefs(place);
    if (oneWord && !hasDiningCategory(cats)) {
      if (hardDropReason(placeName, cats) && (!hardDrop || score > hardDrop.score)) hardDrop = { place, score };
      continue;
    }
    if (!best || score > best.score) best = { place, score };
  }
  return best?.place ?? hardDrop?.place ?? null;
}

// ---------------------------------------------------------------------------------------------
// Classification

export type DateWorthy = "keep" | "second" | "drop" | "unsure";
export type TableService = "yes" | "no" | "unknown";
export type VerifyReason =
  | "sit_down" | "date_worthy" | "second_tier_chain" | "chain_unconfirmed" | "unsure_not_lead" | "no_category"
  | "adult" | "chain_counter" | "fast_food" | "takeout_only" | "not_a_venue"
  | "no_match" | "no_key" | "timeout" | "error"
  /** Build 21: only when the request sends `start` and `tz` (a late start without verified hours). */
  | "unverified_late";

export interface VerifyResult {
  v: 1;
  match: boolean;
  name: string | null;
  categories: string[];
  chain: boolean;
  chainName: string | null;
  tableService: TableService;
  dateWorthy: DateWorthy;
  reason: VerifyReason;
  /** Build 21: only when the request sends `start` and `tz`: researched hours cover that night. */
  hoursVerified?: boolean;
}

/** Build 21: the optional parts of a /verify request (see the header). */
export interface VerifyExtras {
  at: StartPoint | null;
  tz: string | null;
  url: string | null;
}

export function noMatch(reason: VerifyReason): VerifyResult {
  return { v: 1, match: false, name: null, categories: [], chain: false, chainName: null, tableService: "unknown", dateWorthy: "unsure", reason };
}

/**
 * Order: adult venues and non-venues (v5) are `drop`; hard chains, takeout names and dropped
 * categories are `drop`; second-tier chains are
 * `second`; counter categories with no sit-down category are `unsure`; a Foursquare chain that
 * isn't second tier is `second` when it has a sit-down category, otherwise `unsure`
 * (chain_unconfirmed); everything else is `keep`.
 */
export function classifyPlace(place: Json): VerifyResult {
  const name = str(place.name) ?? "";
  const refs = categoryRefs(place).filter((c) => c.id || c.name);
  const ids = refs.map((c) => c.id).filter((id): id is string => !!id);
  const categories = refs.map((c) => c.name).filter((n): n is string => !!n);
  const chainNames = arr(place.chains).map(obj).map((c) => str(c?.name)).filter((n): n is string => !!n);
  const chain = arr(place.chains).length > 0;
  const chainName = chainNames[0] ?? null;

  const strictSitDown = ids.some((id) => SIT_DOWN_IDS.has(id));
  const broad = ids.some((id) => BROAD_SIT_DOWN_IDS.has(id));
  // v5: "American Deli", "2 Peachtree Cafe": the broad category with a counter name is counter food.
  const counterName = !strictSitDown && broad && hasCounterName(name);
  // v6: counter categories count by name too, so an unknown id can't make a counter place sit-down.
  const counterCategory = ids.some((id) => VERIFY_UNSURE_IDS.has(id)) || refs.some(isUnsureCategory);
  const counter = ids.some((id) => COUNTER_IDS.has(id)) || counterCategory || refs.some(isDropCategory) || refs.some(isChainDropCategory) || counterName;
  const sitDown = strictSitDown || (!counter && broad);
  const tableService: TableService = sitDown ? "yes" : counter ? "no" : "unknown";
  const result = (dateWorthy: DateWorthy, reason: VerifyReason): VerifyResult =>
    ({ v: 1, match: true, name: name || null, categories, chain, chainName, tableService, dateWorthy, reason });

  const hard = hardDropReason(name, refs, streetAddressOf(place));
  // Never a lead in any role, so no table-service claim either.
  if (hard) return { ...result("drop", hard), tableService: "unknown" };

  if (isBlockedChain(name) || chainNames.some(isBlockedChain)) return result("drop", "chain_counter");
  if (matchesNamePattern(name)) return result("drop", "takeout_only");
  if (refs.some(isDropCategory)) return result("drop", refs.some(isFastFoodCategory) ? "fast_food" : "not_a_venue");
  const secondTier = isSecondTierChain(name) || chainNames.some(isSecondTierChain);
  if ((chain || secondTier) && refs.some(isChainDropCategory)) return result("drop", "chain_counter");
  if (secondTier) return result("second", "second_tier_chain");
  if (!refs.length) return result("unsure", "no_category");
  if (!sitDown && (counterName || counterCategory)) return result("unsure", "unsure_not_lead");
  // A sit-down chain (Gibsons, RPM) is a real date, but ranked behind independents.
  if (chain) return sitDown ? result("second", "second_tier_chain") : result("unsure", "chain_unconfirmed");
  return result("keep", sitDown ? "sit_down" : "date_worthy");
}

// ---------------------------------------------------------------------------------------------
// Lookup and handler

export interface VerifyOutcome {
  result: VerifyResult;
  status: "ok" | "no_key" | "timeout" | "error";
  /** For logs only: the HTTP status and Foursquare's error code. */
  error?: { httpStatus: number | null; providerCode: string | null };
  /** For logs only: the monthly Foursquare cap stopped the lookup (WO-0367); the app sees "error". */
  budget?: boolean;
}

/**
 * Build 21 on a match: override flags (any hour), a culture venue with only a social URL, and with a
 * start, `hoursVerified` and the late verified-only rule. A `drop` stays a `drop`.
 */
export function applyVerifyExtras(
  result: VerifyResult, place: Json, extras: VerifyExtras, overrides: HoursOverrides, asked: { lat: number; lng: number },
): VerifyResult {
  // /verify asks for no coordinates: the asked point is within 150 m of the match, like an override's.
  const lat = num(place.latitude) ?? asked.lat;
  const lng = num(place.longitude) ?? asked.lng;
  const override = result.name ? overrides.find(result.name, lat, lng) : null;
  let out = result;
  if (extras.at) {
    out = { ...out, hoursVerified: verifiedOn(override, nightOf(extras.at)) };
  }
  if (out.dateWorthy === "drop") return out;
  const drop = (reason: VerifyReason): VerifyResult => ({ ...out, dateWorthy: "drop", reason, tableService: "unknown" });
  if (extras.url && !hasDiningCategory(categoryRefs(place)) && hasOnlySocialUrls([extras.url])) return drop("not_a_venue");
  const point = lat !== null && lng !== null ? { lat, lng } : null;
  const kind = result.tableService === "yes" ? "dinner" : "drinks";
  const verdict = lateVerdict(override, extras.at, kind, lastCallFor(stateFor(str(obj(place.location)?.region), point, extras.tz)));
  if (verdict === "blocked") return drop("not_a_venue");
  if (verdict === "unverified" && extras.at && isVerifiedOnlyStart(extras.at.dayMinute)) return drop("unverified_late");
  return out;
}

export async function lookupPlace(
  query: VerifyQuery, deps: { fetch: FetchLike; env: Env; timeoutMs?: number; spend?: FoursquareSpend; overrides?: HoursOverrides },
  extras: VerifyExtras = { at: null, tz: null, url: null },
): Promise<VerifyOutcome> {
  const apiKey = deps.env.FOURSQUARE_API_KEY?.trim();
  if (!apiKey) return { result: noMatch("no_key"), status: "no_key" };
  try {
    // One Pro call under the monthly cap (WO-0367). Over the cap the answer is the usual failure.
    const call = await underBudget(deps.spend ?? sharedFoursquareSpend(), "pro", () => getJson(
      { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? VERIFY_TIMEOUT_MS },
      verifyUrl(query),
      { authorization: `Bearer ${apiKey}`, "x-places-api-version": FOURSQUARE_API_VERSION },
    ));
    if (!call) return { result: noMatch("error"), status: "error", budget: true };
    const body = obj(call.value);
    const results = arr(body?.results);
    const place = pickMatch(query.name, results);
    if (!place) return { result: noMatch("no_match"), status: "ok" };
    const result = applyVerifyExtras(classifyPlace(place), place, extras, deps.overrides ?? sharedHoursOverrides, query);
    // v9: a match sharing a pin with an adult venue or a government building in the same answer drops.
    const pinned = pinDropReasons(results.map(obj)).get(results.indexOf(place));
    if (pinned && result.dateWorthy !== "drop") return { result: { ...result, dateWorthy: "drop", reason: pinned, tableService: "unknown" }, status: "ok" };
    return { result, status: "ok" };
  } catch (error) {
    const status = statusOf(error);
    return { result: noMatch(status), status, error: errorDetail(error) };
  }
}

export interface VerifyDeps {
  fetch: FetchLike;
  env: Env;
  cache: SupplyCache<VerifyOutcome>;
  limiter: RateLimiter;
  log: (line: string) => void;
  timeoutMs?: number;
  /** The monthly Foursquare cap (WO-0367). Defaults to the instance-wide gate. */
  spend?: FoursquareSpend;
  /** Build 21: researched hours and flags (defaults to ./hours-overrides.json). */
  overrides?: HoursOverrides;
  /** For the late rule's clock (defaults to Date.now). */
  now?: () => number;
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", ...headers },
  });
}

/** Logs carry only the outcome: never names, coordinates, the query string or the client address. */
export async function handleVerifyRequest(request: Request, deps: VerifyDeps): Promise<Response> {
  const retryAfter = deps.limiter.consume(trustedClientKey(request));
  if (retryAfter) {
    deps.log(JSON.stringify({ scope: "its-a-date-verify", event: "rate_limited" }));
    return json({ v: 1, error: "Too many requests." }, 429, { "cache-control": "no-store", "retry-after": String(retryAfter) });
  }
  const params = new URL(request.url).searchParams;
  const parsed = parseVerifyQuery(params);
  // Build 21: optional start and tz (as on /leads) and the place's own website.
  const late = parseLateParams(params);
  const url = params.get("url")?.trim().slice(0, 500) || null;
  if (!parsed.ok || !late.ok) {
    deps.log(JSON.stringify({ scope: "its-a-date-verify", event: "bad_input" }));
    return json({ v: 1, error: !parsed.ok ? parsed.error : !late.ok ? late.error : "" }, 400, { "cache-control": "no-store" });
  }
  const extras: VerifyExtras = { at: lateStartOf(late, (deps.now ?? Date.now)()), tz: late.tz, url };
  // No key: answer at once, never cached, so the endpoint works as soon as Blake adds the key.
  if (!deps.env.FOURSQUARE_API_KEY?.trim()) {
    deps.log(JSON.stringify({ scope: "its-a-date-verify", event: "served", status: "no_key" }));
    return json(noMatch("no_key"), 200, { "cache-control": "no-store" });
  }
  // Only answers without Foursquare fields are cached: no match (30 days) and failures (5 minutes).
  const key = verifyKey(parsed.query);
  const hit = deps.cache.peek(key);
  let value: VerifyOutcome;
  let cache: "hit" | "miss";
  if (hit?.fresh) {
    value = hit.value;
    cache = "hit";
  } else {
    value = await lookupPlace(parsed.query, deps, extras);
    cache = "miss";
    if (!value.result.match) deps.cache.set(key, value, value.status === "ok" ? VERIFY_TTL_MS : DEGRADED_MS);
  }
  deps.log(JSON.stringify({
    scope: "its-a-date-verify", event: "served", cache, status: value.status, match: value.result.match, dateWorthy: value.result.dateWorthy,
    ...(cache === "miss" && value.error ? value.error : {}),
    ...(cache === "miss" && value.budget ? { budget: true } : {}),
  }));
  const cacheControl = value.result.match ? VERIFY_MATCH_CACHE_CONTROL : value.status === "ok" ? VERIFY_CACHE_CONTROL : VERIFY_DEGRADED_CACHE_CONTROL;
  return json(value.result, 200, { "cache-control": cacheControl });
}
