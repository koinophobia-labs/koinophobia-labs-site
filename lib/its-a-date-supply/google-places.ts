import type { SupplyCache } from "./cache";
import { getJson, obj, postJson, statusOf, str } from "./http";
import type { Env, FetchLike } from "./types";
import { hasDistinctiveWords, MIN_NAME_SIMILARITY, nameSimilarity } from "./verify";

/**
 * Google Places API (New): the AI review summary for one place, shown exactly as Google returns it.
 * Terms (date-planner shared/PLACE-SUMMARY.md):
 * - Only the place ID may be stored (Maps Service Specific Terms 3); the summary, its links and the
 *   display name are never cached here or at the edge, so every response that carries it is no-store.
 * - The summary is never passed to a model or rewritten (Maps Platform Terms 3.2.3(c), "No Creating
 *   Content From Google Maps Content"). It is returned beside our own bullets, never merged into them.
 * - Display rules (Places policies): heading "Review summary", the disclosure text right below the
 *   summary, unmodified, plus "About this summary", "Report summary" and "See reviews" links, and the
 *   "Google Maps" attribution. Never show it on or near a non-Google map (Service Specific Terms 15.2).
 *
 * Cost: Text Search with the place ID only is the "Text Search Essentials (IDs Only)" SKU (no charge);
 * Place Details with reviewSummary bills one "Place Details Enterprise + Atmosphere" event.
 */
export const GOOGLE_TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
export const GOOGLE_DETAILS_URL = "https://places.googleapis.com/v1/places/";
/** Text Search Essentials (IDs Only). */
export const GOOGLE_SEARCH_FIELDS = "places.id";
/** displayName is only compared with the asked name and then dropped; the request bills as Enterprise + Atmosphere. */
export const GOOGLE_DETAILS_FIELDS = "id,displayName,reviewSummary";
export const GOOGLE_SEARCH_RADIUS_METERS = 150;
export const GOOGLE_TIMEOUT_MS = 4000;
/** Place IDs are exempt from the caching limits ("store place ID values indefinitely"); 30 days keeps them fresh. */
export const PLACE_ID_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const GOOGLE_ABOUT_URL = "https://support.google.com/local-listings/answer/9851099";

export type GoogleStatus = "ok" | "no_key" | "skipped" | "no_match" | "no_summary" | "timeout" | "error";

export interface GoogleReviewSummary {
  /** Google's text, unmodified. */
  summary: string;
  languageCode: string | null;
  /** disclosureText.text ("Summarized with Gemini"), unmodified; show it right below the summary. */
  disclosure: string;
  attribution: {
    provider: "Google Maps";
    heading: "Review summary";
    seeReviews: { text: "See reviews"; url: string };
    report: { text: "Report summary"; url: string };
    about: { text: "About this summary"; url: string };
  };
}

export interface GoogleLookup { status: GoogleStatus; google: GoogleReviewSummary | null }

export interface GoogleQuery { name: string; lat: number; lng: number }

const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,300}$/;

function httpsGoogle(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  try {
    const url = new URL(s);
    return url.protocol === "https:" && /(^|\.)google\.com$/.test(url.hostname) ? s : null;
  } catch {
    return null;
  }
}

/** Reads `reviewSummary` from a Place Details (New) body. Null unless every required display piece is there. */
export function readReviewSummary(body: unknown): GoogleReviewSummary | null {
  const rs = obj(obj(body)?.reviewSummary);
  if (!rs) return null;
  const text = obj(rs.text);
  const summary = typeof text?.text === "string" && text.text.trim() ? text.text : null;
  const disclosure = str(obj(rs.disclosureText)?.text);
  const reportUrl = httpsGoogle(rs.flagContentUri);
  const reviewsUrl = httpsGoogle(rs.reviewsUri);
  if (!summary || !disclosure || !reportUrl || !reviewsUrl) return null;
  return {
    summary,
    languageCode: str(text?.languageCode),
    disclosure,
    attribution: {
      provider: "Google Maps",
      heading: "Review summary",
      seeReviews: { text: "See reviews", url: reviewsUrl },
      report: { text: "Report summary", url: reportUrl },
      about: { text: "About this summary", url: GOOGLE_ABOUT_URL },
    },
  };
}

/** Same place when the names match the way /verify matches Foursquare results. */
export function sameName(asked: string, googleName: string | null): boolean {
  if (!googleName) return false;
  return nameSimilarity(asked, googleName) >= MIN_NAME_SIMILARITY || hasDistinctiveWords(asked, googleName);
}

export interface GoogleDeps {
  fetch: FetchLike;
  env: Env;
  /** Place IDs only (the one Places value that may be stored). Null means Google has no place here. */
  placeIds: SupplyCache<string | null>;
  timeoutMs?: number;
}

export function placeIdKey(query: GoogleQuery): string {
  return `${query.name.toLowerCase()}|${query.lat.toFixed(4)},${query.lng.toFixed(4)}`;
}

export async function fetchGoogleReviewSummary(query: GoogleQuery, deps: GoogleDeps): Promise<GoogleLookup> {
  const apiKey = deps.env.GOOGLE_PLACES_API_KEY?.trim();
  if (!apiKey) return { status: "no_key", google: null };
  const ctx = { fetch: deps.fetch, env: deps.env, timeoutMs: deps.timeoutMs ?? GOOGLE_TIMEOUT_MS };
  try {
    const { value: placeId } = await deps.placeIds.get(placeIdKey(query), async () => {
      const body = obj(await postJson(ctx, GOOGLE_TEXT_SEARCH_URL, {
        textQuery: query.name,
        locationBias: { circle: { center: { latitude: query.lat, longitude: query.lng }, radius: GOOGLE_SEARCH_RADIUS_METERS } },
        pageSize: 1,
      }, { "x-goog-api-key": apiKey, "x-goog-fieldmask": GOOGLE_SEARCH_FIELDS }));
      const first = obj(Array.isArray(body?.places) ? body.places[0] : null);
      const id = str(first?.id);
      return { value: id && PLACE_ID_RE.test(id) ? id : null, ttl: PLACE_ID_TTL_MS };
    });
    if (!placeId) return { status: "no_match", google: null };
    const details = await getJson(
      ctx,
      `${GOOGLE_DETAILS_URL}${encodeURIComponent(placeId)}?languageCode=en`,
      { "x-goog-api-key": apiKey, "x-goog-fieldmask": GOOGLE_DETAILS_FIELDS },
    );
    // The text search is a bias, not a filter: a far or differently named result is not this place.
    if (!sameName(query.name, str(obj(obj(details)?.displayName)?.text))) return { status: "no_match", google: null };
    const google = readReviewSummary(details);
    return google ? { status: "ok", google } : { status: "no_summary", google: null };
  } catch (error) {
    return { status: statusOf(error), google: null };
  }
}
