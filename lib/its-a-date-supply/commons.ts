import { ProviderError, arr, getJson, num, obj, str, statusOf, type Json } from "./http";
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
export const PHOTO_TIMEOUT_MS = 3000;
export const THUMB_WIDTH = 800;
/** Dense landmarks have dozens of skyline shots taken from them; 100 reaches the files of them. */
const GEOSEARCH_LIMIT = 100;
/** imageinfo takes at most 50 page ids per request: one batch. */
const IMAGEINFO_BATCH = 50;

/** Strict kinds need the place's distinctive name words within 60 m. */
export const STRICT_RADIUS_M = 60;
/** Landmark kinds take the nearest file within 100 m whose title shares a name word. */
export const LANDMARK_RADIUS_M = 100;
/** Outdoors only: with no name match, a file this close is still used. */
export const OUTDOORS_NEAR_M = 40;
const LANDMARK_KINDS = new Set<SupplyKind>(["outdoors", "arts", "festival", "sports"]);

export interface PhotoResult { img: string | null; imgCredit: ImgCredit | null }
export interface PhotoQuery { lat: number; lng: number; name: string; kind: SupplyKind | null }
export type PhotoOutcome = PhotoResult & { status: "ok" | "timeout" | "error" };
export const NO_PHOTO: PhotoResult = { img: null, imgCredit: null };

export interface CommonsContext { fetch: FetchLike; timeoutMs?: number; now?: () => number }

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

/** Landmark kinds: the words that pick this place out, without venue-type words ("park", "museum"). */
export function distinctiveWords(name: string): string[] {
  return [...new Set(words(name).filter((w) => w.length > 1 && !GENERIC.has(w)))];
}

/**
 * How a landmark title must match: any distinctive word, or, for a name made only of
 * venue-type words ("Field Museum"), all of its words.
 */
export function landmarkMatch(name: string): { words: string[]; all: boolean } {
  const distinct = distinctiveWords(name);
  if (distinct.length) return { words: distinct, all: false };
  return { words: [...new Set(words(name).filter((w) => w.length > 1 && !STOPWORDS.has(w)))], all: true };
}

/**
 * Strict kinds: every name word except articles, so "Lantern Arcade" needs "lantern" and
 * "arcade" and a "Lantern Bar" photo next door never stands in. A name made only of
 * venue-type words ("The Bar") has nothing distinctive and never matches.
 */
export function strictWords(name: string): string[] {
  if (!distinctiveWords(name).length) return [];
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

/** The Action API reports failures (e.g. "cirrussearch-too-busy-error") as HTTP 200 + {error}. */
function checkBody(body: unknown): unknown {
  if (obj(obj(body)?.error)) throw new ProviderError(200);
  return body;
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

type Rule = "strict" | "landmark";
export const ruleFor = (kind: SupplyKind | null): Rule => (kind && LANDMARK_KINDS.has(kind) ? "landmark" : "strict");

interface Candidate extends GeoHit { titleMatch: boolean; nearOnly: boolean }

/** Title-level screening before imageinfo, so the batch only carries files that could win. */
export function screen(hits: GeoHit[], query: PhotoQuery): Candidate[] {
  const rule = ruleFor(query.kind);
  const distinct = strictWords(query.name);
  const landmark = landmarkMatch(query.name);
  const out: Candidate[] = [];
  for (const hit of hits) {
    if (suggestsPeopleLogoOrMap(hit.title, query.name)) continue;
    const t = new Set(subjectWords(hit.title));
    if (rule === "strict") {
      if (!distinct.length || hit.dist > STRICT_RADIUS_M) continue;
      // The description can supply the words, so every file in range goes to imageinfo.
      out.push({ ...hit, titleMatch: distinct.every((w) => t.has(w)), nearOnly: false });
    } else {
      if (hit.dist > LANDMARK_RADIUS_M) continue;
      const titleMatch = landmark.words.length > 0 && (landmark.all ? landmark.words.every((w) => t.has(w)) : landmark.words.some((w) => t.has(w)));
      const nearOnly = !titleMatch && query.kind === "outdoors" && hit.dist <= OUTDOORS_NEAR_M;
      if (titleMatch || nearOnly) out.push({ ...hit, titleMatch, nearOnly });
    }
  }
  // Name matches first so the 40 m fallback files never crowd them out of the one batch.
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
  const distinct = strictWords(query.name);
  const usable = candidates.filter((c) => {
    const info = infos.get(c.pageid);
    return !!info && acceptable(info);
  }).sort((a, b) => a.dist - b.dist);
  let pick: Candidate | undefined;
  if (rule === "strict") {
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
 * and both come back with nulls. The whole lookup (both calls) shares one deadline.
 */
export async function findCommonsPhoto(query: PhotoQuery, ctx: CommonsContext): Promise<PhotoOutcome> {
  const timeoutMs = ctx.timeoutMs ?? PHOTO_TIMEOUT_MS;
  const now = ctx.now ?? Date.now;
  const deadline = now() + timeoutMs;
  const left = () => Math.max(1, deadline - now());
  const rule = ruleFor(query.kind);
  if (rule === "strict" && !strictWords(query.name).length) return { ...NO_PHOTO, status: "ok" };
  try {
    const radius = rule === "strict" ? STRICT_RADIUS_M : LANDMARK_RADIUS_M;
    const hits = geoHits(checkBody(await getJson({ fetch: ctx.fetch, env: {}, timeoutMs: left() }, geosearchUrl(query.lat, query.lng, radius), HEADERS)));
    const candidates = screen(hits, query);
    if (!candidates.length) return { ...NO_PHOTO, status: "ok" };
    const infos = fileInfos(checkBody(await getJson({ fetch: ctx.fetch, env: {}, timeoutMs: left() }, imageinfoUrl(candidates.map((c) => c.pageid)), HEADERS)));
    return { ...choose(candidates, infos, query), status: "ok" };
  } catch (error) {
    return { ...NO_PHOTO, status: statusOf(error) };
  }
}
