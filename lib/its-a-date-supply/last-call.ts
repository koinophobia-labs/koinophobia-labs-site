/**
 * Build 17: don't believe bad hours (date-planner playtest/FIXES-BUILD-17.md item 1, WO-0368).
 *
 * The rules live in the shared vectors (date-planner shared/planner-vectors.json v8, `lastCall` and
 * `lateRules`) so the apps use the same caps; ./last-call.json is a copy of those two blocks, and the
 * build 17 test compares it with the shared file when the shared folder is on this machine.
 *
 * - "Open 24 hours" (a 0–1440 interval every day) on a bar or restaurant whose categories aren't
 *   24-hour friendly (`lastCall.trust24hCategories`: diner, hotel, 24-hour…) is unknown hours (Lolita).
 * - A close later than the state's last call (`lastCall.states`, else `lastCall.default`, in minutes
 *   after midnight of the night's date) is capped there (Chicago Cut "until 3 am" in Illinois → 2 am).
 * - The state is the Foursquare `location.region` when there is one, else the nearest of the
 *   playtest metros to the request's point, else the time zone when it names one state.
 * - A place open exactly the minimum after the start (60 for dinner, `lateRules.minStayDinnerMinutes`;
 *   45 otherwise, `lateRules.minStayMinutes`) drops, like one open less (Ophelia's at `openUntil` 60).
 *
 * Build 21 (FIXES-BUILD-21 items 3 and 5, planner-vectors v9, WO-0370):
 * - From `lateRules.verifiedOnlyFrom` (22:30) to 5 am, only verified hours count (`isVerifiedOnlyStart`):
 *   the site's verified source is a researched override (`verifiedSources` "override"; "curated" is
 *   the apps' own spots).
 * - Strict boundary (`lateRules.strictBoundary`): the apps put the first stop up to a quarter hour after
 *   the start they send (Columbine Cafe: start 23:00, stop 23:15), so a place drops when its close minus
 *   that earliest plausible stop start (start + STOP_START_LAG_MINUTES) is at or below the minimum.
 * - Last call caps researched override hours too (Sister Louisa's: researched 3 am, Georgia 2:30 am).
 * - A 24-hour record believed only because of a Hotel category is the hotel's, not its bar's: unknown
 *   hours (Greenwich Hotel's Drawing Room).
 */
import { normalizeName, type CategoryRef } from "./date-worthy";
import { matchesLateName } from "./daypart";
import { WEEK, isTimeZone, minutesOpenAfter, resolveStart, weekRanges, type HoursInterval, type StartPoint } from "./hours";
import { blockOf, verifiedOn, type HoursOverride } from "./hours-overrides";
import vectors from "./last-call.json";

const DAY = 24 * 60;

export const LAST_CALL_DEFAULT: number = vectors.lastCall.default;
export const LAST_CALL_STATES: Readonly<Record<string, number>> = vectors.lastCall.states;
export const TRUST_24H_CATEGORIES: readonly string[] = vectors.lastCall.trust24hCategories;
export const MIN_STAY_MINUTES: number = vectors.lateRules.minStayMinutes;
export const MIN_STAY_DINNER_MINUTES: number = vectors.lateRules.minStayDinnerMinutes;
const hhmm = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
/** 22:30: after this, a culture stop or an unknown-hours lead needs more than a guess. */
export const LATE_CULTURE_FROM = hhmm(vectors.lateRules.lateCultureFrom);

/** Build 21: 22:30. From here to 5 am a dinner, drinks, dessert, play or culture stop needs verified hours. */
export const VERIFIED_ONLY_FROM = hhmm(vectors.lateRules.verifiedOnlyFrom);
/** 5 am: the late night ends (the same edge as the other late rules). */
export const VERIFIED_ONLY_UNTIL = 5 * 60;
export const VERIFIED_SOURCES: readonly string[] = vectors.lateRules.verifiedSources;
export const STRICT_BOUNDARY: boolean = vectors.lateRules.strictBoundary;
/** True for a local start from 22:30 to 5 am (minutes after midnight). */
export const isVerifiedOnlyStart = (dayMinute: number) => dayMinute >= VERIFIED_ONLY_FROM || dayMinute < VERIFIED_ONLY_UNTIL;
/**
 * Build 21: the apps put the first stop up to a quarter hour after the plan start they send (Columbine
 * Cafe, PLAYTEST-BUILD20-LIVE H19: `openUntil` 60 at a 23:00 start, stop at 23:15).
 */
export const STOP_START_LAG_MINUTES = 15;
/**
 * Build 21 strict boundary: true when a place open `openUntil` minutes after the start leaves too
 * little time from the earliest plausible stop start: closeTonight − (start + lag) ≤ the minimum.
 */
export const tooCloseToClose = (openUntil: number, kind: "dinner" | "drinks") =>
  openUntil - (STRICT_BOUNDARY ? STOP_START_LAG_MINUTES : 0) <= minStayFor(kind);

/** The minimum open time after the start; a place open this long or less drops. */
export const minStayFor = (kind: "dinner" | "drinks") => (kind === "dinner" ? MIN_STAY_DINNER_MINUTES : MIN_STAY_MINUTES);

// ---------------------------------------------------------------------------------------------
// State

const STATE_NAMES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT",
  delaware: "DE", "district of columbia": "DC", "washington dc": "DC", "washington d c": "DC", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA",
  maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM",
  "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
  pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX",
  utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
const STATE_CODES = new Set(Object.values(STATE_NAMES));

/** "MA", "Massachusetts" or "Ma." to "MA"; null when it isn't a US state. */
export function stateCode(region: string | null | undefined): string | null {
  const text = normalizeName(region ?? "");
  if (!text) return null;
  const upper = text.replace(/\s+/g, "").toUpperCase();
  if (upper.length === 2 && STATE_CODES.has(upper)) return upper;
  return STATE_NAMES[text] ?? null;
}

/** The playtest metros (and the curated-spot cities), for a point with no region. */
const METROS: { lat: number; lng: number; state: string }[] = [
  { lat: 42.36, lng: -71.06, state: "MA" }, // Boston
  { lat: 40.71, lng: -74.0, state: "NY" }, // New York
  { lat: 41.88, lng: -87.63, state: "IL" }, // Chicago
  { lat: 33.75, lng: -84.39, state: "GA" }, // Atlanta
  { lat: 36.16, lng: -86.78, state: "TN" }, // Nashville
  { lat: 39.74, lng: -104.99, state: "CO" }, // Denver
  { lat: 47.61, lng: -122.33, state: "WA" }, // Seattle
  { lat: 34.05, lng: -118.24, state: "CA" }, // Los Angeles
  { lat: 37.77, lng: -122.42, state: "CA" }, // San Francisco
  { lat: 30.27, lng: -97.74, state: "TX" }, // Austin
  { lat: 32.78, lng: -96.8, state: "TX" }, // Dallas
  { lat: 29.76, lng: -95.37, state: "TX" }, // Houston
  { lat: 38.9, lng: -77.04, state: "DC" }, // Washington
  { lat: 39.95, lng: -75.17, state: "PA" }, // Philadelphia
  { lat: 25.76, lng: -80.19, state: "FL" }, // Miami
  { lat: 42.33, lng: -83.05, state: "MI" }, // Detroit
];
/** A metro counts within about 60 km (in degrees, longitude scaled by latitude). */
const METRO_RADIUS_DEG = 0.55;

/** Time zones that name a single state (America/Chicago and America/New_York don't). */
const TZ_STATES: Record<string, string> = {
  "America/Denver": "CO", "America/Boise": "ID", "America/Phoenix": "AZ", "America/Detroit": "MI",
  "America/Indiana/Indianapolis": "IN", "America/Kentucky/Louisville": "KY", "Pacific/Honolulu": "HI", "America/Anchorage": "AK",
};

/**
 * The place's state: Foursquare's `location.region`, else the nearest metro to the request's point,
 * else a single-state time zone, else null (the default last call applies).
 */
export function stateFor(region: string | null | undefined, point: { lat: number; lng: number } | null, tz: string | null): string | null {
  const fromRegion = stateCode(region);
  if (fromRegion) return fromRegion;
  if (point) {
    let best: { d: number; state: string } | null = null;
    for (const metro of METROS) {
      const dLat = metro.lat - point.lat;
      const dLng = (metro.lng - point.lng) * Math.cos((point.lat * Math.PI) / 180);
      const d = Math.hypot(dLat, dLng);
      if (d <= METRO_RADIUS_DEG && (!best || d < best.d)) best = { d, state: metro.state };
    }
    if (best) return best.state;
  }
  return (tz && TZ_STATES[tz]) || null;
}

/** Minutes after midnight of the night's date when bars and restaurants in the state must close. */
export const lastCallFor = (state: string | null): number => (state ? LAST_CALL_STATES[state] : undefined) ?? LAST_CALL_DEFAULT;

// ---------------------------------------------------------------------------------------------
// Hours we can't trust

const TRUSTED = TRUST_24H_CATEGORIES.map((name) => normalizeName(name));

/**
 * A place whose 24-hour or late hours can be believed: a category containing a trust24hCategories
 * name (Diner, Hotel, Hotel Bar, 24 Hour…), or a name that says 24 hours or late night
 * (not-date-worthy lateNamePatterns, the apps' allnight trait).
 */
export function trustsLateHours(name: string, cats: CategoryRef[]): boolean {
  if (matchesLateName(name)) return true;
  return cats.some((c) => {
    const n = c.name ? normalizeName(c.name) : "";
    return !!n && TRUSTED.some((t) => n === t || n.includes(t));
  });
}

/**
 * Build 21: true when the only reason to believe a place's late hours is a Hotel category (Hotel,
 * Hotel Bar): a 24-hour record there is the front desk's, not the bar's (Greenwich Hotel).
 */
export function trustsOnlyAsHotel(name: string, cats: CategoryRef[]): boolean {
  if (matchesLateName(name)) return false;
  const hits = cats.flatMap((c) => {
    const n = c.name ? normalizeName(c.name) : "";
    return n ? TRUSTED.filter((t) => n === t || n.includes(t)) : [];
  });
  return hits.length > 0 && hits.every((t) => t === "hotel");
}

/** True when the intervals cover the whole week (every day 0–1440, or back-to-back runs). */
export function isAllWeek(hours: HoursInterval[]): boolean {
  const ranges = weekRanges(hours);
  let covered = 0;
  for (const [s, e] of ranges) {
    if (s > covered) return false;
    covered = Math.max(covered, e);
  }
  return covered >= WEEK;
}

/**
 * Caps each interval's close at the night's last call. The night of an interval is the first
 * midnight after it opens, or the same day's midnight when it opens before 6 am (the Tue 00:00–04:00
 * tail of a Monday night). Intervals that open after the cap (a 7 am bakery) are untouched, and one
 * left empty by the cap is dropped.
 */
export function capHours(hours: HoursInterval[], cap: number): HoursInterval[] {
  const out: HoursInterval[] = [];
  for (const h of hours) {
    const open = hhmm(h.open);
    let end = hhmm(h.close) + (h.nextDay ? DAY : 0);
    if (end <= open) end = open + DAY;
    const midnight = open < 6 * 60 ? 0 : DAY;
    const limit = midnight + cap;
    if (open < limit && end > limit) end = limit;
    if (end <= open) continue;
    const close = end % DAY;
    out.push({ day: h.day, open: h.open, close: clock(close), nextDay: end >= DAY });
  }
  return out;
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export type HoursVerdict = { hours: HoursInterval[] | null; distrusted: boolean; capped: boolean };

/**
 * Foursquare hours after the build 17 sanity rules: "open 24 hours" on a place that isn't 24-hour
 * friendly becomes unknown, and every close is capped at the state's last call (a trusted 24-hour
 * place is left alone).
 */
export function saneHours(hours: HoursInterval[] | null, name: string, cats: CategoryRef[], lastCall: number): HoursVerdict {
  if (!hours) return { hours: null, distrusted: false, capped: false };
  const trusted = trustsLateHours(name, cats);
  // Build 21: a hotel's 24-hour record isn't its bar's hours (Greenwich Hotel).
  if (isAllWeek(hours)) return trusted && !trustsOnlyAsHotel(name, cats) ? { hours, distrusted: false, capped: false } : { hours: null, distrusted: true, capped: false };
  // A hotel bar still keeps last call; only a diner, a 24-hour place and the like are left alone.
  if (trusted && !trustsOnlyAsHotel(name, cats)) return { hours, distrusted: false, capped: false };
  const capped = capHours(hours, lastCall);
  const changed = JSON.stringify(capped) !== JSON.stringify(hours);
  return { hours: capped, distrusted: false, capped: changed };
}

/** The night's clock: a start before 5 am belongs to the evening before (12:30 am is 1470). */
export const eveningMinute = (dayMinute: number) => (dayMinute < 5 * 60 ? dayMinute + DAY : dayMinute);

/** The night's weekday (1 = Monday): a start before 5 am belongs to the evening before. */
export const nightOf = (at: StartPoint) => (at.dayMinute < 5 * 60 ? ((at.isoDay + 5) % 7) + 1 : at.isoDay);

// ---------------------------------------------------------------------------------------------
// Build 21 on /supply and /verify (optional `start` and `tz`, as on /leads)

const START_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The optional `start` (local HH:MM) and `tz` of /supply and /verify. Both absent is fine (no late
 * rule; build 20 sends neither); a bad value or a `start` without `tz` is an error.
 */
export function parseLateParams(params: URLSearchParams): { ok: true; start: string | null; tz: string | null } | { ok: false; error: string } {
  const start = params.get("start")?.trim() || null;
  const tz = params.get("tz")?.trim() || null;
  if (!start) return { ok: true, start: null, tz: null };
  if (!START_RE.test(start)) return { ok: false, error: "start must be a local time (HH:MM, 24-hour)." };
  if (!tz) return { ok: false, error: "start needs tz." };
  if (tz.length > 64 || !isTimeZone(tz)) return { ok: false, error: "tz must be an IANA time zone, such as America/Chicago." };
  return { ok: true, start, tz };
}

/** The start as a point in the local week, or null without one. */
export const lateStartOf = (late: { start: string | null; tz: string | null }, nowMs: number): StartPoint | null =>
  late.start && late.tz ? resolveStart(late.start, late.tz, nowMs) : null;

/**
 * Build 21 for one place outside /leads: "blocked" (an override says permanently closed or members-only:
 * at every hour), "unverified" (from a 22:30 start to 5 am without researched hours for the night, or
 * researched hours that are closed or too close to closing then), or null (it may stay).
 */
export function lateVerdict(
  override: HoursOverride | null, at: StartPoint | null, kind: "dinner" | "drinks", lastCall: number,
): "blocked" | "unverified" | null {
  if (blockOf(override)) return "blocked";
  if (!at || !isVerifiedOnlyStart(at.dayMinute)) return null;
  const night = nightOf(at);
  if (!override || !verifiedOn(override, night) || override.closedDays.includes(night)) return "unverified";
  const rows = override.hours ? capHours(override.hours, lastCall) : null;
  const open = rows ? minutesOpenAfter(rows, at.weekMinute) : 0;
  return open === 0 || tooCloseToClose(open, kind) ? "unverified" : null;
}
