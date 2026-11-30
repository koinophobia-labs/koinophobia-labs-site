import type { FoursquareSpend } from "./spend";

/**
 * It's a Date supply proxy: shared types. The contract lives in the date-planner project
 * (shared/SUPPLY-API.md, v1). The apps never call providers directly; they call
 * GET /api/its-a-date/supply and this proxy holds the keys.
 */

export const SUPPLY_KINDS = [
  "music", "comedy", "sports", "theatre", "arts", "food",
  "drinks", "class", "outdoors", "festival", "film", "games",
] as const;
export type SupplyKind = (typeof SUPPLY_KINDS)[number];

export type SourceName = "ticketmaster" | "seatgeek" | "foursquare";
/** `ok` and `no_key` and `timeout` come from the contract; `error` covers any other provider failure. */
export type SourceStatus = "ok" | "no_key" | "timeout" | "error";

export interface ImgCredit { author: string; license: string; url: string }

export interface SupplyPrice { min: number | null; max: number | null; cur: string }

export interface SupplyItem {
  id: string;
  src: SourceName;
  type: "event" | "venue";
  name: string;
  kind: SupplyKind;
  venue: string | null;
  area: string | null;
  lat: number | null;
  lng: number | null;
  /** Local time with no offset, "YYYY-MM-DDTHH:MM". Date only ("YYYY-MM-DD") when the provider has no time yet. */
  start: string | null;
  end: string | null;
  price: SupplyPrice | null;
  img: string | null;
  /** Credit for a free Commons photo (SUPPLY-API.md "Place photos"). Null for event images and no photo. */
  imgCredit: ImgCredit | null;
  url: string;
  attr: string;
}

export interface SupplyResponse {
  v: 1;
  cell: string;
  fetched: string;
  items: SupplyItem[];
  sources: Record<SourceName, SourceStatus>;
}

export interface SupplyQuery {
  lat: number;
  lng: number;
  /** "41.88,-87.63" */
  cell: string;
  from: string;
  to: string;
  /** Sorted and deduplicated. Empty means every kind. */
  kinds: SupplyKind[];
}

export type Env = Record<string, string | undefined>;
export type FetchLike = (
  input: string,
  init?: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<Response>;

export interface AdapterContext {
  fetch: FetchLike;
  env: Env;
  timeoutMs: number;
  /** The monthly Foursquare cap (WO-0367). Defaults to the instance-wide gate. */
  spend?: FoursquareSpend;
}

export interface ProviderErrorDetail { httpStatus: number | null; providerCode: string | null }

/** `error`: the HTTP status and provider code of a failure, for logs only (never sent to the apps). */
/**
 * `budget`: the monthly Foursquare cap stopped at least one call (WO-0367), for logs only. The apps
 * see the usual failure status ("error"), so they fall back to their curated spots as they already do.
 */
export interface AdapterResult { status: SourceStatus; items: SupplyItem[]; error?: ProviderErrorDetail; budget?: boolean }
