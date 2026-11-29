import type { SupplyItem } from "./types";

/** Same event when name + venue match and the starts are within 30 minutes (contract rule). */
export const DEDUPE_WINDOW_MINUTES = 30;

export function normalizeText(value: string | null): string {
  if (!value) return "";
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/theatre/g, "theater")
    .replace(/\b(the|at|presents?|live)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

function similar(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.includes(short);
}

function minutes(start: string | null): { day: string; minute: number | null } | null {
  if (!start) return null;
  const day = start.slice(0, 10);
  const time = /T(\d{2}):(\d{2})/.exec(start);
  const base = Date.parse(`${day}T00:00:00Z`) / 60_000;
  return { day, minute: time ? base + Number(time[1]) * 60 + Number(time[2]) : null };
}

export function sameEvent(a: SupplyItem, b: SupplyItem): boolean {
  if (!similar(normalizeText(a.name), normalizeText(b.name))) return false;
  if (!similar(normalizeText(a.venue), normalizeText(b.venue))) return false;
  const ta = minutes(a.start);
  const tb = minutes(b.start);
  if (!ta || !tb) return false;
  if (ta.minute === null || tb.minute === null) return ta.day === tb.day;
  return Math.abs(ta.minute - tb.minute) <= DEDUPE_WINDOW_MINUTES;
}

/** Keeps every primary (Ticketmaster) event and drops secondary (SeatGeek) events that duplicate one. */
export function dedupeEvents(primary: SupplyItem[], secondary: SupplyItem[]): SupplyItem[] {
  const kept = secondary.filter((candidate) => !primary.some((event) => sameEvent(event, candidate)));
  return [...primary, ...kept];
}
