/**
 * Researched opening hours (date-planner playtest/FIXES-BUILD-17.md item 2, WO-0368).
 *
 * A research lane checks the real Monday–Sunday closes of the top late leads in each metro and writes
 * them to date-planner shared/hours-overrides.json. ./hours-overrides.json is a copy of that file,
 * read at build time like the curated spot files (lib/its-a-date-ideas/spots). These are our own
 * researched hours, not Foursquare data, so keeping them is fine; nothing from Foursquare is stored
 * here (the Foursquare terms allow only fsq_id).
 *
 * Shape: {version, about, places: [{name, city, lat, lng, hours, hoursSource, hoursChecked}]} where
 * `hours` is either
 *   - a list of [day, open, close] rows in the /leads interval convention: day 1 = Monday … 7 = Sunday,
 *     open and close as minutes after that day's midnight (a close past midnight is above 1440, or not
 *     after the open) or as "HH:MM" strings; {day, open, close, nextDay} objects are read too; or
 *   - "closed:<day list>", such as "closed:mon,tue" (closed those nights, other nights unknown unless
 *     Foursquare knows them) or "closed:all"; or
 *   - null: no researched hours, so Foursquare's hours (after the last-call and 24h rules) stay.
 * v1 of the shared file also has `kitchenHours` (same shape or null: dinner leads use it instead of
 * `hours`), `unknownDays` (days with no interval that are not closed: Foursquare's hours stand in),
 * `permanentlyClosed` (always dropped) and `latestShow` (culture; stored, unused: /leads serves no
 * culture kinds). `confidence`, `note`, `officialName`, `address` and `kind` are ignored. An entry
 * without coordinates can't be matched and is skipped.
 *
 * A Foursquare place matches an override with the same placeNameKey within 150 m, and the override's
 * hours replace Foursquare's.
 *
 * Build 21 (FIXES-BUILD-21 item 3, WO-0370): `"status": "permanently_closed"` (Seven Grand Austin) reads
 * like `permanentlyClosed: true`, and `"membersOnly": true` (Mercury @ MachineWerks) marks a private
 * club. Both drop the matched place at every hour on /leads, /supply and /verify (see `blockOf`). An
 * entry with either flag is kept even when its hours can't be read, since the flag alone decides.
 * Hours from an override are the only verified hours on the site (`hoursVerified` on /leads).
 */
import { distanceMeters } from "./date-worthy";
import { placeNameKey } from "./foursquare";
import type { HoursInterval } from "./hours";
import file from "./hours-overrides.json";

const DAY = 24 * 60;
export const OVERRIDE_RADIUS_METERS = 150;

export interface HoursOverride {
  name: string;
  key: string;
  city: string | null;
  lat: number;
  lng: number;
  /** Door or bar hours, or null when the override has none (Foursquare's hours stay). */
  hours: HoursInterval[] | null;
  /** When food stops (dinner leads use these), or null when not stated or the same as `hours`. */
  kitchenHours: HoursInterval[] | null;
  /** ISO days (1 = Monday) the place is closed all night. */
  closedDays: number[];
  /** ISO days the sources don't cover: no interval, but not closed (Foursquare's hours stand in). */
  unknownDays: number[];
  /** Always dropped: `permanentlyClosed: true` or `"status": "permanently_closed"`. */
  permanentlyClosed: boolean;
  /** Build 21: a members-only club (`"membersOnly": true`), never a date stop. Always dropped. */
  membersOnly: boolean;
  /** Culture: the latest regular show start per day. Stored only; /leads serves no culture kinds. */
  latestShow: { day: number; start: string; nextDay: boolean }[];
  hoursSource: string | null;
  hoursChecked: string | null;
}

const dayList = (raw: unknown): number[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((d): d is number => typeof d === "number" && Number.isInteger(d) && d >= 1 && d <= 7))].sort() : [];

function latestShows(raw: unknown): HoursOverride["latestShow"] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row) => {
    const r = row && typeof row === "object" ? (row as Record<string, unknown>) : null;
    const day = r?.day;
    const start = typeof r?.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.start) ? r.start : null;
    return typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 7 && start ? [{ day, start, nextDay: r?.nextDay === true }] : [];
  });
}

const DAY_NAMES: Record<string, number> = {
  mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6, sun: 7, sunday: 7,
};

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

function minutesOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 2 * DAY) return Math.round(value);
  if (typeof value === "string") {
    const m = /^(\d{1,2}):?(\d{2})$/.exec(value.trim());
    if (!m) return null;
    const minutes = Number(m[1]) * 60 + Number(m[2]);
    return Number(m[2]) < 60 && minutes <= 2 * DAY ? minutes : null;
  }
  return null;
}

function interval(day: unknown, openRaw: unknown, closeRaw: unknown, nextDayRaw?: unknown): HoursInterval | null {
  if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 7) return null;
  const open = minutesOf(openRaw);
  const close = minutesOf(closeRaw);
  if (open === null || close === null || open >= DAY) return null;
  let end = close + (nextDayRaw === true && close < DAY ? DAY : 0);
  if (end <= open) end += DAY;
  if (end - open > DAY) return null;
  return { day, open: clock(open), close: clock(end % DAY), nextDay: end >= DAY };
}

/** Parses an override's `hours`: rows, or a "closed:<days>" string. Null when it can't be read. */
export function parseOverrideHours(raw: unknown): { hours: HoursInterval[] | null; closedDays: number[] } | null {
  if (typeof raw === "string") {
    const m = /^closed\s*:\s*(.+)$/i.exec(raw.trim());
    if (!m) return null;
    const parts = m[1].toLowerCase().split(/[\s,;/]+/).filter(Boolean);
    if (parts.some((p) => p === "all" || p === "daily" || p === "permanently")) return { hours: [], closedDays: [1, 2, 3, 4, 5, 6, 7] };
    const days = parts.map((p) => DAY_NAMES[p]).filter((d): d is number => !!d);
    return days.length ? { hours: null, closedDays: [...new Set(days)].sort() } : null;
  }
  if (!Array.isArray(raw)) return null;
  const hours: HoursInterval[] = [];
  for (const row of raw) {
    const parsed = Array.isArray(row)
      ? interval(row[0], row[1], row[2])
      : row && typeof row === "object" ? interval((row as Record<string, unknown>).day, (row as Record<string, unknown>).open, (row as Record<string, unknown>).close, (row as Record<string, unknown>).nextDay) : null;
    if (parsed) hours.push(parsed);
  }
  hours.sort((a, b) => a.day - b.day || a.open.localeCompare(b.open));
  // A list with no open interval is a place known closed every day.
  const closedDays = [1, 2, 3, 4, 5, 6, 7].filter((d) => !hours.some((h) => h.day === d));
  return { hours, closedDays: hours.length ? [] : closedDays };
}

/** Every readable override in a file of the shared shape; rows that don't parse are skipped. */
export function loadOverrides(raw: unknown): HoursOverride[] {
  const places = raw && typeof raw === "object" && Array.isArray((raw as { places?: unknown }).places) ? (raw as { places: unknown[] }).places : [];
  const out: HoursOverride[] = [];
  for (const p of places) {
    if (!p || typeof p !== "object") continue;
    const place = p as Record<string, unknown>;
    const name = typeof place.name === "string" ? place.name.trim() : "";
    const lat = typeof place.lat === "number" ? place.lat : NaN;
    const lng = typeof place.lng === "number" ? place.lng : NaN;
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const status = typeof place.status === "string" ? place.status.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
    const permanentlyClosed = place.permanentlyClosed === true || status === "permanently_closed" || status === "closed_permanently";
    const membersOnly = place.membersOnly === true;
    // `hours: null` means no researched hours (Foursquare's stay), unless the place is gone.
    const flagged = permanentlyClosed || membersOnly;
    const parsed = place.hours === null || place.hours === undefined ? { hours: null, closedDays: [] } : parseOverrideHours(place.hours) ?? (flagged ? { hours: null, closedDays: [] } : null);
    if (!parsed) continue;
    const unknownDays = dayList(place.unknownDays);
    const kitchen = place.kitchenHours === null || place.kitchenHours === undefined ? null : parseOverrideHours(place.kitchenHours);
    out.push({
      name, key: placeNameKey(name), city: typeof place.city === "string" ? place.city : null, lat, lng,
      hours: parsed.hours,
      kitchenHours: kitchen?.hours?.length ? kitchen.hours : null,
      // A day the sources don't cover isn't closed.
      closedDays: parsed.closedDays.filter((d) => !unknownDays.includes(d)),
      unknownDays, permanentlyClosed, membersOnly, latestShow: latestShows(place.latestShow),
      hoursSource: typeof place.hoursSource === "string" ? place.hoursSource : null,
      hoursChecked: typeof place.hoursChecked === "string" ? place.hoursChecked : null,
    });
  }
  return out;
}

/** Build 21: why an override drops its place at every hour, or null. */
export type OverrideBlock = "permanently_closed" | "members_only";
export const blockOf = (o: HoursOverride | null | undefined): OverrideBlock | null =>
  !o ? null : o.permanentlyClosed ? "permanently_closed" : o.membersOnly ? "members_only" : null;

/**
 * Build 21: true when the override has researched hours for this night (1 = Monday): rows that aren't
 * all closed, with the night neither closed nor one the research didn't cover. A closed night counts
 * as verified too (the place is known closed, so it drops as closed).
 */
export function verifiedOn(o: HoursOverride | null | undefined, night: number): boolean {
  if (!o || blockOf(o)) return false;
  if (o.closedDays.includes(night)) return true;
  return !!o.hours?.length && !o.unknownDays.includes(night);
}

export class HoursOverrides {
  private byKey = new Map<string, HoursOverride[]>();

  constructor(overrides: HoursOverride[]) {
    for (const o of overrides) this.byKey.set(o.key, [...(this.byKey.get(o.key) ?? []), o]);
  }

  get size() { return [...this.byKey.values()].reduce((n, list) => n + list.length, 0); }

  /** The override for a place with this name within 150 m, nearest first; null when none. */
  find(name: string, lat: number | null, lng: number | null): HoursOverride | null {
    if (lat === null || lng === null) return null;
    let best: { o: HoursOverride; d: number } | null = null;
    for (const o of this.byKey.get(placeNameKey(name)) ?? []) {
      const d = distanceMeters({ lat, lng }, { lat: o.lat, lng: o.lng });
      if (d <= OVERRIDE_RADIUS_METERS && (!best || d < best.d)) best = { o, d };
    }
    return best?.o ?? null;
  }
}

export const HOURS_OVERRIDES_VERSION: number = typeof (file as { version?: unknown }).version === "number" ? (file as { version: number }).version : 0;
/** The bundled overrides (./hours-overrides.json). */
export const sharedHoursOverrides = new HoursOverrides(loadOverrides(file));
