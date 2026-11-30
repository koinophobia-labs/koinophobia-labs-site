import { tagUrl } from "./affiliate";
import { KIND_CATEGORY_IDS, judgeFoursquarePlace, normalizeName, pinDropReasons } from "./date-worthy";
import { arr, errorDetail, getJson, num, obj, round4, statusOf, str } from "./http";
import { sharedFoursquareSpend, underBudget } from "./spend";
import type { AdapterContext, AdapterResult, ProviderErrorDetail, SourceStatus, SupplyItem, SupplyKind, SupplyQuery } from "./types";
import { classifyPlace } from "./verify";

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
/** Food asks for more, since only sit-down places survive the /verify rules. */
const FOOD_LIMIT = "20";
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
    limit: kind === "food" ? FOOD_LIMIT : LIMIT,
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

/**
 * Shelf tier for a place, or null when it never goes on the shelf. Food uses the /verify rules:
 * it needs a sit-down category (tableService "yes") and `keep` (tier 0) or `second` (a sit-down
 * or second-tier chain, tier 2). Counter or unsure food never goes on the shelf. Other kinds keep
 * the shelf filter: 0 independent, 1 unlisted chain, 2 second-tier chain.
 */
export function shelfTier(place: Record<string, unknown>, kind: SupplyKind): number | null {
  if (kind === "food") {
    const verdict = classifyPlace(place);
    if (verdict.tableService !== "yes") return null;
    return verdict.dateWorthy === "keep" ? 0 : verdict.dateWorthy === "second" ? 2 : null;
  }
  const verdict = judgeFoursquarePlace(place);
  return verdict.keep ? verdict.tier : null;
}

/**
 * One tile per place name: "Goddess and the Baker, 181 W Madison" and "Goddess and the Baker"
 * are the same place. The location suffix after a comma, dash or bracket is ignored.
 */
export function placeNameKey(name: string): string {
  return normalizeName(name.split(/\s*(?:,|\s[-–—]\s|\()/)[0] || name);
}

export async function fetchFoursquare(query: SupplyQuery, ctx: AdapterContext): Promise<AdapterResult> {
  const apiKey = ctx.env.FOURSQUARE_API_KEY?.trim();
  if (!apiKey) return { status: "no_key", items: [] };
  const kinds = foursquareKinds(query);
  if (!kinds.length) return { status: "ok", items: [] };
  const headers = { authorization: `Bearer ${apiKey}`, "x-places-api-version": FOURSQUARE_API_VERSION };
  const spend = ctx.spend ?? sharedFoursquareSpend();
  type Ranked = { item: SupplyItem; tier: number };
  const results = await Promise.all(kinds.map(async (kind) => {
    try {
      // One Pro call per kind, under the monthly cap (WO-0367). Over the cap the kind reports "error".
      const call = await underBudget(spend, "pro", () => getJson(ctx, foursquareUrl(query, kind), headers));
      if (!call) return { status: "error" as SourceStatus, items: [] as Ranked[], error: undefined as ProviderErrorDetail | undefined, budget: true };
      const body = obj(call.value);
      const raw = arr(body?.results).map(obj);
      // v9: a place sharing a pin with an adult venue or a government building in the same answer drops.
      const pinned = pinDropReasons(raw);
      const items = raw.flatMap((place, index): Ranked[] => {
        // DATE-WORTHY.md: takeout, fast food and counter places never reach the shelf.
        const tier = place && !pinned.has(index) ? shelfTier(place, kind) : null;
        const item = tier === null ? null : mapFoursquarePlace(place, kind, ctx.env);
        return item && tier !== null ? [{ item, tier }] : [];
      });
      return { status: "ok" as SourceStatus, items, error: undefined as ProviderErrorDetail | undefined, budget: false };
    } catch (error) {
      return { status: statusOf(error) as SourceStatus, items: [] as Ranked[], error: errorDetail(error), budget: false };
    }
  }));
  const seen = new Set<string>();
  const once = (key: string) => (seen.has(key) ? false : (seen.add(key), true));
  // Independents first, then other chains, then second-tier chains; Foursquare's order within each.
  // One tile per place: the same id, or the same name with a location suffix.
  const items = results
    .flatMap((r) => r.items)
    .filter(({ item }) => {
      const id = once(item.id);
      const name = once(`name:${placeNameKey(item.name)}`);
      return id && name;
    })
    .sort((a, b) => a.tier - b.tier)
    .map(({ item }) => item);
  const ok = results.some((r) => r.status === "ok");
  const error = results.find((r) => r.error)?.error;
  const budget = results.some((r) => r.budget);
  return { status: ok ? "ok" : results[0].status, items, ...(error ? { error } : {}), ...(budget ? { budget } : {}) };
}
