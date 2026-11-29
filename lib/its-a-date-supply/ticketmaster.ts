import { tagUrl } from "./affiliate";
import { addDays, startInRange, wantsKind } from "./input";
import { arr, getJson, httpsUrl, num, obj, round4, statusOf, str, type Json } from "./http";
import type { AdapterContext, AdapterResult, SupplyItem, SupplyKind, SupplyPrice, SupplyQuery } from "./types";

/**
 * Ticketmaster Discovery API v2, event search.
 * Docs: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/
 * `latlong` is deprecated, so the point goes in `geoPoint` as a geohash.
 * Terms: cache only for reasonable periods (we use 6 h), remove content within 24 h on request,
 * don't replicate the Ticketmaster experience; purchases happen on Ticketmaster under its terms.
 */
export const TICKETMASTER_ENDPOINT = "https://app.ticketmaster.com/discovery/v2/events.json";
export const TICKETMASTER_ATTR = "Ticketmaster";
const RADIUS_MILES = "15";
const PAGE_SIZE = "100";

const KIND_TO_CLASSIFICATION: Partial<Record<SupplyKind, string>> = {
  music: "Music",
  sports: "Sports",
  comedy: "Comedy",
  theatre: "Theatre",
  arts: "Arts & Theatre",
  film: "Film",
  festival: "Fairs & Festivals",
};
export const TICKETMASTER_KINDS = Object.keys(KIND_TO_CLASSIFICATION) as SupplyKind[];

const GEOHASH_ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz";
export function geohash(lat: number, lng: number, precision = 6): string {
  let latMin = -90, latMax = 90, lngMin = -180, lngMax = 180;
  let hash = "", bit = 0, ch = 0, evenBit = true;
  while (hash.length < precision) {
    if (evenBit) {
      const mid = (lngMin + lngMax) / 2;
      if (lng >= mid) { ch = ch * 2 + 1; lngMin = mid; } else { ch *= 2; lngMax = mid; }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) { ch = ch * 2 + 1; latMin = mid; } else { ch *= 2; latMax = mid; }
    }
    evenBit = !evenBit;
    if (++bit === 5) { hash += GEOHASH_ALPHABET[ch]; bit = 0; ch = 0; }
  }
  return hash;
}

export function ticketmasterUrl(query: SupplyQuery, apiKey: string): string {
  const params = new URLSearchParams({
    apikey: apiKey,
    geoPoint: geohash(query.lat, query.lng),
    radius: RADIUS_MILES,
    unit: "miles",
    // The window is in UTC; pad a day each side and filter on the local date afterwards.
    startDateTime: `${addDays(query.from, -1)}T00:00:00Z`,
    endDateTime: `${addDays(query.to, 1)}T23:59:59Z`,
    size: PAGE_SIZE,
    sort: "date,asc",
  });
  const classifications = query.kinds.map((kind) => KIND_TO_CLASSIFICATION[kind]).filter(Boolean);
  if (classifications.length) params.set("classificationName", classifications.join(","));
  return `${TICKETMASTER_ENDPOINT}?${params}`;
}

function names(event: Json): { segment: string; genres: string[] } {
  const classifications = arr(event.classifications).map(obj).filter((c): c is Json => !!c);
  const primary = classifications.find((c) => c.primary === true) ?? classifications[0];
  const segment = str(obj(primary?.segment)?.name)?.toLowerCase() ?? "";
  const genres = classifications.flatMap((c) => [obj(c.genre)?.name, obj(c.subGenre)?.name].map(str)).filter((g): g is string => !!g).map((g) => g.toLowerCase());
  return { segment, genres };
}

export function ticketmasterKind(event: Json): SupplyKind | null {
  const { segment, genres } = names(event);
  if (genres.some((g) => g.includes("comedy"))) return "comedy";
  if (genres.some((g) => g.includes("festival"))) return "festival";
  if (segment === "music") return "music";
  if (segment === "sports") return "sports";
  if (segment === "film") return "film";
  if (segment === "arts & theatre") {
    return genres.some((g) => g.includes("theatre") || g.includes("musical") || g.includes("opera")) ? "theatre" : "arts";
  }
  return null;
}

function pickImage(event: Json): string | null {
  const images = arr(event.images).map(obj).filter((i): i is Json => !!i && !!httpsUrl(i.url));
  if (!images.length) return null;
  const score = (image: Json) => {
    const width = num(image.width) ?? 0;
    return (image.ratio === "16_9" ? 10_000 : 0) + (image.fallback === true ? -20_000 : 0) - Math.abs(width - 1024) / 10;
  };
  return httpsUrl(images.sort((a, b) => score(b) - score(a))[0].url);
}

function price(event: Json): SupplyPrice | null {
  const ranges = arr(event.priceRanges).map(obj).filter((r): r is Json => !!r);
  const mins = ranges.map((r) => num(r.min)).filter((n): n is number => n !== null);
  const maxes = ranges.map((r) => num(r.max)).filter((n): n is number => n !== null);
  if (!mins.length && !maxes.length) return null;
  const cur = ranges.map((r) => str(r.currency)).find(Boolean) ?? "USD";
  return { min: mins.length ? Math.min(...mins) : null, max: maxes.length ? Math.max(...maxes) : null, cur };
}

export function mapTicketmasterEvent(raw: unknown, env: AdapterContext["env"]): SupplyItem | null {
  const event = obj(raw);
  if (!event) return null;
  const id = str(event.id);
  const name = str(event.name);
  const url = httpsUrl(event.url);
  const kind = ticketmasterKind(event);
  if (!id || !name || !url || !kind) return null;
  const dates = obj(event.dates);
  const status = str(obj(dates?.status)?.code);
  if (status === "cancelled" || status === "canceled" || status === "postponed") return null;
  const startObj = obj(dates?.start);
  const localDate = str(startObj?.localDate);
  if (!localDate || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return null;
  const localTime = str(startObj?.localTime);
  const start = localTime && /^\d{2}:\d{2}/.test(localTime) && startObj?.noSpecificTime !== true && startObj?.timeTBA !== true
    ? `${localDate}T${localTime.slice(0, 5)}`
    : localDate;
  const venue = obj(arr(obj(event._embedded)?.venues)[0]);
  const location = obj(venue?.location);
  return {
    id: `tm:${id}`,
    src: "ticketmaster",
    type: "event",
    name,
    kind,
    venue: str(venue?.name),
    area: str(obj(venue?.city)?.name),
    lat: round4(num(location?.latitude)),
    lng: round4(num(location?.longitude)),
    start,
    end: null,
    price: price(event),
    img: pickImage(event),
    imgCredit: null,
    url: tagUrl(url, env),
    attr: TICKETMASTER_ATTR,
  };
}

export async function fetchTicketmaster(query: SupplyQuery, ctx: AdapterContext): Promise<AdapterResult> {
  const apiKey = ctx.env.TICKETMASTER_API_KEY?.trim();
  if (!apiKey) return { status: "no_key", items: [] };
  if (!TICKETMASTER_KINDS.some((kind) => wantsKind(query, kind))) return { status: "ok", items: [] };
  try {
    const body = obj(await getJson(ctx, ticketmasterUrl(query, apiKey)));
    const items = arr(obj(body?._embedded)?.events)
      .map((event) => mapTicketmasterEvent(event, ctx.env))
      .filter((item): item is SupplyItem => !!item && wantsKind(query, item.kind) && startInRange(item.start, query));
    return { status: "ok", items };
  } catch (error) {
    return { status: statusOf(error), items: [] };
  }
}
