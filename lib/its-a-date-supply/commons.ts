import { ProviderError, ProviderTimeout, arr, getJson, num, obj, str, statusOf, type Json } from "./http";
import type { FetchLike, ImgCredit, SupplyKind } from "./types";

export type { ImgCredit };

/**
 * Free place photos from Wikimedia Commons (contract: date-planner shared/SUPPLY-API.md,
 * "Place photos: free sources only"). Two Action API calls per lookup: a geosearch for files
 * (namespace 6) around the venue, then one batched imageinfo + extmetadata call for the license,
 * author and an 800 px thumbnail. Matching is strict so a stranger's photo never stands in for
 * a venue; no match means `img: null` and the apps show the painting for that kind.
 */
export const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
/** Wikimedia API etiquette: a descriptive User-Agent with a contact. Generic site contact only. */
export const COMMONS_USER_AGENT = "ItsADatePhotoProxy/1.0 (https://koinophobialabs.com/its-a-date; place photos for the It's a Date app)";
/** Photos are fetched off the supply path (background fill) and by /photo, so 6 s is affordable. */
export const PHOTO_TIMEOUT_MS = 6000;
export const THUMB_WIDTH = 800;
/** Dense landmarks have dozens of skyline shots taken from them; 100 reaches the files of them. */
const GEOSEARCH_LIMIT = 100;
/** imageinfo takes at most 50 page ids per request: one batch. */
const IMAGEINFO_BATCH = 50;

/** Strict kinds need the place's distinctive name words within 60 m. */
export const STRICT_RADIUS_M = 60;
/** Landmark kinds take the nearest file within 100 m whose title shares a name word. */
export const LANDMARK_RADIUS_M = 100;
/**
 * Parks and beaches only: with no name match, a file this close is still used. Commons
 * coordinates are usually where the camera stood, so near a landmark this picks views taken
 * *from* it; in a park or on a beach the view from the spot is the place.
 */
export const PARK_BEACH_NEAR_M = 40;
/**
 * Outdoors, arts, festival and sports use the landmark rule. Everything else, including
 * music, comedy, theatre and film, uses the strict 60 m name rule.
 */
const LANDMARK_KINDS = new Set<SupplyKind>(["outdoors", "arts", "festival", "sports"]);
/**
 * v5 (FIXES-BUILD-12 S5): food and drinks venues need their full name in the file title, as one
 * run of words. The description never counts: "Denver, Colorado (2025) - 156" (a skyline) was
 * Stellar Jay's photo and "Seattle - Bottom of Yesler Way, 1916" was Al Boccalino's.
 */
export const FULL_NAME_KINDS = new Set<SupplyKind>(["food", "drinks"]);

export interface PhotoResult { img: string | null; imgCredit: ImgCredit | null }
export interface PhotoQuery {
  lat: number;
  lng: number;
  name: string;
  kind: SupplyKind | null;
  /** The place's city or neighbourhood when known (supply items); its words are not name words. */
  area?: string | null;
  /**
   * The place's id when its name and point came from Foursquare ("fsq:…"). The photo cache keys
   * such places by the id alone, since Foursquare allows caching only ids (WO-0366).
   */
  cacheId?: string;
}
export type PhotoOutcome = PhotoResult & { status: "ok" | "timeout" | "error" };
export const NO_PHOTO: PhotoResult = { img: null, imgCredit: null };

export interface CommonsContext { fetch: FetchLike; timeoutMs?: number; now?: () => number; gate?: CommonsGate }

// ---------------------------------------------------------------------------------------------
// Load: at most 3 concurrent Commons calls per instance, and a shared back-off on "too busy"

export const MAX_CONCURRENT = 3;
/** Back-offs of 0.5, 1 and 2 s still fit the 6 s budget. */
const BUSY_RETRIES = 3;
const BUSY_CODES = new Set(["cirrussearch-too-busy-error", "ratelimited", "maxlag", "readonly"]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class CommonsGate {
  private active = 0;
  private peakActive = 0;
  private readonly waiting: (() => void)[] = [];
  private busyUntil = 0;

  constructor(readonly max = MAX_CONCURRENT, readonly backoffMs = 500, private readonly now: () => number = Date.now) {}

  /** The most calls that were ever in flight at once (for tests). */
  get peak(): number { return this.peakActive; }

  /** Runs one call when a slot frees up; waiting past the deadline is a timeout. */
  async run<T>(deadline: number, task: () => Promise<T>): Promise<T> {
    await this.acquire(deadline);
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  /** Every lookup waits out the cool-down after any "too busy" answer. */
  async cooldown(deadline: number): Promise<void> {
    const wait = this.busyUntil - this.now();
    if (wait <= 0) return;
    if (this.now() + wait >= deadline) throw new ProviderTimeout();
    await sleep(wait);
  }

  /** Exponential: backoffMs, then twice that. */
  backoff(attempt: number): void {
    this.busyUntil = Math.max(this.busyUntil, this.now() + this.backoffMs * 2 ** attempt);
  }

  private acquire(deadline: number): Promise<void> {
    if (this.active < this.max) {
      this.take();
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const start = () => {
        clearTimeout(timer);
        this.take();
        resolve();
      };
      const timer = setTimeout(() => {
        const index = this.waiting.indexOf(start);
        if (index >= 0) this.waiting.splice(index, 1);
        reject(new ProviderTimeout());
      }, Math.max(0, deadline - this.now()));
      this.waiting.push(start);
    });
  }

  private take() {
    this.active += 1;
    this.peakActive = Math.max(this.peakActive, this.active);
  }

  private release() {
    this.active -= 1;
    this.waiting.shift()?.();
  }
}

/** One gate per server instance, shared by the supply fill and /photo. */
export const COMMONS_GATE = new CommonsGate();

// ---------------------------------------------------------------------------------------------
// Words

/** Lowercase ASCII words; apostrophes join ("Joe's" -> "joes"), diacritics are dropped. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Words that say what kind of place it is rather than which place it is. A file sharing only
 * these ("park", "bar", "museum") is not a name match.
 */
const STOPWORDS = new Set([
  // articles and joiners in a few languages
  "the", "a", "an", "of", "and", "at", "on", "in", "by", "for", "to", "n", "y", "la", "le", "les", "el", "los", "las",
  "de", "del", "du", "des", "da", "di", "au", "aux", "il", "lo", "der", "die", "das", "und",
]);
const GENERIC = new Set([
  ...STOPWORDS,
  // venue types
  "bar", "bars", "pub", "tavern", "lounge", "saloon", "taproom", "tap", "brewery", "brewing", "brewpub", "winery",
  "wine", "beer", "cocktail", "cocktails", "spirits", "distillery",
  "restaurant", "restaurants", "cafe", "coffee", "tea", "kitchen", "grill", "bistro", "brasserie", "trattoria",
  "osteria", "diner", "eatery", "cantina", "taqueria", "pizzeria", "pizza", "bakery", "deli", "steakhouse",
  "sushi", "ramen", "bbq", "barbecue", "tacos", "taco", "burger", "burgers", "noodle", "noodles",
  "house", "room", "club", "inn", "hotel", "shop", "store", "market", "co", "company", "inc", "llc", "ltd",
  "arcade", "games", "game", "gaming", "bowling", "lanes", "lane", "billiards", "karaoke",
  "studio", "studios", "school", "academy", "class", "classes", "workshop", "lab",
  "park", "parks", "garden", "gardens", "museum", "gallery", "galleries", "art", "arts", "center", "centre",
  "theatre", "theater", "hall", "stadium", "arena", "field", "ballpark", "plaza", "square", "beach", "trail",
  "festival", "fest", "fair", "pier", "zoo", "conservatory", "venue",
  "street", "st", "avenue", "ave", "road", "rd", "boulevard", "blvd", "north", "south", "east", "west",
]);

/**
 * City and region words: half the files near the Art Institute of Chicago say "Chicago", so
 * "chicago" never makes a name match. US states, large cities, "downtown" and the like, plus
 * the place's own area when the caller knows it.
 */
const REGION = new Set([
  "downtown", "uptown", "midtown", "city", "county", "state", "states", "united", "usa", "us", "america", "american",
  "metro", "district", "neighborhood", "neighbourhood", "greater", "historic", "town", "village",
  // states
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia",
  "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland",
  "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "hampshire",
  "jersey", "mexico", "york", "carolina", "dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode", "tennessee",
  "texas", "utah", "vermont", "virginia", "washington", "wisconsin", "wyoming",
  // large cities and boroughs
  "chicago", "houston", "phoenix", "philadelphia", "dallas", "austin", "jacksonville", "columbus", "charlotte",
  "indianapolis", "seattle", "denver", "boston", "nashville", "detroit", "portland", "memphis", "louisville",
  "baltimore", "milwaukee", "albuquerque", "tucson", "fresno", "sacramento", "atlanta", "omaha", "raleigh", "miami",
  "oakland", "minneapolis", "tulsa", "cleveland", "wichita", "orleans", "tampa", "honolulu", "pittsburgh", "cincinnati",
  "brooklyn", "manhattan", "queens", "bronx", "nyc", "francisco", "angeles", "diego", "vegas", "toronto", "london",
  "paris", "evanston",
]);

function regionOf(area?: string | null): Set<string> {
  return area ? new Set([...REGION, ...words(area)]) : REGION;
}

/**
 * Landmark kinds: the words that pick this place out, without venue-type words ("park",
 * "museum") or city and region words ("chicago", "downtown", the place's area).
 */
export function distinctiveWords(name: string, area?: string | null): string[] {
  const region = regionOf(area);
  return [...new Set(words(name).filter((w) => w.length > 1 && !GENERIC.has(w) && !region.has(w)))];
}

/**
 * How a landmark title must match:
 * - one distinctive word ("Wrigley Field"): that word;
 * - two or more ("Cloud Gate", "Jay Pritzker Pavilion"): at least two of them, so a file that
 *   only says "cloud" never stands in;
 * - none ("Field Museum", "Chicago Theatre"): every word of the name.
 */
export function landmarkMatch(name: string, area?: string | null): { words: string[]; need: number } {
  const distinct = distinctiveWords(name, area);
  if (distinct.length === 1) return { words: distinct, need: 1 };
  if (distinct.length >= 2) return { words: distinct, need: 2 };
  const all = [...new Set(words(name).filter((w) => w.length > 1 && !STOPWORDS.has(w)))];
  return { words: all, need: all.length };
}

/** Parks and beaches, by name ("Maggie Daley Park", "Oak Street Beach"). */
export function isParkOrBeach(name: string): boolean {
  return words(name).some((w) => w === "park" || w === "parks" || w === "beach" || w === "beaches");
}

/**
 * Strict kinds: every name word except articles, so "Lantern Arcade" needs "lantern" and
 * "arcade" and a "Lantern Bar" photo next door never stands in. A name made only of
 * venue-type words ("The Bar") has nothing distinctive and never matches.
 */
export function strictWords(name: string, area?: string | null): string[] {
  if (!distinctiveWords(name, area).length) return [];
  return [...new Set(words(name).filter((w) => w.length > 1 && !STOPWORDS.has(w)))];
}

const PEOPLE_WORDS = new Set([
  "portrait", "portraits", "selfie", "selfies", "wedding", "weddings", "bride", "groom", "bridal", "engagement",
  "headshot", "headshots", "people", "person", "family", "couple", "man", "woman", "men", "women", "boy", "girl",
  "boys", "girls", "kid", "kids", "child", "children", "baby", "me", "myself", "friends", "posing", "cosplay",
  "mugshot", "birthday", "graduation", "prom", "concert", "concerts", "performing", "performs", "live",
]);
const LOGO_MAP_WORDS = new Set([
  "logo", "logos", "wordmark", "emblem", "icon", "seal", "badge", "flag", "crest", "coat",
  "map", "maps", "mapa", "karte", "carte", "plan", "plans", "floorplan", "diagram", "locator", "chart", "blueprint",
  "screenshot",
  // not the place as a visitor would see it
  "closure", "closed", "notice", "covid", "construction", "demolition", "protest", "rally", "damage", "fire",
]);
const PEOPLE_CATEGORY = /\b(living people|people|portraits?|selfies?|weddings?|men|women|children|families)\b/i;
const LOGO_MAP_CATEGORY = /\b(logos?|maps?|wordmarks?|coats? of arms|flags?|diagrams?|floor plans?|icons?)\b/i;
/** Commons serves thumbnails from both hosts (thumb.wikimedia.org since 2026). */
const THUMB_HOSTS = ["upload.wikimedia.org", "thumb.wikimedia.org"];
const IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The file title as words, without "File:" and the extension. */
export function titleWords(title: string): string[] {
  return words(title.replace(/^File:/i, "").replace(/\.[a-z0-9]{2,5}$/i, ""));
}

/**
 * People, logos and maps. Filter words that are part of the place's own name are ignored
 * ("Girl & the Goat" is a restaurant, not a portrait).
 */
export function suggestsPeopleLogoOrMap(title: string, placeName: string): boolean {
  const own = new Set(words(placeName));
  if (titleWords(title).some((w) => !own.has(w) && (PEOPLE_WORDS.has(w) || LOGO_MAP_WORDS.has(w)))) return true;
  return looksLikePersonAt(title, own);
}

/**
 * "Billy Joel at Wrigley (123).jpg": two or three capitalised words that aren't the place's own
 * name, then "at". Usually a person (a performer, a visitor) photographed at the place.
 */
function looksLikePersonAt(title: string, own: Set<string>): boolean {
  const bare = title.replace(/^File:/i, "").replace(/\.[a-z0-9]{2,5}$/i, "");
  const m = /^([A-Z][a-zÀ-ɏ'’.-]+(?: [A-Z][a-zÀ-ɏ'’.-]+){1,2}) (?:at|@) /.exec(bare);
  if (!m) return false;
  const lead = words(m[1]);
  return lead.every((w) => !own.has(w) && !GENERIC.has(w));
}

/**
 * Words that describe the photo's subject. A view "from Cloud Gate" is a photo of something
 * else, so name words after "from" don't count.
 */
export function subjectWords(title: string): string[] {
  const all = titleWords(title);
  const from = all.indexOf("from");
  return from > 0 ? all.slice(0, from) : all;
}

/** Leading articles and "and"/"&" don't have to appear ("Girl & the Goat" = "Girl and the Goat"). */
const LEADING_ARTICLES = new Set(["the", "a", "an"]);
const FULL_NAME_SKIP = new Set(["and", "n"]);

/**
 * The venue's full name as title words: the name before any location suffix (", 181 W Madison",
 * " - Wicker Park"), without a leading article or "and". Empty when nothing in it is distinctive
 * ("The Bar"), so such a name never matches.
 */
export function fullNameWords(name: string, area?: string | null): string[] {
  const base = name.split(/\s*(?:,|\s[-–—]\s|\()/)[0] || name;
  if (!distinctiveWords(base, area).length) return [];
  const all = words(base).filter((w) => !FULL_NAME_SKIP.has(w));
  while (all.length > 1 && LEADING_ARTICLES.has(all[0])) all.shift();
  return all;
}

/** The title's subject words contain the full name as one run ("Stellar Jay bar interior.jpg"). */
export function titleHasFullName(title: string, name: string, area?: string | null): boolean {
  const need = fullNameWords(name, area);
  if (!need.length) return false;
  const have = subjectWords(title).filter((w) => !FULL_NAME_SKIP.has(w));
  for (let i = 0; i + need.length <= have.length; i += 1) {
    if (need.every((w, j) => have[i + j] === w)) return true;
  }
  return false;
}

/** Skylines, city views and street scenes are never a food or drinks venue's photo. */
const SCENE_WORDS = new Set([
  "skyline", "skylines", "cityscape", "cityscapes", "panorama", "panoramic", "aerial", "aerials", "overview", "vista",
  "streetscape", "streetscapes", "intersection", "looking", "view", "views",
]);
/** A year before 1990 in the title is a historic photo ("…Yesler Way, 1916"), not the venue today. */
const HISTORIC_YEAR = /(?:^|[^0-9])(1[5-8][0-9]{2}|19[0-8][0-9])(?:[^0-9]|$)/;

export function looksLikeSceneOrHistoric(title: string, placeName: string): boolean {
  const own = new Set(words(placeName));
  const bare = title.replace(/^File:/i, "").replace(/\.[a-z0-9]{2,5}$/i, "");
  if (HISTORIC_YEAR.test(bare.replace(/\(\d{6,}\)/g, ""))) return true;
  return titleWords(title).some((w) => !own.has(w) && SCENE_WORDS.has(w));
}

// ---------------------------------------------------------------------------------------------
// Licenses and credit

const metaValue = (meta: Json | null, key: string): string | null => str(obj(meta?.[key])?.value);

/**
 * Only CC0, public domain, CC BY and CC BY-SA (any version or port). Anything else, including
 * NC/ND, GFDL-only, Free Art and fair use, is skipped. Returns the display name or null.
 */
export function allowedLicense(meta: Json | null): string | null {
  if (metaValue(meta, "NonFree")?.toLowerCase() === "true") return null;
  const code = (metaValue(meta, "License") ?? "").toLowerCase();
  const short = metaValue(meta, "LicenseShortName") ?? "";
  const shortLower = short.toLowerCase();
  const codeOk = /^cc0(-1\.0)?$/.test(code) || /^pd(-[a-z0-9-]+)?$/.test(code) || /^cc-by(-sa)?-\d(\.\d)?(-[a-z]{2,})*$/.test(code);
  const codeBad = /(^|-)(nc|nd)(-|$)/.test(code);
  const shortOk = /^(cc0|cc zero|public domain|pd\b)/.test(shortLower) || /^cc by(-sa)? \d(\.\d)?\b/.test(shortLower);
  const shortBad = /\b(nc|nd)\b/.test(shortLower) || /non-?commercial|no ?deriv/.test(shortLower);
  if (codeBad || shortBad) return null;
  if (code ? !codeOk : !shortOk) return null;
  if (short && shortOk) return short.replace(/\s+/g, " ").trim();
  if (/^cc0/.test(code)) return "CC0";
  if (/^pd/.test(code)) return "Public domain";
  const m = /^cc-by(-sa)?-(\d(?:\.\d)?)/.exec(code);
  return m ? `CC BY${m[1] ? "-SA" : ""} ${m[2]}` : null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

/** Strips HTML tags and decodes entities: extmetadata Artist is often a link or a span. */
export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (all, entity: string) => {
      const e = entity.toLowerCase();
      if (e.startsWith("#x")) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (e.startsWith("#")) return String.fromCodePoint(Number(e.slice(1)));
      return ENTITIES[e] ?? all;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function isPublicDomainish(license: string): boolean {
  return /^(cc0|public domain|pd)/i.test(license);
}

function httpsOn(value: unknown, hosts: string[]): string | null {
  const s = str(value);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && hosts.includes(u.hostname) ? s : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Requests

export function geosearchUrl(lat: number, lng: number, radius: number): string {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    list: "geosearch",
    gscoord: `${lat.toFixed(4)}|${lng.toFixed(4)}`,
    gsradius: String(radius),
    gsnamespace: "6",
    gslimit: String(GEOSEARCH_LIMIT),
  });
  return `${COMMONS_API}?${params}`;
}

export function imageinfoUrl(pageIds: number[]): string {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    pageids: pageIds.join("|"),
    prop: "imageinfo",
    iiprop: "url|mime|extmetadata",
    iiurlwidth: String(THUMB_WIDTH),
    iiextmetadatafilter: "License|LicenseShortName|NonFree|Artist|ImageDescription|ObjectName|Categories|Restrictions",
    iiextmetadatalanguage: "en",
  });
  return `${COMMONS_API}?${params}`;
}

const HEADERS = { "user-agent": COMMONS_USER_AGENT, "api-user-agent": COMMONS_USER_AGENT };

interface GeoHit { pageid: number; title: string; dist: number }

/**
 * One Action API call through the gate. The API reports failures as HTTP 200 + {error}; a
 * "too busy" answer (or HTTP 429/503) backs off every lookup on this instance and retries while
 * the deadline allows.
 */
async function callCommons(url: string, ctx: CommonsContext, gate: CommonsGate, deadline: number, now: () => number): Promise<unknown> {
  for (let attempt = 0; ; attempt += 1) {
    await gate.cooldown(deadline);
    if (deadline - now() <= 0) throw new ProviderTimeout();
    let busy: boolean;
    try {
      const body = await gate.run(deadline, () => getJson({ fetch: ctx.fetch, env: {}, timeoutMs: Math.max(1, deadline - now()) }, url, HEADERS));
      const error = obj(obj(body)?.error);
      if (!error) return body;
      busy = BUSY_CODES.has(str(error.code) ?? "");
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      busy = error.httpStatus === 429 || error.httpStatus === 503;
    }
    if (!busy || attempt >= BUSY_RETRIES) throw new ProviderError(200);
    gate.backoff(attempt);
  }
}

function geoHits(body: unknown): GeoHit[] {
  return arr(obj(obj(body)?.query)?.geosearch)
    .map(obj)
    .map((hit) => ({ pageid: num(hit?.pageid), title: str(hit?.title), dist: num(hit?.dist) }))
    .filter((h): h is GeoHit => h.pageid !== null && !!h.title && h.dist !== null && h.dist >= 0)
    .sort((a, b) => a.dist - b.dist);
}

// ---------------------------------------------------------------------------------------------
// Matching

type Rule = "fullName" | "strict" | "landmark";
export const ruleFor = (kind: SupplyKind | null): Rule =>
  kind && FULL_NAME_KINDS.has(kind) ? "fullName" : kind && LANDMARK_KINDS.has(kind) ? "landmark" : "strict";

interface Candidate extends GeoHit { titleMatch: boolean; nearOnly: boolean }

/** Title-level screening before imageinfo, so the batch only carries files that could win. */
export function screen(hits: GeoHit[], query: PhotoQuery): Candidate[] {
  const rule = ruleFor(query.kind);
  const distinct = strictWords(query.name, query.area);
  const landmark = landmarkMatch(query.name, query.area);
  const nearFallback = query.kind === "outdoors" && isParkOrBeach(query.name);
  const out: Candidate[] = [];
  for (const hit of hits) {
    if (suggestsPeopleLogoOrMap(hit.title, query.name)) continue;
    const t = new Set(subjectWords(hit.title));
    if (rule === "fullName") {
      if (hit.dist > STRICT_RADIUS_M || looksLikeSceneOrHistoric(hit.title, query.name)) continue;
      if (titleHasFullName(hit.title, query.name, query.area)) out.push({ ...hit, titleMatch: true, nearOnly: false });
    } else if (rule === "strict") {
      if (!distinct.length || hit.dist > STRICT_RADIUS_M) continue;
      // The description can supply the words, so every file in range goes to imageinfo.
      out.push({ ...hit, titleMatch: distinct.every((w) => t.has(w)), nearOnly: false });
    } else {
      if (hit.dist > LANDMARK_RADIUS_M) continue;
      const titleMatch = landmark.words.length > 0 && landmark.words.filter((w) => t.has(w)).length >= landmark.need;
      const nearOnly = !titleMatch && nearFallback && hit.dist <= PARK_BEACH_NEAR_M;
      if (titleMatch || nearOnly) out.push({ ...hit, titleMatch, nearOnly });
    }
  }
  // Name matches first so the park/beach fallback files never crowd them out of the one batch.
  return [...out.filter((c) => c.titleMatch), ...out.filter((c) => !c.titleMatch)].slice(0, IMAGEINFO_BATCH);
}

interface FileInfo { thumb: string; page: string; license: string; author: string | null; text: string[]; categories: string; restrictions: string; mime: string }

function fileInfos(body: unknown): Map<number, FileInfo> {
  const out = new Map<number, FileInfo>();
  for (const raw of arr(obj(obj(body)?.query)?.pages)) {
    const page = obj(raw);
    const id = num(page?.pageid);
    const info = obj(arr(page?.imageinfo)[0]);
    if (id === null || !info) continue;
    const meta = obj(info.extmetadata);
    const license = allowedLicense(meta);
    const thumb = httpsOn(info.thumburl, THUMB_HOSTS);
    const pageUrl = httpsOn(info.descriptionurl, ["commons.wikimedia.org"]);
    if (!license || !thumb || !pageUrl) continue;
    const artist = metaValue(meta, "Artist");
    const author = artist ? stripHtml(artist).slice(0, 120) || null : null;
    const description = [metaValue(meta, "ImageDescription"), metaValue(meta, "ObjectName")].filter((s): s is string => !!s).map(stripHtml).join(" ");
    out.set(id, {
      thumb,
      page: pageUrl,
      license,
      author,
      text: words(description),
      categories: metaValue(meta, "Categories") ?? "",
      restrictions: (metaValue(meta, "Restrictions") ?? "").toLowerCase(),
      mime: str(info.mime) ?? "",
    });
  }
  return out;
}

function acceptable(info: FileInfo): boolean {
  if (!IMAGE_MIME.has(info.mime)) return false;
  // Personality rights mean an identifiable person; trademarks are usually logos.
  if (/personality|trademark/.test(info.restrictions)) return false;
  if (PEOPLE_CATEGORY.test(info.categories) || LOGO_MAP_CATEGORY.test(info.categories)) return false;
  // CC BY and BY-SA require naming the author; only public domain and CC0 may go without.
  if (!info.author && !isPublicDomainish(info.license)) return false;
  return true;
}

/** Picks the winning file, or null. Exported for tests. */
export function choose(candidates: Candidate[], infos: Map<number, FileInfo>, query: PhotoQuery): PhotoResult {
  const rule = ruleFor(query.kind);
  const distinct = strictWords(query.name, query.area);
  const usable = candidates.filter((c) => {
    const info = infos.get(c.pageid);
    return !!info && acceptable(info);
  }).sort((a, b) => a.dist - b.dist);
  let pick: Candidate | undefined;
  if (rule === "fullName") {
    pick = usable.find((c) => c.titleMatch);
  } else if (rule === "strict") {
    pick = usable.find((c) => c.titleMatch || distinct.every((w) => (infos.get(c.pageid) as FileInfo).text.includes(w)));
  } else {
    pick = usable.find((c) => c.titleMatch) ?? usable.find((c) => c.nearOnly);
  }
  if (!pick) return NO_PHOTO;
  const info = infos.get(pick.pageid) as FileInfo;
  return { img: info.thumb, imgCredit: { author: info.author ?? "Unknown author", license: info.license, url: info.page } };
}

/**
 * Looks up one place. Never throws: a slow Commons gives `timeout`, anything else `error`,
 * and both come back with nulls. The whole lookup (both calls, queueing for the gate and any
 * back-off) shares one deadline.
 */
export async function findCommonsPhoto(query: PhotoQuery, ctx: CommonsContext): Promise<PhotoOutcome> {
  const timeoutMs = ctx.timeoutMs ?? PHOTO_TIMEOUT_MS;
  const now = ctx.now ?? Date.now;
  const deadline = now() + timeoutMs;
  const rule = ruleFor(query.kind);
  if (rule === "strict" && !strictWords(query.name, query.area).length) return { ...NO_PHOTO, status: "ok" };
  if (rule === "fullName" && !fullNameWords(query.name, query.area).length) return { ...NO_PHOTO, status: "ok" };
  const gate = ctx.gate ?? COMMONS_GATE;
  try {
    const radius = rule === "landmark" ? LANDMARK_RADIUS_M : STRICT_RADIUS_M;
    const hits = geoHits(await callCommons(geosearchUrl(query.lat, query.lng, radius), ctx, gate, deadline, now));
    const candidates = screen(hits, query);
    if (!candidates.length) return { ...NO_PHOTO, status: "ok" };
    const infos = fileInfos(await callCommons(imageinfoUrl(candidates.map((c) => c.pageid)), ctx, gate, deadline, now));
    return { ...choose(candidates, infos, query), status: "ok" };
  } catch (error) {
    return { ...NO_PHOTO, status: statusOf(error) };
  }
}
