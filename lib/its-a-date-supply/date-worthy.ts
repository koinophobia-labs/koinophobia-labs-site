/**
 * "What counts as a date" for the supply proxy (Blake, 2026-11-29: "this isn't DoorDash").
 *
 * Source of truth: the date-planner project, shared/DATE-WORTHY.md and
 * shared/not-date-worthy.json (C:\Users\koino\OneDrive\Home Base\projects\date-planner\shared\).
 * ./not-date-worthy.json is a copy of v9 (the same JSON; the shared file is saved with other line endings) (v3: fixed escapes, no express/gas/mart
 * patterns, "gas station" added, chainsExactOnly; v4: Buffalo Wild Wings is second tier, the
 * liquor pattern only means liquor stores, CVS Pharmacy and Target Store; v5: adult venues and
 * non-venues, markets and wings joints as counter, the broad American Restaurant name rule and
 * fast-casual chains such as Roti; v6: counter joints such as BBQ Joint, events and festivals
 * never a bar, counter categories by name, and joint, shack, stand and truck as counter names; v7: daytime-only places after 4 pm and late-friendly places, read by ./daypart.ts). Re-copy it when the shared file changes; the test compares
 * the two when the shared folder is on this machine. v9 (FIXES-BUILD-17 items 6 and 7): adult names
 * ("Magic City") and addresses (adultAddresses), junk names (junkNamePatterns: a URL or domain, "Happy
 * Hour", "Mezzanine 2"), government buildings whatever else they list, and places sharing a pin with
 * an adult venue or a government building (pinDropReasons). v10 (FIXES-BUILD-21 item 11, WO-0370):
 * junk names with a letter repeated 4+ times ("Savanssssss Hood") or an event-rental room ("Event Loft at
 * Underground"), and culture venues whose only URL is a social page (socialOnlyHosts: "Mediatainment").
 */
import { DINING_AND_DRINKING_IDS, FSQ_V5_CATEGORY_IDS } from "./fsq-categories";
import rules from "./not-date-worthy.json";
import { arr, obj, str, type Json } from "./http";
import type { SupplyKind } from "./types";

export const DATE_WORTHY_VERSION: number = rules.version;

/**
 * Official Foursquare category ids (Places API, X-Places-Api-Version 2025-06-17), resolved from
 * the taxonomy table on docs.foursquare.com/data-products/docs/categories on 2026-11-29.
 * Children are listed explicitly because Place Search returns only a place's most granular
 * categories, with no parent ids.
 */
export const FSQ = {
  // Dining and Drinking
  restaurant: "4d4b7105d754a06374d81259",
  fastFood: "4bf58dd8d48988d16e941735",
  foodCourt: "4bf58dd8d48988d120951735",
  foodTruck: "4bf58dd8d48988d1cb941735",
  foodStand: "56aa371be4b08b9a8d57350b",
  snackPlace: "4bf58dd8d48988d1c7941735",
  sandwichSpot: "4bf58dd8d48988d1c5941735",
  deli: "4bf58dd8d48988d146941735",
  bagelShop: "4bf58dd8d48988d179941735",
  donutShop: "4bf58dd8d48988d148941735",
  friedChicken: "4d4ae6fc7a7b7dea34424761",
  hotDog: "4bf58dd8d48988d16f941735",
  bbqJoint: "4bf58dd8d48988d1df931735",
  burgerJoint: "4bf58dd8d48988d16c941735",
  pizzeria: "4bf58dd8d48988d1ca941735",
  saladRestaurant: "4bf58dd8d48988d1bd941735",
  cafeteria: "4bf58dd8d48988d128941735",
  buffet: "52e81612bcbc57f1066b79f4",
  burrito: "4bf58dd8d48988d153941735",
  taco: "4bf58dd8d48988d151941735",
  bakery: "4bf58dd8d48988d16a941735",
  iceCream: "4bf58dd8d48988d1c9941735",
  juiceBar: "4bf58dd8d48988d112941735",
  dessertShop: "4bf58dd8d48988d1d0941735",
  cafeCoffeeTea: "63be6904847c3692a84b9bb6",
  coffeeShop: "4bf58dd8d48988d1e0931735",
  gastropub: "4bf58dd8d48988d155941735",
  bar: "4bf58dd8d48988d116941735",
  lounge: "4bf58dd8d48988d121941735",
  wineBar: "4bf58dd8d48988d123941735",
  cocktailBar: "4bf58dd8d48988d11e941735",
  speakeasy: "4bf58dd8d48988d1d4941735",
  rooftopBar: "5f2c224bb6d05514c70440a3",
  brewery: "50327c8591d4c4b30a586d5d",
  // Retail
  convenienceStore: "4d954b0ea243a5684a65b473",
  groceryStore: "4bf58dd8d48988d118951735",
  organicGrocery: "52f2ab2ebcbc57f1066b8b45",
  supermarket: "52f2ab2ebcbc57f1066b8b46",
  liquorStore: "4bf58dd8d48988d186941735",
  // Travel and Transportation ("Gas Station" in the shared list; the current taxonomy says Fuel Station)
  fuelStation: "4bf58dd8d48988d113951735",
  // Arts and Entertainment, Landmarks and Outdoors, classes
  artsAndEntertainment: "4d4b7104d754a06370d81259",
  arcade: "4bf58dd8d48988d1e1931735",
  bowlingAlley: "4bf58dd8d48988d1e4931735",
  escapeRoom: "5f2c2834b6d05514c704451e",
  miniGolf: "52e81612bcbc57f1066b79eb",
  landmarksAndOutdoors: "4d4b7105d754a06377d81259",
  culinarySchool: "58daa1558bbb0b01f18ec200",
  artSchool: "63be6904847c3692a84b9b9f",
  artStudio: "58daa1558bbb0b01f18ec1d6",
  danceStudio: "4bf58dd8d48988d134941735",
  // Counter-style restaurants the /verify endpoint treats as unsure (FIXES-BUILD-11 A3).
  dumpling: "4bf58dd8d48988d108941735",
  ramen: "55a59bace4b013909087cb24",
  noodle: "4bf58dd8d48988d1d1941735",
  poke: "5bae9231bedf3950379f89d4",
  acaiHouse: "5294c7523cf9994f4e043a62",
  // Sit-down signals for /verify. The taxonomy has no "Fine Dining" category.
  steakhouse: "4bf58dd8d48988d1cc941735",
  seafood: "4bf58dd8d48988d1ce941735",
  italian: "4bf58dd8d48988d110941735",
  trattoria: "55a5a1ebe4b013909087cb7f",
  french: "4bf58dd8d48988d10c941735",
  brasserie: "57558b36e4b065ecebd306b0",
  bistro: "52e81612bcbc57f1066b79f1",
  tapas: "4bf58dd8d48988d1db931735",
  newAmerican: "4bf58dd8d48988d157941735",
  american: "4bf58dd8d48988d14e941735",
} as const;

/** Shared category names (not-date-worthy.json) to ids, with every child in the taxonomy. */
export const CATEGORY_IDS: Record<string, string[]> = {
  "Fast Food Restaurant": [FSQ.fastFood],
  "Food Court": [FSQ.foodCourt],
  "Food Truck": [FSQ.foodTruck],
  "Food Stand": [FSQ.foodStand],
  "Snack Place": [FSQ.snackPlace],
  "Sandwich Spot": [FSQ.sandwichSpot],
  "Deli": [FSQ.deli],
  "Bagel Shop": [FSQ.bagelShop],
  "Donut Shop": [FSQ.donutShop],
  "Fried Chicken Joint": [FSQ.friedChicken],
  "Hot Dog Joint": [FSQ.hotDog],
  "Burger Joint": [FSQ.burgerJoint],
  "Pizzeria": [FSQ.pizzeria],
  "Salad Restaurant": [FSQ.saladRestaurant],
  "Convenience Store": [FSQ.convenienceStore],
  "Gas Station": [FSQ.fuelStation],
  "Grocery Store": [FSQ.groceryStore, FSQ.organicGrocery],
  "Supermarket": [FSQ.supermarket],
  "Liquor Store": [FSQ.liquorStore],
  "Cafeteria": [FSQ.cafeteria],
  "Buffet": [FSQ.buffet],
  "Burrito Restaurant": [FSQ.burrito],
  "Taco Restaurant": [FSQ.taco],
  "Bakery": [FSQ.bakery],
  "Ice Cream Parlor": [FSQ.iceCream],
  "Juice Bar": [FSQ.juiceBar],
  "Coffee Shop": [FSQ.coffeeShop],
};

const CHAIN_ONLY = /\s*\(chain only\)\s*$/i;

function idsFor(names: string[]): Set<string> {
  return new Set(names.flatMap((name) => {
    const bare = name.replace(CHAIN_ONLY, "");
    const ids = CATEGORY_IDS[bare] ?? FSQ_V5_CATEGORY_IDS[bare];
    if (!ids) throw new Error(`not-date-worthy.json: no Foursquare id for category "${name}"`);
    return ids;
  }));
}

const drop = rules.foursquareCategories.drop;
/** Dropped whatever the place is. */
export const DROP_CATEGORY_IDS = idsFor(drop.filter((n) => !CHAIN_ONLY.test(n)));
/** Dropped only when the place is a chain ("Burger Joint (chain only)"). */
export const CHAIN_DROP_CATEGORY_IDS = idsFor(drop.filter((n) => CHAIN_ONLY.test(n)));
/** Can't be told apart from takeout: never on the shelf. */
export const UNSURE_CATEGORY_IDS = idsFor(rules.foursquareCategories.unsureNotLead);

// v5 (FIXES-BUILD-12 S1): adult venues and non-venues are never a date stop.
/** Strip clubs, adult stores, casinos and betting, smoke and vape shops: dropped whatever else is listed. */
export const ADULT_CATEGORY_IDS = idsFor(rules.foursquareCategories.adult);
/** Hookah bars: dropped as adult unless the place also lists another dining or drinks category. */
export const ADULT_UNLESS_DINING_IDS = idsFor(rules.foursquareCategories.adultUnlessDining);
/** Buildings, structures, offices, banks, parking: dropped unless a dining or drinks category is also listed. */
export const NOT_A_VENUE_CATEGORY_IDS = idsFor(rules.foursquareCategories.notAVenue);
export { DINING_AND_DRINKING_IDS };

// v6 (FIXES-BUILD-13 S14): events and festivals are never a bar or a restaurant.
/** The whole Event tree (festivals, parades, street fairs, markets, conferences): dropped whatever else is listed. */
export const EVENT_CATEGORY_IDS = idsFor(rules.foursquareCategories.event);

/** Category names also count, in case Foursquare moves an id (names are stable in its responses). */
const nameSet = (names: string[]) => new Set(names.map((n) => n.replace(CHAIN_ONLY, "").toLowerCase()));
const ADULT_NAMES = nameSet(rules.foursquareCategories.adult);
const ADULT_UNLESS_DINING_NAMES = nameSet(rules.foursquareCategories.adultUnlessDining);
const NOT_A_VENUE_NAMES = nameSet(rules.foursquareCategories.notAVenue);
const EVENT_NAMES = nameSet(rules.foursquareCategories.event);
/** v6: counter and dropped categories count by name too (a "Fried Chicken Joint" whose id we don't know). */
const DROP_CATEGORY_NAMES = nameSet(drop.filter((n) => !CHAIN_ONLY.test(n)));
const CHAIN_DROP_CATEGORY_NAMES = nameSet(drop.filter((n) => CHAIN_ONLY.test(n)));
const UNSURE_CATEGORY_NAMES = nameSet(rules.foursquareCategories.unsureNotLead);

export const ADULT_NAME_PATTERNS = rules.adultNamePatterns.map((p) => new RegExp(p, "i"));
/** v6: "Live On The Green Music Festival" listed as a bar is an event, not a bar. */
export const EVENT_NAME_PATTERNS = rules.eventNamePatterns.map((p) => new RegExp(p, "i"));
export const matchesEventName = (name: string) => EVENT_NAME_PATTERNS.some((re) => re.test(normalizeName(name)));
/** v5: "American Restaurant" alone isn't sit-down when the name says deli, cafe, market, bagel… */
export const COUNTER_NAME_PATTERNS = rules.broadSitDown.counterNamePatterns.map((p) => new RegExp(p, "i"));
export const hasCounterName = (name: string) => COUNTER_NAME_PATTERNS.some((re) => re.test(normalizeName(name)));
export const matchesAdultName = (name: string) => ADULT_NAME_PATTERNS.some((re) => re.test(name) || re.test(normalizeName(name)));

// v9 (FIXES-BUILD-17 items 6 and 7)
/** "magic city" and the other adult name patterns are above; these are known adult venues' street addresses. */
export const ADULT_ADDRESSES = rules.adultAddresses.map((a) => a.match.toLowerCase());
/** Case-insensitive substring of the formatted street address ("241 Forsyth St SW, Atlanta, GA 30303"). */
export const matchesAdultAddress = (address: string | null | undefined) => {
  const text = (address ?? "").toLowerCase().replace(/\s+/g, " ");
  return !!text && ADULT_ADDRESSES.some((match) => text.includes(match));
};
/** A place within this many metres of an adult venue or a government building shares its pin. */
export const PIN_RADIUS_METERS: number = rules.adultPinRadiusMeters;
/** Never a venue: a URL or domain, "Happy Hour", or a room or floor with a number at the end. */
export const JUNK_NAME_PATTERNS = rules.junkNamePatterns.map((p) => new RegExp(p, "i"));
export const matchesJunkName = (name: string) => JUNK_NAME_PATTERNS.some((re) => re.test(name));

/** v10: hosts of social pages (facebook.com, instagram.com…); a culture venue with only these isn't a venue. */
export const SOCIAL_ONLY_HOSTS: readonly string[] = rules.socialOnlyHosts.map((h) => h.toLowerCase());

/** True when the URL's host (without www. or m.) is a social page's, or a subdomain of one. */
export function isSocialUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  host = host.replace(/^(www|m|mobile|web)\./, "");
  return SOCIAL_ONLY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** v10: at least one URL, and every one of them a social page ("Mediatainment": a Facebook page only). */
export function hasOnlySocialUrls(urls: (string | null | undefined)[]): boolean {
  const list = urls.map((u) => (u ?? "").trim()).filter(Boolean);
  return list.length > 0 && list.every(isSocialUrl);
}

export interface CategoryRef { id: string | null; name: string | null }

/** A place's categories as (id, name) pairs, from untrusted Foursquare JSON. */
export function categoryRefs(place: Json): CategoryRef[] {
  return arr(place.categories).map(obj).filter((c): c is Json => !!c)
    .map((c) => ({ id: str(c.fsq_category_id) ?? str(c.id), name: str(c.name) }));
}

const inSet = (c: CategoryRef, ids: ReadonlySet<string>, names: ReadonlySet<string>) =>
  (!!c.id && ids.has(c.id)) || (!!c.name && names.has(c.name.toLowerCase()));

/**
 * v9: Government Building and its children (Capitol Building, City Hall, Courthouse…), by id or by name.
 * Dropped whatever else the place lists: "Senate Mezzanine 2" is a Lounge pinned on the Georgia State Capitol.
 * Names don't count ("Capitol Grille" and "Courthouse Pub" are real places): only categories and pins.
 */
export const GOVERNMENT_CATEGORY_IDS: ReadonlySet<string> = new Set(FSQ_V5_CATEGORY_IDS["Government Building"] ?? []);
const GOVERNMENT_NAMES = /\b(government building|capitol building|city hall|town hall|courthouse|state house|capitol)\b/i;
export const isGovernmentCategory = (c: CategoryRef) => (!!c.id && GOVERNMENT_CATEGORY_IDS.has(c.id)) || (!!c.name && GOVERNMENT_NAMES.test(c.name));
/** A strip club, adult store, casino… (the v5 adult categories), by id or by name. */
export const isAdultCategory = (c: CategoryRef) => inSet(c, ADULT_CATEGORY_IDS, ADULT_NAMES);

/** The place's street address as Foursquare formats it (a Pro field), for the adult address list. */
export function streetAddressOf(place: Json): string | null {
  const location = obj(place.location);
  return str(location?.formatted_address) ?? str(location?.address) ?? null;
}

/** Metres between two points (haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const pointOf = (place: Json) => {
  const lat = typeof place.latitude === "number" ? place.latitude : null;
  const lng = typeof place.longitude === "number" ? place.longitude : null;
  return lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

/**
 * v9: places in one Foursquare answer that share a pin (within PIN_RADIUS_METERS) with an adult venue
 * ("adult") or a government building ("not_a_venue"), by index. This only sees neighbours that are in
 * the same answer, so the adult name and address lists in hardDropReason are the explicit check.
 */
export function pinDropReasons(places: (Json | null)[]): Map<number, "adult" | "not_a_venue"> {
  const anchors: { point: { lat: number; lng: number }; reason: "adult" | "not_a_venue"; index: number }[] = [];
  places.forEach((place, index) => {
    if (!place) return;
    const point = pointOf(place);
    if (!point) return;
    const cats = categoryRefs(place);
    if (cats.some(isAdultCategory)) anchors.push({ point, reason: "adult", index });
    else if (cats.some(isGovernmentCategory)) anchors.push({ point, reason: "not_a_venue", index });
  });
  const out = new Map<number, "adult" | "not_a_venue">();
  if (!anchors.length) return out;
  places.forEach((place, index) => {
    const point = place ? pointOf(place) : null;
    if (!point) return;
    for (const anchor of anchors) {
      if (anchor.index === index || distanceMeters(point, anchor.point) > PIN_RADIUS_METERS) continue;
      if (anchor.reason === "adult" || !out.has(index)) out.set(index, anchor.reason);
    }
  });
  return out;
}

/** v6: dropped, chain-only dropped and counter (unsure) categories, by id or by name. */
export const isDropCategory = (c: CategoryRef) => inSet(c, DROP_CATEGORY_IDS, DROP_CATEGORY_NAMES);
export const isChainDropCategory = (c: CategoryRef) => inSet(c, CHAIN_DROP_CATEGORY_IDS, CHAIN_DROP_CATEGORY_NAMES);
export const isUnsureCategory = (c: CategoryRef) => inSet(c, UNSURE_CATEGORY_IDS, UNSURE_CATEGORY_NAMES);
export const isFastFoodCategory = (c: CategoryRef) => c.id === FSQ.fastFood || c.name?.toLowerCase() === "fast food restaurant";

/**
 * v5 hard drops before any other rule: "adult" (Magic City lists Strip Club and Cocktail Bar and
 * is still dropped) or "not_a_venue" (the Roanoke Building, "Structure"). A hookah bar counts
 * only when nothing else it lists is dining or drinks, and a building only when nothing else is
 * dining or drinks apart from the broad American Restaurant. v6: an Event category (a festival,
 * street fair or market) is `not_a_venue` whatever else it lists, and so is a festival-style name
 * on a place that lists a dining or drinks category ("Live On The Green Music Festival", "Bar").
 */
export function hardDropReason(name: string, cats: CategoryRef[], address: string | null = null): "adult" | "not_a_venue" | null {
  if (matchesAdultName(name)) return "adult";
  // v9: a known adult venue's street address (Asai Magic City at 241 Forsyth St SW lists only restaurants).
  if (matchesAdultAddress(address)) return "adult";
  // v9: a promo or a room, not a venue ("Happy Hour - the5iveto9ine.com", "Senate Mezzanine 2").
  if (matchesJunkName(name)) return "not_a_venue";
  // v9: a capitol, city hall or courthouse is never a bar, whatever else it lists.
  if (cats.some(isGovernmentCategory)) return "not_a_venue";
  if (cats.some((c) => inSet(c, ADULT_CATEGORY_IDS, ADULT_NAMES))) return "adult";
  const hookah = (c: CategoryRef) => inSet(c, ADULT_UNLESS_DINING_IDS, ADULT_UNLESS_DINING_NAMES);
  const dining = (c: CategoryRef) => !!c.id && DINING_AND_DRINKING_IDS.has(c.id) && !hookah(c);
  if (cats.some(hookah) && !cats.some(dining)) return "adult";
  if (cats.some((c) => inSet(c, EVENT_CATEGORY_IDS, EVENT_NAMES))) return "not_a_venue";
  if (matchesEventName(name) && cats.some(dining)) return "not_a_venue";
  // The broad American Restaurant doesn't rescue a building ("Republic Plaza": Office Building, American).
  const venueDining = (c: CategoryRef) => dining(c) && c.id !== FSQ.american;
  if (cats.some((c) => inSet(c, NOT_A_VENUE_CATEGORY_IDS, NOT_A_VENUE_NAMES)) && !cats.some(venueDining)) return "not_a_venue";
  return null;
}

/** A dining or drinks category (the v5 one-word-name rule in /verify). */
export const hasDiningCategory = (cats: CategoryRef[]) => cats.some((c) => !!c.id && DINING_AND_DRINKING_IDS.has(c.id));

/**
 * Only date-ish categories are requested. Food asks for sit-down dining only (each id covers its
 * children): asking for the whole Restaurant tree plus cafés and dessert (#99) filled the ten
 * results with counter spots and pushed The Gage, Cindy's, RPM Seafood and Siena Tavern out.
 * Food results are then judged with the /verify rules (a sit-down category is required); every
 * other kind keeps the shelf filter below.
 */
export const KIND_CATEGORY_IDS: Partial<Record<SupplyKind, string[]>> = {
  food: [FSQ.newAmerican, FSQ.american, FSQ.gastropub, FSQ.steakhouse, FSQ.seafood, FSQ.italian, FSQ.french, FSQ.bistro, FSQ.tapas],
  drinks: [FSQ.bar, FSQ.lounge, FSQ.wineBar, FSQ.cocktailBar, FSQ.speakeasy, FSQ.rooftopBar, FSQ.brewery],
  class: [FSQ.culinarySchool, FSQ.artSchool, FSQ.artStudio, FSQ.danceStudio],
  outdoors: [FSQ.landmarksAndOutdoors],
  games: [FSQ.arcade, FSQ.bowlingAlley, FSQ.escapeRoom, FSQ.miniGolf],
  arts: [FSQ.artsAndEntertainment],
};

// ---------------------------------------------------------------------------------------------
// Names

/**
 * The shared rule: case-insensitive, punctuation removed. "&" reads as "and" (so "&pizza" never
 * turns into "pizza"), apostrophes and periods vanish ("P.F. Chang's" = "PF Changs"), any other
 * punctuation is a space ("Chick-fil-A" = "Chick fil A").
 */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['\u2018\u2019.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function chainList(names: string[]): string[] {
  return [...new Set(names.map(normalizeName).filter(Boolean))];
}
const CHAINS = chainList(rules.chains);
const SECOND_TIER = chainList(rules.secondTierChains);

/** v3: these match only the whole name, so "Target Field" and "Speedway"-named venues survive. */
const EXACT_ONLY = new Set(chainList(rules.chainsExactOnly ?? []));

/**
 * The place name equals the chain or starts with it followed by a space (a location suffix),
 * except chainsExactOnly names, which must be the whole name.
 */
function onList(name: string, list: string[]): boolean {
  const n = normalizeName(name);
  return list.some((chain) => n === chain || (!EXACT_ONLY.has(chain) && n.startsWith(`${chain} `)));
}
export const isBlockedChain = (name: string) => onList(name, CHAINS);
export const isSecondTierChain = (name: string) => onList(name, SECOND_TIER);

/**
 * v2 of the shared JSON wrote "\bdrive..." with a single backslash, which JSON reads as a backspace
 * (U+0008). v3 fixed the escapes; a stray backspace is still read back as \b to be safe.
 */
export const NAME_PATTERNS = rules.namePatterns.map((p) => new RegExp(p.replace(/\u0008/g, "\\b"), "i"));
export const matchesNamePattern = (name: string) => NAME_PATTERNS.some((re) => re.test(name));

// ---------------------------------------------------------------------------------------------
// Foursquare places

export type Verdict =
  | { keep: true; tier: 0 | 1 | 2 }
  | { keep: false; reason: "adult" | "chain_counter" | "fast_food" | "takeout_only" | "not_a_venue" | "unsure_not_lead" };

/** Tier 0 is independent, 1 a chain that isn't listed, 2 a second-tier chain (ranked last). */
export function judgeFoursquarePlace(place: Json): Verdict {
  const name = str(place.name) ?? "";
  const refs = categoryRefs(place).filter((c) => c.id || c.name);
  // `chains` is a Places Pro field (free tier). Its names count like the shared list.
  const chains = arr(place.chains).map(obj).map((c) => str(c?.name)).filter((n): n is string => !!n);
  const isChain = arr(place.chains).length > 0;

  const hard = hardDropReason(name, refs, streetAddressOf(place));
  if (hard) return { keep: false, reason: hard };
  if (isBlockedChain(name) || chains.some(isBlockedChain)) return { keep: false, reason: "chain_counter" };
  if (matchesNamePattern(name)) return { keep: false, reason: "takeout_only" };
  if (refs.some(isDropCategory)) return { keep: false, reason: refs.some(isFastFoodCategory) ? "fast_food" : "not_a_venue" };
  const secondTier = isSecondTierChain(name) || chains.some(isSecondTierChain);
  if ((isChain || secondTier) && refs.some(isChainDropCategory)) return { keep: false, reason: "chain_counter" };
  // Unsure: no category, or only categories that can't be told apart from takeout. A bar that
  // also lists Pizzeria is still a bar.
  if (!refs.length || refs.every(isUnsureCategory)) return { keep: false, reason: "unsure_not_lead" };
  return { keep: true, tier: secondTier ? 2 : isChain ? 1 : 0 };
}
