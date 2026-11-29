import { tagUrl } from "./affiliate";
import { KIND_CATEGORY_IDS, judgeFoursquarePlace } from "./date-worthy";
import { arr, getJson, num, obj, round4, statusOf, str } from "./http";
import type { AdapterContext, AdapterResult, SourceStatus, SupplyItem, SupplyKind, SupplyQuery } from "./types";

/**
 * Foursquare Places API (places-api.foursquare.com), GET /places/search.
 * Docs: https://docs.foursquare.com/fsq-developers-places/reference/place-search
 * Auth is a service key as a Bearer token plus the X-Places-Api-Version header.
 * Crediting policy: show "Powered by Foursquare"; links back to the venue page use
 * https://foursquare.com/v/<slug>/<fsq_place_id> without rel="nofollow".
 */
export const FOURSQUARE_ENDPOINT = "https://places-api.foursquare.com/places/search";
export const FOURSQUARE_API_VERSION = "2025-06-17";
export const FOURSQUARE_ATTR = "Powered by Foursquare";
const RADIUS_METERS = "3000";
const LIMIT = "10";
const MAX_CALLS = 3;
/**
 * Places Pro fields only (the free tier). Price, rating, photos, hours and tips are Premium,
 * so they are never requested: we pay nothing for photos or premium fields.
 */
export const FOURSQUARE_FIELDS = "fsq_place_id,name,latitude,longitude,categories,chains,location";

/** Venue kinds and the search text for each. Event-only kinds never call Foursquare. */
const VENUE_QUERIES: Partial<Record<SupplyKind, string>> = {
  food: "restaurant",
  drinks: "cocktail bar",
  class: "class workshop",
  outdoors: "park",
  games: "arcade",
  arts: "art gallery",
};
export const FOURSQUARE_KINDS = Object.keys(VENUE_QUERIES) as SupplyKind[];
const DEFAULT_KINDS: SupplyKind[] = ["food", "drinks"];

export function foursquareKinds(query: SupplyQuery): SupplyKind[] {
  const kinds = query.kinds.length ? query.kinds.filter((kind) => kind in VENUE_QUERIES) : DEFAULT_KINDS;
  return kinds.slice(0, MAX_CALLS);
}

export function foursquareUrl(query: SupplyQuery, kind: SupplyKind): string {
  const params = new URLSearchParams({
    ll: `${query.lat.toFixed(2)},${query.lng.toFixed(2)}`,
    radius: RADIUS_METERS,
    query: VENUE_QUERIES[kind] ?? kind,
    limit: LIMIT,
    fields: FOURSQUARE_FIELDS,
  });
  const categories = KIND_CATEGORY_IDS[kind];
  if (categories?.length) params.set("fsq_category_ids", categories.join(","));
  return `${FOURSQUARE_ENDPOINT}?${params}`;
}

function slug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "place";
}

export function mapFoursquarePlace(raw: unknown, kind: SupplyKind, env: AdapterContext["env"]): SupplyItem | null {
  const place = obj(raw);
  if (!place) return null;
  const id = str(place.fsq_place_id);
  const name = str(place.name);
  if (!id || !/^[A-Za-z0-9]+$/.test(id) || !name) return null;
  const location = obj(place.location);
  return {
    id: `fsq:${id}`,
    src: "foursquare",
    type: "venue",
    name,
    kind,
    venue: name,
    area: str(location?.neighborhood) ?? str(arr(location?.neighborhood)[0]) ?? str(location?.locality),
    lat: round4(num(place.latitude)),
    lng: round4(num(place.longitude)),
    start: null,
    end: null,
    price: null,
    img: null,
    imgCredit: null,
    url: tagUrl(`https://foursquare.com/v/${slug(name)}/${id}`, env),
    attr: FOURSQUARE_ATTR,
  };
}

export async function fetchFoursquare(query: SupplyQuery, ctx: AdapterContext): Promise<AdapterResult> {
  const apiKey = ctx.env.FOURSQUARE_API_KEY?.trim();
  if (!apiKey) return { status: "no_key", items: [] };
  const kinds = foursquareKinds(query);
  if (!kinds.length) return { status: "ok", items: [] };
  const headers = { authorization: `Bearer ${apiKey}`, "x-places-api-version": FOURSQUARE_API_VERSION };
  type Ranked = { item: SupplyItem; tier: number };
  const results = await Promise.all(kinds.map(async (kind) => {
    try {
      const body = obj(await getJson(ctx, foursquareUrl(query, kind), headers));
      const items = arr(body?.results).flatMap((raw): Ranked[] => {
        const place = obj(raw);
        // DATE-WORTHY.md: takeout, fast food and counter chains never reach the shelf.
        const verdict = place ? judgeFoursquarePlace(place) : null;
        const item = verdict?.keep ? mapFoursquarePlace(place, kind, ctx.env) : null;
        return item && verdict?.keep ? [{ item, tier: verdict.tier }] : [];
      });
      return { status: "ok" as SourceStatus, items };
    } catch (error) {
      return { status: statusOf(error) as SourceStatus, items: [] as Ranked[] };
    }
  }));
  const seen = new Set<string>();
  // Independents first, then other chains, then second-tier chains; Foursquare's order within each.
  const items = results
    .flatMap((r) => r.items)
    .filter(({ item }) => (seen.has(item.id) ? false : (seen.add(item.id), true)))
    .sort((a, b) => a.tier - b.tier)
    .map(({ item }) => item);
  const ok = results.some((r) => r.status === "ok");
  return { status: ok ? "ok" : results[0].status, items };
}
