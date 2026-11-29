import { tagUrl } from "./affiliate";
import { startInRange, wantsKind } from "./input";
import { arr, getJson, httpsUrl, num, obj, round4, statusOf, str, type Json } from "./http";
import type { AdapterContext, AdapterResult, SupplyItem, SupplyKind, SupplyQuery } from "./types";

/**
 * SeatGeek Platform API, GET /2/events with a client_id.
 * Docs: https://developer.seatgeek.com (client-rendered; the request format below follows
 * the long-standing public /2/events reference) and terms at https://seatgeek.com/api-terms.
 * Results are deduplicated against Ticketmaster in dedupe.ts.
 */
export const SEATGEEK_ENDPOINT = "https://api.seatgeek.com/2/events";
export const SEATGEEK_ATTR = "SeatGeek";
const RANGE = "15mi";
const PAGE_SIZE = "100";
export const SEATGEEK_KINDS: SupplyKind[] = ["music", "sports", "comedy", "theatre", "arts", "festival", "film"];

export function seatgeekUrl(query: SupplyQuery, clientId: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    lat: query.lat.toFixed(2),
    lon: query.lng.toFixed(2),
    range: RANGE,
    "datetime_local.gte": `${query.from}T00:00:00`,
    "datetime_local.lte": `${query.to}T23:59:59`,
    per_page: PAGE_SIZE,
    sort: "datetime_local.asc",
  });
  return `${SEATGEEK_ENDPOINT}?${params}`;
}

export function seatgeekKind(event: Json): SupplyKind | null {
  const labels = [str(event.type), ...arr(event.taxonomies).map((t) => str(obj(t)?.name))]
    .filter((l): l is string => !!l)
    .map((l) => l.toLowerCase());
  const has = (...needles: string[]) => labels.some((l) => needles.some((n) => l.includes(n)));
  if (has("comedy")) return "comedy";
  if (has("music_festival", "festival")) return "festival";
  if (has("concert", "music")) return "music";
  if (has("sports", "nba", "nfl", "mlb", "nhl", "mls", "ncaa", "wnba", "boxing", "mma", "tennis", "golf", "racing", "wrestling", "soccer", "hockey", "baseball", "basketball", "football")) return "sports";
  if (has("theater", "theatre", "broadway", "musical", "opera")) return "theatre";
  if (has("film", "movie", "cinema")) return "film";
  if (has("classical", "dance", "ballet", "literary", "arts")) return "arts";
  return null;
}

function pickImage(event: Json): string | null {
  for (const performer of arr(event.performers)) {
    const p = obj(performer);
    const image = httpsUrl(obj(p?.images)?.huge) ?? httpsUrl(p?.image);
    if (image) return image;
  }
  return null;
}

export function mapSeatgeekEvent(raw: unknown, env: AdapterContext["env"]): SupplyItem | null {
  const event = obj(raw);
  if (!event) return null;
  const id = num(event.id) ?? str(event.id);
  const name = str(event.title) ?? str(event.short_title);
  const url = httpsUrl(event.url);
  const kind = seatgeekKind(event);
  const local = str(event.datetime_local);
  if (id === null || !name || !url || !kind || !local || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(local)) return null;
  if (event.datetime_tbd === true) return null;
  const start = event.time_tbd === true ? local.slice(0, 10) : local.slice(0, 16);
  const venue = obj(event.venue);
  const location = obj(venue?.location);
  const stats = obj(event.stats);
  const min = num(stats?.lowest_price);
  const max = num(stats?.highest_price);
  return {
    id: `sg:${id}`,
    src: "seatgeek",
    type: "event",
    name,
    kind,
    venue: str(venue?.name),
    area: str(venue?.city),
    lat: round4(num(location?.lat)),
    lng: round4(num(location?.lon)),
    start,
    end: null,
    price: min === null && max === null ? null : { min, max, cur: "USD" },
    img: pickImage(event),
    imgCredit: null,
    url: tagUrl(url, env),
    attr: SEATGEEK_ATTR,
  };
}

export async function fetchSeatgeek(query: SupplyQuery, ctx: AdapterContext): Promise<AdapterResult> {
  const clientId = ctx.env.SEATGEEK_CLIENT_ID?.trim();
  if (!clientId) return { status: "no_key", items: [] };
  if (!SEATGEEK_KINDS.some((kind) => wantsKind(query, kind))) return { status: "ok", items: [] };
  try {
    const body = obj(await getJson(ctx, seatgeekUrl(query, clientId)));
    const items = arr(body?.events)
      .map((event) => mapSeatgeekEvent(event, ctx.env))
      .filter((item): item is SupplyItem => !!item && wantsKind(query, item.kind) && startInRange(item.start, query));
    return { status: "ok", items };
  } catch (error) {
    return { status: statusOf(error), items: [] };
  }
}
