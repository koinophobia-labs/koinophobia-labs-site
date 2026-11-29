import { SUPPLY_KINDS, type SupplyKind, type SupplyQuery } from "./types";

export const MAX_RANGE_DAYS = 14;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER_RE = /^-?\d{1,3}(\.\d+)?$/;

/** Rounds to 2 decimals (about 1 km) and never returns -0. */
export function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function cellOf(lat: number, lng: number): string {
  return `${round2(lat).toFixed(2)},${round2(lng).toFixed(2)}`;
}

function parseDate(value: string | null): number | null {
  if (!value || !DATE_RE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  // Reject dates that Date.parse rolls over (2026-02-31).
  return new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

export type ParseResult = { ok: true; query: SupplyQuery } | { ok: false; error: string };

export function parseSupplyQuery(params: URLSearchParams): ParseResult {
  const latRaw = params.get("lat")?.trim() ?? "";
  const lngRaw = params.get("lng")?.trim() ?? "";
  if (!NUMBER_RE.test(latRaw) || !NUMBER_RE.test(lngRaw)) return { ok: false, error: "lat and lng must be decimal numbers." };
  const lat = round2(Number(latRaw));
  const lng = round2(Number(lngRaw));
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) return { ok: false, error: "lat or lng is out of range." };

  const from = params.get("from")?.trim() ?? null;
  const to = params.get("to")?.trim() ?? null;
  const fromMs = parseDate(from);
  const toMs = parseDate(to);
  if (fromMs === null || toMs === null || !from || !to) return { ok: false, error: "from and to must be dates (YYYY-MM-DD)." };
  if (toMs < fromMs) return { ok: false, error: "to must not be before from." };
  if ((toMs - fromMs) / 86_400_000 > MAX_RANGE_DAYS) return { ok: false, error: `from and to must be at most ${MAX_RANGE_DAYS} days apart.` };

  const kindsRaw = params.get("kinds");
  const kinds = new Set<SupplyKind>();
  if (kindsRaw !== null && kindsRaw.trim() !== "") {
    for (const part of kindsRaw.split(",")) {
      const kind = part.trim().toLowerCase();
      if (!kind) continue;
      if (!(SUPPLY_KINDS as readonly string[]).includes(kind)) return { ok: false, error: `Unknown kind. Use: ${SUPPLY_KINDS.join(", ")}.` };
      kinds.add(kind as SupplyKind);
    }
  }

  return { ok: true, query: { lat, lng, cell: cellOf(lat, lng), from, to, kinds: [...kinds].sort() } };
}

export function wantsKind(query: SupplyQuery, kind: SupplyKind): boolean {
  return query.kinds.length === 0 || query.kinds.includes(kind);
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** True when a local start ("YYYY-MM-DD..." ) falls on a day in [from, to]. */
export function startInRange(start: string | null, query: Pick<SupplyQuery, "from" | "to">): boolean {
  if (!start) return false;
  const day = start.slice(0, 10);
  return day >= query.from && day <= query.to;
}
