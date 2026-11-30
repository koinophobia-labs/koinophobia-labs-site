/**
 * Opening hours for /leads (date-planner playtest/FIXES-BUILD-16.md A1, shared/SUPPLY-API.md "Hours").
 *
 * Foursquare's `hours` field is Places Premium (about $18.75 per 1,000 calls at the first volume
 * tier). It is requested only for evening and late `/leads` with a start from 9:30 pm, and it is
 * not cached (HOURS_TTL_MS is 0 until Foursquare allows it). Its documented shape is
 *   {"display":"Mon-Fri 7:00 AM-6:00 PM","is_local_holiday":false,"open_now":true,
 *    "regular":[{"day":1,"open":"0700","close":"1800"}, …]}
 * with `day` 1 = Monday … 7 = Sunday and `open`/`close` as 24-hour "HHMM" in the place's own local
 * time (no offset). A close past midnight is read as the next day: either written "+0200" or simply
 * not after the open ("1700" to "0200"). `hours_popular` is Premium too and is never requested.
 *
 * Everything here is in the place's local wall-clock time, as a minute of the week
 * (Monday 00:00 = 0, Sunday 23:59 = 10079).
 */
import { arr, num, obj, str, type Json } from "./http";

export const WEEK = 7 * 24 * 60;
const DAY = 24 * 60;
/** A place closing within this many minutes of the start is dropped. */
export const MIN_OPEN_AFTER_START = 60;
/**
 * Cost guard: hours are fetched only for a start from 9:30 pm to 5 am local time. Before 9:30 pm
 * unknown hours are fine, so nothing is paid for.
 */
export const HOURS_FROM = 21 * 60 + 30;
/** From 10:30 pm to 5 am, unknown hours are allowed only for bars and late-friendly places. */
export const LATE_UNKNOWN_FROM = 22 * 60 + 30;
export const LATE_UNKNOWN_UNTIL = 5 * 60;
/** openUntil is capped here: a place open all night (or 24/7) reports a full day. */
export const OPEN_UNTIL_CAP = DAY;

/** One weekly open interval in the place's local time: "17:00" to "02:00" with nextDay true. */
export interface HoursInterval { day: number; open: string; close: string; nextDay: boolean }

const HHMM = /^(\+)?([01]\d|2[0-4])([0-5]\d)$/;

function minutesOf(value: string): { minutes: number; plus: boolean } | null {
  const m = HHMM.exec(value.replace(":", ""));
  if (!m) return null;
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  if (minutes > DAY) return null;
  return { minutes, plus: !!m[1] };
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * Weekly intervals from Foursquare's `hours` object, or null when it has no usable regular hours
 * (missing, empty, or every row malformed). Rows that don't parse are skipped.
 */
export function parseFoursquareHours(raw: unknown): HoursInterval[] | null {
  const regular = arr(obj(raw)?.regular);
  const out: HoursInterval[] = [];
  for (const row of regular.map(obj)) {
    if (!row) continue;
    const day = num(row.day);
    const open = minutesOf(str(row.open) ?? "");
    const close = minutesOf(str(row.close) ?? "");
    if (!day || !Number.isInteger(day) || day < 1 || day > 7 || !open || !close || open.plus) continue;
    // "2400" is midnight at the end of the day, the same as "+0000".
    const nextDay = close.plus || close.minutes <= open.minutes || close.minutes === DAY;
    out.push({ day, open: clock(open.minutes), close: clock(close.minutes), nextDay });
  }
  out.sort((a, b) => a.day - b.day || a.open.localeCompare(b.open));
  return out.length ? out : null;
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minute-of-week ranges [start, end), end possibly past the week's end (wraps into Monday). */
export function weekRanges(hours: HoursInterval[]): [number, number][] {
  return hours
    .map((h): [number, number] => {
      const start = (h.day - 1) * DAY + toMinutes(h.open);
      const close = toMinutes(h.close);
      const end = (h.day - 1) * DAY + close + (h.nextDay ? DAY : 0);
      // "0000" to "0000" is a full day.
      return [start, end > start ? end : start + DAY];
    })
    .sort((a, b) => a[0] - b[0]);
}

/**
 * Minutes the place stays open after `at` (a minute of the week), following back-to-back
 * intervals (Mon 17:00–24:00 then Tue 00:00–02:00), capped at OPEN_UNTIL_CAP. 0 when closed at `at`.
 */
export function minutesOpenAfter(hours: HoursInterval[], at: number): number {
  // Repeat the week either side so wrapping intervals (Sun 22:00 → Mon 02:00) are covered.
  const ranges = weekRanges(hours).flatMap(([s, e]) => [[s - WEEK, e - WEEK], [s, e], [s + WEEK, e + WEEK]] as [number, number][])
    .sort((a, b) => a[0] - b[0]);
  let end = -1;
  for (const [s, e] of ranges) {
    if (s <= at && e > at) end = Math.max(end, e);
  }
  if (end < 0) return 0;
  let extended = true;
  while (extended && end - at < OPEN_UNTIL_CAP) {
    extended = false;
    for (const [s, e] of ranges) {
      if (s <= end && e > end) { end = e; extended = true; }
    }
  }
  return Math.min(end - at, OPEN_UNTIL_CAP);
}

/** The requested start, as the place-local minute of the week and of the day. */
export interface StartPoint { weekMinute: number; dayMinute: number; isoDay: number }

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** True when `tz` is an IANA time zone this runtime knows. */
export function isTimeZone(tz: string): boolean {
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) && tz !== "UTC") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves a local "HH:MM" start in `tz` against now. The start is today unless it is more than
 * 3 hours in the past, in which case it is tomorrow: at 11:50 pm Sunday a 12:30 start is Monday,
 * and at 12:01 am Monday a 12:01 start is Monday.
 */
export function resolveStart(start: string, tz: string, nowMs: number): StartPoint {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(nowMs)).map((p) => [p.type, p.value]));
  const today = WEEKDAYS[parts.weekday] ?? 1;
  const nowMinute = (Number(parts.hour) % 24) * 60 + Number(parts.minute);
  const dayMinute = toMinutes(start);
  const isoDay = dayMinute < nowMinute - 180 ? (today % 7) + 1 : today;
  return { weekMinute: (isoDay - 1) * DAY + dayMinute, dayMinute, isoDay };
}

/** 9:30 pm to 5 am: the only starts that pay for hours. */
export const isHoursStart = (dayMinute: number) => dayMinute >= HOURS_FROM || dayMinute < LATE_UNKNOWN_UNTIL;

/** 10:30 pm to 5 am: when unknown hours are allowed only for bars and late-friendly places. */
export const isLateStart = (dayMinute: number) => dayMinute >= LATE_UNKNOWN_FROM || dayMinute < LATE_UNKNOWN_UNTIL;

// ---------------------------------------------------------------------------------------------
// Per-place hours cache (off) and the Premium call meter

/**
 * 0: hours are not cached (WO-0366). Foursquare's Usage Guidelines let a self-service account
 * cache only ids, so the server keeps no hours until Foursquare agrees in writing. Blake asked for
 * 7 days (7 * 24 * 60 * 60 * 1000) once that permission exists; `HoursCache` and the code that
 * fills it stay in place and run again when this is above 0.
 */
export const HOURS_TTL_MS = 0;
export const hoursCacheEnabled = () => HOURS_TTL_MS > 0;
const MAX_HOURS_ENTRIES = 5000;

export class HoursCache {
  private entries = new Map<string, { hours: HoursInterval[] | null; storedAt: number }>();

  constructor(private readonly now: () => number = Date.now, private readonly ttlMs = HOURS_TTL_MS) {}

  /** The cached hours (null when Foursquare had none), or undefined when missing or expired. */
  get(placeId: string): HoursInterval[] | null | undefined {
    const entry = this.entries.get(placeId);
    if (!entry) return undefined;
    if (this.now() - entry.storedAt >= this.ttlMs) {
      this.entries.delete(placeId);
      return undefined;
    }
    return entry.hours;
  }

  set(placeId: string, hours: HoursInterval[] | null) {
    this.entries.delete(placeId);
    this.entries.set(placeId, { hours, storedAt: this.now() });
    while (this.entries.size > MAX_HOURS_ENTRIES) this.entries.delete(this.entries.keys().next().value as string);
  }

  get size() { return this.entries.size; }
  clear() { this.entries.clear(); }
}

/** Default per-instance daily ceiling on Premium calls; FOURSQUARE_PREMIUM_DAILY_CAP overrides it. */
export const DEFAULT_PREMIUM_DAILY_CAP = 300;

/**
 * Counts Foursquare Premium calls in memory (per server instance) and logs each one. Past the
 * daily cap, hours are skipped (places report `hoursUnknown`) until the UTC day rolls over.
 */
export class PremiumMeter {
  total = 0;
  private day = "";
  private today = 0;

  constructor(private readonly now: () => number = Date.now) {}

  private roll() {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (day !== this.day) { this.day = day; this.today = 0; }
  }

  /** Whether another Premium call fits under the cap. */
  allow(cap: number): boolean {
    this.roll();
    return this.today < cap;
  }

  record(field: string, log: (line: string) => void) {
    this.roll();
    this.total += 1;
    this.today += 1;
    log(JSON.stringify({ scope: "its-a-date-leads", event: "premium_call", field, today: this.today, total: this.total }));
  }

  get countToday() { this.roll(); return this.today; }
}

export function premiumCap(env: Record<string, string | undefined>): number {
  const raw = Number(env.FOURSQUARE_PREMIUM_DAILY_CAP);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : DEFAULT_PREMIUM_DAILY_CAP;
}

/** The place's Foursquare id from a raw search result. */
export const placeIdOf = (place: Json) => str(place.fsq_place_id);
