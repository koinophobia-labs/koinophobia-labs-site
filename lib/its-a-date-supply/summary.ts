import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import atlanta from "@/lib/its-a-date-ideas/spots/atlanta.json";
import chicago from "@/lib/its-a-date-ideas/spots/chicago.json";
import dallas from "@/lib/its-a-date-ideas/spots/dallas.json";
import detroit from "@/lib/its-a-date-ideas/spots/detroit.json";
import houston from "@/lib/its-a-date-ideas/spots/houston.json";
import losAngeles from "@/lib/its-a-date-ideas/spots/los-angeles.json";
import miami from "@/lib/its-a-date-ideas/spots/miami.json";
import newYorkCity from "@/lib/its-a-date-ideas/spots/new-york-city.json";
import philadelphia from "@/lib/its-a-date-ideas/spots/philadelphia.json";
import washingtonDc from "@/lib/its-a-date-ideas/spots/washington-dc.json";
import { DEGRADED_MS, type RateLimiter, type SupplyCache } from "./cache";
import { normalizeName } from "./date-worthy";
import { FOURSQUARE_ATTR } from "./foursquare";
import { fetchGoogleReviewSummary, type GoogleLookup, type GoogleStatus } from "./google-places";
import { MODEL_TIMEOUT_MS, type BulletModel, type Fact, type ModelBullet } from "./summary-model";
import type { Env, FetchLike } from "./types";
import { lookupPlace, nameSimilarity, parseVerifyQuery, verifyKey, VERIFY_TTL_MS, type VerifyOutcome, type VerifyQuery } from "./verify";

/**
 * GET /api/its-a-date/summary?name=…&lat=…&lng=…&kind=…[&google=0]   (shared/PLACE-SUMMARY.md)
 *
 * Five date bullets built only from facts we may use (our curated spot data, Foursquare Pro fields,
 * the app's kind), written by a small model and checked here, plus Google's AI review summary exactly
 * as Google returns it, beside the bullets and never fed into them. Nothing about the user is sent or
 * logged: logs carry outcomes only, never names, coordinates or the client address.
 */
export const BULLET_COUNT = 5;
export const MAX_BULLET_WORDS = 12;
export const BULLET_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Bullets only (google=0): our own derived text, cached 30 days at the edge. */
export const SUMMARY_CACHE_CONTROL = "s-maxage=2592000, stale-while-revalidate";
export const SUMMARY_DEGRADED_CACHE_CONTROL = "s-maxage=300, stale-while-revalidate";
/** Any response that carries (or could carry) Google content: Google allows no caching of it. */
export const SUMMARY_NO_STORE = "no-store";
const KIND_RE = /^[a-z][a-z -]{0,23}$/;

// ---------------------------------------------------------------------------------------------
// Curated spots (lib/its-a-date-ideas/spots, copied verbatim from date-planner shared/spots)

type VibeAxis = "cozy" | "lively" | "culture" | "play" | "music" | "laughs" | "outdoors" | "fancy";
export interface CuratedSpot {
  id: string;
  name: string;
  area: string | null;
  lat: number | null;
  lng: number | null;
  kinds: string[];
  vibe: Partial<Record<VibeAxis, number>>;
  price: string;
  best: string;
  why: string;
  photogenic?: boolean;
  blackOwned?: boolean;
  dateWorthy: string;
  status: string;
}
type SpotFile = { city: string; spots: CuratedSpot[] };
const FILES = [atlanta, chicago, dallas, detroit, houston, losAngeles, miami, newYorkCity, philadelphia, washingtonDc] as unknown as SpotFile[];

interface IndexedSpot { spot: CuratedSpot; key: string; center: { lat: number; lng: number } | null }

/** Spots and, for spots with no point, the mean point of their city's other spots. */
const INDEX: IndexedSpot[] = FILES.flatMap((file) => {
  const placed = file.spots.filter((s) => typeof s.lat === "number" && typeof s.lng === "number");
  const center = placed.length
    ? { lat: placed.reduce((a, s) => a + (s.lat as number), 0) / placed.length, lng: placed.reduce((a, s) => a + (s.lng as number), 0) / placed.length }
    : null;
  return file.spots.filter((s) => s.status === "open").map((spot) => ({ spot, key: normalizeName(spot.name), center }));
});
export const CURATED_SPOT_COUNT = INDEX.length;
export const CURATED_SPOTS: readonly CuratedSpot[] = INDEX.map((entry) => entry.spot);

export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Within 500 m of a spot's own point; a spot with no point needs the same city (60 km of its center). */
export const CURATED_RADIUS_METERS = 500;
export const CITY_RADIUS_METERS = 60_000;

export function findCuratedSpot(query: VerifyQuery): CuratedSpot | null {
  const key = normalizeName(query.name);
  let best: { spot: CuratedSpot; score: number } | null = null;
  for (const entry of INDEX) {
    const similarity = entry.key === key ? 1 : nameSimilarity(query.name, entry.spot.name);
    if (similarity < 0.8) continue;
    const point = typeof entry.spot.lat === "number" && typeof entry.spot.lng === "number" ? { lat: entry.spot.lat, lng: entry.spot.lng } : null;
    if (point) {
      if (metersBetween(query, point) > CURATED_RADIUS_METERS) continue;
    } else if (!entry.center || metersBetween(query, entry.center) > CITY_RADIUS_METERS) {
      continue;
    }
    const score = similarity + (point ? 0.1 : 0);
    if (!best || score > best.score) best = { spot: entry.spot, score };
  }
  return best?.spot ?? null;
}

// ---------------------------------------------------------------------------------------------
// Facts

const PRICE_WORDS: Record<string, string> = { free: "free", $: "cheap", $$: "moderate", $$$: "pricey", $$$$: "a splurge" };
const KIND_WORDS: Record<string, string> = {
  bistro: "restaurant", cocktailbar: "cocktail bar", winebar: "wine bar", dessertbar: "dessert bar", musicvenue: "music venue",
  craftclass: "craft class", minigolf: "mini golf", darksky: "dark-sky spot", holidaylights: "holiday lights", iceskating: "ice skating",
  gamecafe: "game cafe", farmersmarket: "farmers market", mocktailbar: "mocktail bar", firepit: "fire pit", nightmarket: "night market",
  axe: "axe throwing",
};
const kindWord = (kind: string) => KIND_WORDS[kind] ?? kind;

function vibeText(vibe: CuratedSpot["vibe"]): string | null {
  const axes = Object.entries(vibe).filter((e): e is [VibeAxis, number] => typeof e[1] === "number");
  if (!axes.length) return null;
  return `Vibe scores, 0 to 1: ${axes.sort((a, b) => b[1] - a[1]).map(([axis, score]) => `${axis} ${score}`).join(", ")}`;
}

export function buildFacts(spot: CuratedSpot | null, fsq: VerifyOutcome | null, kind: string | null): Fact[] {
  const facts: Fact[] = [];
  const add = (id: string, source: Fact["source"], text: string | null) => { if (text) facts.push({ id, source, text }); };
  if (spot) {
    add("why", "curated", spot.why);
    add("vibe", "curated", vibeText(spot.vibe));
    add("price", "curated", spot.price ? `Price band: ${spot.price} (${PRICE_WORDS[spot.price] ?? "unknown"})` : null);
    add("best", "curated", spot.best ? `Best time to go: ${spot.best}` : null);
    add("type", "curated", spot.kinds.length ? `Type: ${spot.kinds.map(kindWord).join(", ")}` : null);
    add("area", "curated", spot.area ? `Neighborhood: ${spot.area}` : null);
    add("list", "curated", spot.dateWorthy === "keep" ? "Hand-picked as a date spot" : spot.dateWorthy === "second" ? "A date-worthy chain" : null);
    add("photo", "curated", spot.photogenic ? "Photogenic" : null);
    add("blackOwned", "curated", spot.blackOwned ? "Black-owned" : null);
  }
  const place = fsq?.status === "ok" && fsq.result.match ? fsq.result : null;
  if (place) {
    add("fsqCategories", "foursquare", place.categories.length ? `Categories: ${place.categories.join(", ")}` : null);
    add("fsqChain", "foursquare", place.chain ? `Part of a chain${place.chainName ? `: ${place.chainName}` : ""}` : "Independent, not a chain");
    add("fsqService", "foursquare", place.tableService === "yes" ? "Table service" : place.tableService === "no" ? "Counter service" : null);
  }
  if (kind && !spot) add("kind", "app", `Listed in the app as: ${kind}`);
  return facts;
}

// ---------------------------------------------------------------------------------------------
// Bullets

export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
}

/** Up to 12 words, cut only at a clause break (comma, semicolon, dash). Null when it can't be cut cleanly. */
export function clause(text: string): string | null {
  const t = tidy(text);
  if (wordCount(t) <= MAX_BULLET_WORDS) return t;
  const first = tidy(t.split(/\s*(?:[,;]|\s[-–—]\s)\s*/)[0] ?? "");
  return wordCount(first) >= 3 && wordCount(first) <= MAX_BULLET_WORDS ? first : null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface Bullet { text: string; facts: string[]; source: Fact["source"] }

/** Bullets written straight from the facts, in date-usefulness order. Used with no model key and to fill gaps. */
export function factBullets(spot: CuratedSpot | null, fsq: VerifyOutcome | null, facts: Fact[]): Bullet[] {
  const has = (id: string) => facts.some((f) => f.id === id);
  const out: Bullet[] = [];
  const push = (id: string, text: string | null, extra: string[] = []) => {
    const fact = facts.find((f) => f.id === id);
    if (fact && text) out.push({ text: tidy(text), facts: [id, ...extra], source: fact.source });
  };
  const place = fsq?.status === "ok" && fsq.result.match ? fsq.result : null;
  if (spot) {
    if (has("why")) push("why", clause(spot.why));
    const v = spot.vibe;
    const top = (Object.entries(v) as [VibeAxis, number][]).filter(([axis, s]) => axis !== "lively" && s >= 0.6).sort((a, b) => b[1] - a[1]).slice(0, 2);
    if (has("vibe") && typeof v.lively === "number") {
      if (v.lively >= 0.7) push("vibe", "Buzzy and loud, more party than quiet talk");
      else if (v.lively <= 0.3) push("vibe", top.length ? `Quiet, ${top.map(([a]) => a).join(" and ")}, easy to talk` : "Quiet, easy to talk");
      else if (top.length) push("vibe", `Feels ${top.map(([a]) => a).join(" and ")}`);
    }
    if (has("price")) push("price", spot.price === "free" ? "Free to go" : `${spot.price}, ${PRICE_WORDS[spot.price] ?? "price varies"}`);
    if (has("best")) push("best", clause(`Best time: ${spot.best}`));
    if (has("list")) {
      const firstDate = typeof v.lively === "number" && v.lively <= 0.5 && spot.price !== "$$$$";
      push("list", firstDate ? "Good first date: relaxed, not over the top" : "Hand-picked date spot", firstDate ? ["vibe", "price"].filter(has) : []);
    }
  }
  if (place) {
    if (has("fsqService") && place.tableService === "yes") push("fsqService", "Sit-down, with table service");
    if (has("fsqCategories")) push("fsqCategories", clause(cap(place.categories.slice(0, 2).join(" and "))));
    if (has("fsqChain")) push("fsqChain", !place.chain ? "Independent, not a chain" : place.chainName ? clause(`Part of the ${place.chainName} chain`) : "Part of a chain");
  }
  if (spot) {
    if (has("type")) push("type", clause(cap(spot.kinds.map(kindWord).join(" and "))));
    if (has("area")) push("area", `In ${spot.area}`);
    if (has("photo")) push("photo", "Photogenic, bring your phone");
    if (has("blackOwned")) push("blackOwned", "Black-owned");
  }
  if (has("kind")) push("kind", cap(facts.find((f) => f.id === "kind")!.text.replace("Listed in the app as: ", "")));
  return dedupe(out);
}

function dedupe(bullets: Bullet[]): Bullet[] {
  const seen = new Set<string>();
  return bullets.filter((b) => {
    const key = normalizeName(b.text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A model bullet is kept only when it cites known facts, has 2 to 12 words, and every number or $
 * in it appears in the facts it cites (so it can't invent a price, time or count).
 */
export function checkBullet(bullet: ModelBullet, facts: Fact[]): Bullet | null {
  const text = tidy(bullet.text);
  if (!text || /[\n\r]/.test(bullet.text) || text.length > 90) return null;
  const words = wordCount(text);
  if (words < 2 || words > MAX_BULLET_WORDS) return null;
  const ids = [...new Set(bullet.facts)];
  const cited = ids.map((id) => facts.find((f) => f.id === id));
  if (!ids.length || cited.some((f) => !f)) return null;
  const citedText = cited.map((f) => f!.text.toLowerCase()).join(" ");
  const numbers = text.toLowerCase().match(/\$+|\d+(?:[.:]\d+)?/g) ?? [];
  if (numbers.some((n) => !citedText.includes(n))) return null;
  if (/foursquare|google|gemini|\bscore/i.test(text)) return null;
  const source = cited.some((f) => f!.source === "curated") ? "curated" : cited[0]!.source;
  return { text, facts: ids, source };
}

/** Five bullets when the facts allow: checked model bullets first, then fact bullets for facts not yet used. */
export function finalizeBullets(model: ModelBullet[] | null, fallback: Bullet[], facts: Fact[]): Bullet[] {
  const kept = dedupe((model ?? []).map((b) => checkBullet(b, facts)).filter((b): b is Bullet => !!b)).slice(0, BULLET_COUNT);
  const used = new Set(kept.flatMap((b) => b.facts));
  const fill = fallback.filter((b) => !used.has(b.facts[0]));
  return dedupe([...kept, ...fill]).slice(0, BULLET_COUNT);
}

// ---------------------------------------------------------------------------------------------
// Handler

export type ModelStatus = "ok" | "no_key" | "no_facts" | "fallback" | "error";
export type FoursquareStatus = VerifyOutcome["status"] | "no_match";
export interface BulletOutcome { bullets: Bullet[]; model: ModelStatus }

export interface SummaryResponse {
  v: 1;
  /** `no_key` when ANTHROPIC_API_KEY is missing: the bullets are the plain fact bullets. */
  status: "ok" | "no_key";
  bullets: string[];
  /** Where each bullet's facts came from, parallel to `bullets`. */
  bulletSources: Bullet["source"][];
  google: GoogleLookup["google"];
  /** "Powered by Foursquare" when a bullet rests on Foursquare data, else null. */
  attribution: string | null;
  sources: { id: "curated" | "foursquare" | "model" | "google"; status: string }[];
}

export interface SummaryQuery extends VerifyQuery { kind: string | null; google: boolean }
export type SummaryParse = { ok: true; query: SummaryQuery } | { ok: false; error: string };

export function parseSummaryQuery(params: URLSearchParams): SummaryParse {
  const base = parseVerifyQuery(params);
  if (!base.ok) return base;
  const kindRaw = params.get("kind")?.trim().toLowerCase() ?? "";
  if (kindRaw && !KIND_RE.test(kindRaw)) return { ok: false, error: "kind must be a short word." };
  const googleRaw = params.get("google")?.trim() ?? "";
  if (googleRaw && googleRaw !== "0" && googleRaw !== "1") return { ok: false, error: "google must be 0 or 1." };
  return { ok: true, query: { ...base.query, kind: kindRaw || null, google: googleRaw !== "0" } };
}

export interface SummaryDeps {
  fetch: FetchLike;
  env: Env;
  limiter: RateLimiter;
  /** Our derived bullets, per place and kind, for 30 days. */
  bullets: SupplyCache<BulletOutcome>;
  /** Foursquare Pro lookups, shared rules with /verify. */
  places: SupplyCache<VerifyOutcome>;
  /** Google place IDs only. */
  placeIds: SupplyCache<string | null>;
  model: BulletModel;
  log: (line: string) => void;
  timeoutMs?: number;
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", ...headers },
  });
}

async function foursquare(query: VerifyQuery, deps: SummaryDeps): Promise<VerifyOutcome | null> {
  if (!deps.env.FOURSQUARE_API_KEY?.trim()) return null;
  // Foursquare's self-service terms allow caching only ids (see #106): like /verify, keep only
  // no-match outcomes, which carry no Foursquare fields. A match is looked up again each time.
  const key = verifyKey(query);
  const hit = deps.places.peek(key);
  if (hit?.fresh) return hit.value;
  const outcome = await lookupPlace(query, deps);
  if (!outcome.result.match) deps.places.set(key, outcome, outcome.status === "ok" ? VERIFY_TTL_MS : DEGRADED_MS);
  return outcome;
}

export async function handleSummaryRequest(request: Request, deps: SummaryDeps): Promise<Response> {
  const scope = "its-a-date-summary";
  const retryAfter = deps.limiter.consume(trustedClientKey(request));
  if (retryAfter) {
    deps.log(JSON.stringify({ scope, event: "rate_limited" }));
    return json({ v: 1, error: "Too many requests." }, 429, { "cache-control": "no-store", "retry-after": String(retryAfter) });
  }
  const parsed = parseSummaryQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    deps.log(JSON.stringify({ scope, event: "bad_input" }));
    return json({ v: 1, error: parsed.error }, 400, { "cache-control": "no-store" });
  }
  const query = parsed.query;
  const apiKey = deps.env.ANTHROPIC_API_KEY?.trim() ?? "";

  const googleTask: Promise<GoogleLookup> = query.google
    ? fetchGoogleReviewSummary(query, { fetch: deps.fetch, env: deps.env, placeIds: deps.placeIds, timeoutMs: deps.timeoutMs })
    : Promise.resolve({ status: "skipped" as GoogleStatus, google: null });

  const spot = findCuratedSpot(query);
  const fsq = await foursquare(query, deps);
  const fsqStatus: FoursquareStatus | "no_key" = !fsq ? "no_key" : fsq.status === "ok" && !fsq.result.match ? "no_match" : fsq.status;
  const facts = buildFacts(spot, fsq, query.kind);
  const fallback = factBullets(spot, fsq, facts);
  const fsqSettled = fsqStatus === "ok" || fsqStatus === "no_match" || fsqStatus === "no_key";

  let outcome: BulletOutcome;
  if (!facts.length) {
    outcome = { bullets: [], model: "no_facts" };
  } else if (!apiKey) {
    // No key: answer at once from the facts, never cached, so bullets upgrade as soon as Blake adds it.
    outcome = { bullets: fallback.slice(0, BULLET_COUNT), model: "no_key" };
  } else {
    const key = `${verifyKey(query)}|${query.kind ?? ""}`;
    // Bullets written from Foursquare facts can't be cached either (#106): only curated-only bullets are.
    const usesFsqFacts = facts.some((fact) => fact.id.startsWith("fsq"));
    const cacheOrRun = usesFsqFacts
      ? async (_key: string, load: () => Promise<{ value: BulletOutcome; ttl: number }>) => ({ value: (await load()).value })
      : (cacheKey: string, load: () => Promise<{ value: BulletOutcome; ttl: number }>) => deps.bullets.get(cacheKey, load);
    ({ value: outcome } = await cacheOrRun(key, async () => {
      try {
        const answer = await deps.model({ name: query.name, facts }, { apiKey, timeoutMs: deps.timeoutMs ?? MODEL_TIMEOUT_MS });
        const bullets = finalizeBullets(answer, fallback, facts);
        const model: ModelStatus = answer ? "ok" : "fallback";
        return { value: { bullets, model }, ttl: model === "ok" && fsqSettled ? BULLET_TTL_MS : DEGRADED_MS };
      } catch {
        return { value: { bullets: fallback.slice(0, BULLET_COUNT), model: "error" }, ttl: DEGRADED_MS };
      }
    }));
  }

  const google = await googleTask;
  const usesFoursquare = outcome.bullets.some((b) => b.source === "foursquare" || b.facts.some((id) => id.startsWith("fsq")));
  const body: SummaryResponse = {
    v: 1,
    status: apiKey ? "ok" : "no_key",
    bullets: outcome.bullets.map((b) => b.text),
    bulletSources: outcome.bullets.map((b) => b.source),
    google: google.google,
    attribution: usesFoursquare ? FOURSQUARE_ATTR : null,
    sources: [
      { id: "curated", status: spot ? "ok" : "no_match" },
      { id: "foursquare", status: fsqStatus },
      { id: "model", status: outcome.model },
      { id: "google", status: google.status },
    ],
  };
  deps.log(JSON.stringify({
    scope, event: "served", curated: !!spot, foursquare: fsqStatus, model: outcome.model, google: google.status, bullets: body.bullets.length,
  }));
  const steady = outcome.model === "ok" || outcome.model === "no_facts";
  const cacheControl = query.google ? SUMMARY_NO_STORE : !apiKey ? SUMMARY_NO_STORE : steady && fsqSettled ? SUMMARY_CACHE_CONTROL : SUMMARY_DEGRADED_CACHE_CONTROL;
  return json(body, 200, { "cache-control": cacheControl });
}
