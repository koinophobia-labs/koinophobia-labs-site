/**
 * Evening and late rules (date-planner playtest/FIXES-BUILD-15.md items 2 and 3, not-date-worthy.json v7;
 * the v8 daytime name rule is FIXES-BUILD-16 item 4).
 *
 * - Daytime-only places (`foursquareCategories.eveningExclude`) are never evening or late stops:
 *   Breakfast Spot, Bagel Shop, Brunch, Bakery and Juice Bar always; Café only when it is the
 *   place's only dining category; Diner unless the name or a category says late-night or 24-hour
 *   (`lateNamePatterns`). A bar or pub category (`eveningRescue`) keeps the place.
 * - Late-friendly places (`foursquareCategories.lateFriendly`) rank first for daypart `late`:
 *   gastropub, pizza with a sit-down category, izakaya, a late-night diner, a cocktail bar with
 *   food, and a restaurant that also lists a bar.
 *
 * Categories match by Foursquare id where the id is known and always by name, so an id that
 * Foursquare moves can't let a breakfast place through.
 */
import { FSQ, normalizeName, type CategoryRef } from "./date-worthy";
import { DINING_AND_DRINKING_IDS } from "./fsq-categories";
import rules from "./not-date-worthy.json";
import { BROAD_SIT_DOWN_IDS, SIT_DOWN_IDS } from "./verify";

/** Ids for the v7 names that aren't in FSQ yet (official taxonomy; names count as well). */
export const FSQ_V7 = {
  breakfastSpot: "4bf58dd8d48988d143941735",
  diner: "4bf58dd8d48988d147941735",
  cafe: "4bf58dd8d48988d16d941735",
} as const;

const QUALIFIER = /\s*\(([^)]*)\)\s*$/;
const bare = (name: string) => normalizeName(name.replace(QUALIFIER, ""));
const qualifier = (name: string) => QUALIFIER.exec(name)?.[1].toLowerCase() ?? null;

const KNOWN_IDS: Record<string, string> = {
  "breakfast spot": FSQ_V7.breakfastSpot,
  "bagel shop": FSQ.bagelShop,
  bakery: FSQ.bakery,
  "juice bar": FSQ.juiceBar,
  cafe: FSQ_V7.cafe,
  diner: FSQ_V7.diner,
  bar: FSQ.bar,
  lounge: FSQ.lounge,
  "wine bar": FSQ.wineBar,
  "cocktail bar": FSQ.cocktailBar,
  speakeasy: FSQ.speakeasy,
  brewery: FSQ.brewery,
  gastropub: FSQ.gastropub,
  pizzeria: FSQ.pizzeria,
};

const v7 = rules.foursquareCategories;
const exclude = v7.eveningExclude;
/** Always daytime-only (Brunch matches any category name with the word brunch). */
const EXCLUDE_ALWAYS = new Set(exclude.filter((n) => !qualifier(n)).map(bare));
/** Daytime-only when it is the only dining category ("Café (only)"). */
const EXCLUDE_WHEN_ALONE = new Set(exclude.filter((n) => qualifier(n) === "only").map(bare));
/** Daytime-only unless the name or a category says late ("Diner (unless late)"). */
const EXCLUDE_UNLESS_LATE = new Set(exclude.filter((n) => qualifier(n) === "unless late").map(bare));
const RESCUE = new Set(v7.eveningRescue.map(bare));
const LATE_PLAIN = new Set(v7.lateFriendly.filter((n) => !qualifier(n) && !n.includes("+")).map(bare));

export const LATE_NAME_PATTERNS = rules.lateNamePatterns.map((p) => new RegExp(p, "i"));
export const matchesLateName = (name: string) => LATE_NAME_PATTERNS.some((re) => re.test(normalizeName(name)));

/** v8: names that say breakfast, pancakes, waffles, brunch, bagels or donuts (Atlanta Breakfast Club). */
export const DAYTIME_NAME_PATTERNS = rules.daytimeNamePatterns.map((p) => new RegExp(p, "i"));
export const matchesDaytimeName = (name: string) => DAYTIME_NAME_PATTERNS.some((re) => re.test(normalizeName(name)));

const catName = (c: CategoryRef) => (c.name ? normalizeName(c.name) : "");
function inNames(c: CategoryRef, names: ReadonlySet<string>): boolean {
  const name = catName(c);
  if (name && names.has(name)) return true;
  return !!c.id && [...names].some((n) => KNOWN_IDS[n] === c.id);
}
const isBrunch = (c: CategoryRef) => EXCLUDE_ALWAYS.has("brunch") && /\bbrunch\b/.test(catName(c));

/** A bar or pub category: keeps a daytime place in the evening, and makes a restaurant late-friendly. */
export const isBarCategory = (c: CategoryRef) => inNames(c, RESCUE);

const DRINKS_SIT_DOWN = new Set<string>([FSQ.wineBar, FSQ.cocktailBar, FSQ.speakeasy]);
const FOOD_NAME = /\b(restaurant|pizzeria|izakaya|diner|gastropub|steakhouse|bistro|brasserie|trattoria|osteria|tapas|eatery|kitchen|chophouse|grill)\b/;

/** A food category, not a drinks one: what "cocktail bar with food" needs. */
export function isFoodCategory(c: CategoryRef): boolean {
  if (isBarCategory(c) && catName(c) !== "gastropub") return false;
  if (c.id && ((SIT_DOWN_IDS.has(c.id) && !DRINKS_SIT_DOWN.has(c.id)) || BROAD_SIT_DOWN_IDS.has(c.id))) return true;
  return FOOD_NAME.test(catName(c));
}

const isDining = (c: CategoryRef) => (c.id ? DINING_AND_DRINKING_IDS.has(c.id) : !!catName(c));

/** A late-night or 24-hour place, by its name or a category name. */
export const saysLate = (name: string, cats: CategoryRef[]) => matchesLateName(name) || cats.some((c) => !!c.name && matchesLateName(c.name));

/**
 * Never an evening or late stop (v7 eveningExclude). Lou Mitchell's (Breakfast Spot, Diner) and
 * Milk & Honey (Café, Breakfast Spot) are daytime-only; a 24-hour diner and Gibsons are not.
 * v8: so is a place whose name says Breakfast Club, pancake, waffle, brunch, bagel or donut
 * (Atlanta Breakfast Club, listed only as American Restaurant), unless it is a bar or says late.
 */
export function isDaytimeOnly(name: string, cats: CategoryRef[]): boolean {
  if (cats.some(isBarCategory)) return false;
  if (cats.some((c) => inNames(c, EXCLUDE_ALWAYS) || isBrunch(c))) return true;
  const late = saysLate(name, cats);
  // v8: the name counts even when the only category is the broad American Restaurant.
  if (!late && matchesDaytimeName(name)) return true;
  if (!late && cats.some((c) => inNames(c, EXCLUDE_UNLESS_LATE))) return true;
  const dining = cats.filter(isDining);
  return dining.length > 0 && dining.every((c) => inNames(c, EXCLUDE_WHEN_ALONE));
}

/**
 * Late-friendly (v7 lateFriendly): a gastropub, pizza or izakaya category, a late-night or
 * 24-hour diner, a cocktail bar that also lists food, or a restaurant that also lists a bar.
 */
export function isLateFriendly(name: string, cats: CategoryRef[]): boolean {
  if (cats.some((c) => inNames(c, LATE_PLAIN))) return true;
  if (cats.some((c) => inNames(c, EXCLUDE_UNLESS_LATE)) && saysLate(name, cats)) return true;
  const food = cats.some(isFoodCategory);
  if (food && cats.some((c) => c.id === FSQ.cocktailBar || catName(c) === "cocktail bar")) return true;
  return food && cats.some(isBarCategory);
}
