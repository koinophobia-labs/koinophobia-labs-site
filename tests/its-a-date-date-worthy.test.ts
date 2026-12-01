// Date-worthy filter for the supply proxy. Source of truth: the date-planner project,
// shared/DATE-WORTHY.md and shared/not-date-worthy.json
// (C:\Users\koino\OneDrive\Home Base\projects\date-planner\shared\). The repo keeps a copy in
// lib/its-a-date-supply/not-date-worthy.json; the drift test below compares the two when the
// shared folder is on this machine, and is skipped elsewhere (CI).
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import {
  CATEGORY_IDS, CHAIN_DROP_CATEGORY_IDS, DATE_WORTHY_VERSION, DROP_CATEGORY_IDS, FSQ, KIND_CATEGORY_IDS, UNSURE_CATEGORY_IDS,
  isBlockedChain, isSecondTierChain, judgeFoursquarePlace, matchesNamePattern, normalizeName,
} from "../lib/its-a-date-supply/date-worthy";
import { FSQ_V5_CATEGORY_IDS } from "../lib/its-a-date-supply/fsq-categories";
import { FOURSQUARE_FIELDS, placeNameKey, shelfTier } from "../lib/its-a-date-supply/foursquare";
import { handleSupplyRequest } from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyResponse } from "../lib/its-a-date-supply/types";

const SHARED = "C:\\Users\\koino\\OneDrive\\Home Base\\projects\\date-planner\\shared\\not-date-worthy.json";
const COPY = path.join(__dirname, "..", "lib", "its-a-date-supply", "not-date-worthy.json");
const PLACES = fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-supply", "foursquare-date-worthy.json"), "utf8");
const places = JSON.parse(PLACES).results as Record<string, unknown>[];
const byName = (name: string) => places.find((p) => p.name === name) as Record<string, unknown>;

test("the rules copy is v6 and matches the shared copy when it is on this machine", (t) => {
  assert.equal(DATE_WORTHY_VERSION, 10);
  const copy = JSON.parse(fs.readFileSync(COPY, "utf8"));
  assert.ok(copy.secondTierChains.includes("Buffalo Wild Wings") && !copy.chains.includes("Buffalo Wild Wings"), "v4");
  assert.ok(copy.secondTierChains.includes("Starbucks"), "v2: coffee chains are second tier");
  assert.ok(!copy.chains.includes("Starbucks"));
  assert.ok(!copy.foursquareCategories.unsureNotLead.includes("Coffee Shop"), "v2: coffee shops are fine");
  assert.ok(!copy.foursquareCategories.drop.some((n: string) => n.startsWith("Coffee Shop")));
  assert.deepEqual(copy.chainsExactOnly, ["Target", "Casey's", "Speedway", "Costco", "CVS", "Roti", "Dig", "Lemonade"], "v3, v5");
  for (const chain of ["Roti", "Roti Modern Mediterranean", "American Deli"]) assert.ok(copy.chains.includes(chain), `v5: ${chain}`);
  assert.ok(copy.foursquareCategories.adult.includes("Strip Club"), "v5: adult");
  assert.ok(copy.foursquareCategories.notAVenue.includes("Structure"), "v5: not a venue");
  assert.ok(copy.foursquareCategories.unsureNotLead.includes("BBQ Joint"), "v6: counter joints");
  assert.ok(copy.foursquareCategories.event.includes("Music Festival"), "v6: events");
  for (const p of [...copy.adultNamePatterns, ...copy.eventNamePatterns, ...copy.broadSitDown.counterNamePatterns, ...copy.daytimeNamePatterns]) assert.ok(!p.includes(""), "v5: real \b escapes");
  assert.ok(copy.namePatterns.every((p: string) => !p.includes("")), "v3: real \b escapes");
  if (!fs.existsSync(SHARED)) {
    t.skip("shared date-planner folder not on this machine");
    return;
  }
  // v9: the shared file is now saved with CRLF and 4-space indents; the copy keeps the repo's layout, so compare the JSON.
  assert.deepEqual(JSON.parse(fs.readFileSync(COPY, "utf8")), JSON.parse(fs.readFileSync(SHARED, "utf8")), "re-copy not-date-worthy.json from the date-planner project");
});

test("every shared Foursquare category resolves to an official id", () => {
  const copy = JSON.parse(fs.readFileSync(COPY, "utf8"));
  const fc = copy.foursquareCategories;
  for (const name of [...fc.drop, ...fc.unsureNotLead, ...fc.adult, ...fc.adultUnlessDining, ...fc.notAVenue, ...fc.event]) {
    const bare = name.replace(/\s*\(chain only\)\s*$/i, "");
    const ids = CATEGORY_IDS[bare] ?? FSQ_V5_CATEGORY_IDS[bare];
    assert.ok(ids?.length && ids.every((id) => /^[0-9a-f]{24}$/.test(id)), name);
  }
  assert.ok(DROP_CATEGORY_IDS.has(FSQ.fastFood));
  assert.ok(DROP_CATEGORY_IDS.has(FSQ.organicGrocery), "children of Grocery Store are dropped too");
  assert.ok(DROP_CATEGORY_IDS.has(FSQ.fuelStation), "Gas Station is Fuel Station in the current taxonomy");
  assert.deepEqual([...CHAIN_DROP_CATEGORY_IDS].sort(), [FSQ.burgerJoint, FSQ.pizzeria, FSQ.saladRestaurant].sort());
  assert.ok(UNSURE_CATEGORY_IDS.has(FSQ.taco) && UNSURE_CATEGORY_IDS.has(FSQ.pizzeria));
  assert.ok(!UNSURE_CATEGORY_IDS.has(FSQ.coffeeShop) && !DROP_CATEGORY_IDS.has(FSQ.coffeeShop));
});

test("names: punctuation-insensitive chain matching, and the name patterns really match", () => {
  assert.equal(normalizeName("P.F. Chang's"), "pf changs");
  assert.equal(normalizeName("Chick-fil-A"), "chick fil a");
  assert.equal(normalizeName("&pizza"), "and pizza");
  assert.ok(isBlockedChain("McDonald's"));
  assert.ok(isBlockedChain("MCDONALDS"));
  assert.ok(isBlockedChain("Chipotle Mexican Grill"), "a location or brand suffix");
  assert.ok(isSecondTierChain("Dunkin' Donuts") && !isBlockedChain("Dunkin' Donuts"), "v2: coffee chains are second tier");
  assert.ok(isBlockedChain("&pizza Wicker Park"));
  assert.ok(!isBlockedChain("Pizza Friendly Pizza"), "&pizza is not every pizza place");
  assert.ok(!isBlockedChain("Au Cheval"), "Small Cheval is listed, Au Cheval is not");
  assert.ok(!isBlockedChain("Subwaystation Bar"), "a prefix must end at a word");
  // chainsExactOnly: only the whole name.
  assert.ok(isBlockedChain("Target") && isBlockedChain("CVS") && isBlockedChain("Caseys"));
  for (const name of ["Target Field", "Speedway Lanes", "Costco Theater", "CVS Theater"]) assert.ok(!isBlockedChain(name), name);
  assert.ok(isBlockedChain("Walgreens Michigan Ave"), "other chains still match with a suffix");
  assert.ok(isBlockedChain("CVS Pharmacy") && isBlockedChain("Target Store"), "v4");
  assert.ok(isSecondTierChain("Starbucks Reserve Roastery"));
  assert.ok(isSecondTierChain("PF Chang's"));
  // The shared JSON spells \b with one backslash (a backspace in JSON); it must still mean a word boundary.
  assert.ok(matchesNamePattern("Taco Drive-Thru"));
  assert.ok(matchesNamePattern("Wok To Go"));
  assert.ok(matchesNamePattern("Shell Gas Station"), "v3 adds gas station");
  for (const name of ["Merchandise Mart", "Wok Express", "Gaslight Bar", "Gas Light Lounge"]) assert.ok(!matchesNamePattern(name), `v3 drops express/gas/mart: ${name}`);
  assert.ok(matchesNamePattern("Pizza By The Slice"));
  assert.ok(!matchesNamePattern("Expressway Diner"));
  assert.ok(!matchesNamePattern("Kumiko"));
});

test("DATE-WORTHY.md cases: drop Garrett Popcorn, Sweetgreen, Small Cheval; keep Kumiko, The Gage, Merchandise Mart and Target Field; Starbucks is second tier", () => {
  const expected: Record<string, ReturnType<typeof judgeFoursquarePlace>> = {
    "Garrett Popcorn Shops": { keep: false, reason: "chain_counter" },
    "sweetgreen West Loop": { keep: false, reason: "chain_counter" },
    "Small Cheval": { keep: false, reason: "chain_counter" },
    "Chipotle Mexican Grill": { keep: false, reason: "chain_counter" },
    "McDonald's": { keep: false, reason: "chain_counter" },
    "Domino's": { keep: false, reason: "chain_counter" },
    "Lou's Burgers": { keep: false, reason: "chain_counter" },
    "Shell": { keep: false, reason: "not_a_venue" },
    "Wok To Go": { keep: false, reason: "takeout_only" },
    "Target": { keep: false, reason: "chain_counter" },
    "Merchandise Mart": { keep: true, tier: 0 },
    "Target Field": { keep: true, tier: 0 },
    "Taqueria El Gran": { keep: false, reason: "unsure_not_lead" },
    "Pequod's Pizza": { keep: false, reason: "unsure_not_lead" },
    "Mystery Spot": { keep: false, reason: "unsure_not_lead" },
    "Kumiko": { keep: true, tier: 0 },
    "The Gage": { keep: true, tier: 0 },
    "Lazy Bird": { keep: true, tier: 0 },
    "La Casa de Samuel": { keep: true, tier: 0 },
    "Piece Brewery and Pizzeria": { keep: true, tier: 0 },
    "Gibsons Bar & Steakhouse": { keep: true, tier: 1 },
    "Starbucks Reserve": { keep: true, tier: 2 },
    "Olive Garden Italian Kitchen": { keep: true, tier: 2 },
  };
  assert.equal(Object.keys(expected).length, places.length);
  for (const [name, verdict] of Object.entries(expected)) assert.deepEqual(judgeFoursquarePlace(byName(name)), verdict, name);
  // A fast-food category drops a place even with no chain entry and an unknown name.
  assert.deepEqual(judgeFoursquarePlace({ name: "Jim's Original", categories: [{ fsq_category_id: FSQ.fastFood }] }), { keep: false, reason: "fast_food" });
});

test("supply: only date-ish categories and Pro fields are requested; the shelf ranks independents first", async () => {
  const calls: URL[] = [];
  const fetch: FetchLike = async (input) => {
    calls.push(new URL(input));
    return new Response(PLACES, { status: 200 });
  };
  const response = await handleSupplyRequest(
    new Request("https://koinophobialabs.com/api/its-a-date/supply?lat=41.88&lng=-87.63&from=2026-12-04&to=2026-12-06&kinds=food,drinks", { headers: { "x-real-ip": "203.0.113.9" } }),
    { fetch, env: { FOURSQUARE_API_KEY: "fsq-test-key" }, now: () => 0, cache: new SupplyCache<SupplyResponse>(), limiter: new RateLimiter(), log: () => {} },
  );
  const data = (await response.json()) as SupplyResponse;
  assert.deepEqual(data.items.map((i) => i.name), [
    "Kumiko", "The Gage", "Lazy Bird", "La Casa de Samuel", "Piece Brewery and Pizzeria", "Merchandise Mart", "Target Field",
    "Gibsons Bar & Steakhouse",
    "Starbucks Reserve", "Olive Garden Italian Kitchen",
  ]);

  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.searchParams.get("fields"), FOURSQUARE_FIELDS);
    for (const premium of ["rating", "price", "photos", "hours", "tips", "popularity", "tel", "website"]) {
      assert.ok(!FOURSQUARE_FIELDS.split(",").includes(premium), premium);
    }
    assert.ok(FOURSQUARE_FIELDS.split(",").includes("chains"), "chains is a Pro field");
  }
  const food = calls.find((c) => c.searchParams.get("query") === "restaurant") as URL;
  const drinks = calls.find((c) => c.searchParams.get("query") === "cocktail bar") as URL;
  assert.equal(food.searchParams.get("fsq_category_ids"), (KIND_CATEGORY_IDS.food as string[]).join(","));
  // WO-0360: food asks for sit-down dining only, not the whole Restaurant tree or cafés.
  for (const id of [FSQ.gastropub, FSQ.newAmerican, FSQ.steakhouse, FSQ.seafood, FSQ.italian]) assert.ok((food.searchParams.get("fsq_category_ids") as string).includes(id), id);
  for (const id of [FSQ.restaurant, FSQ.cafeCoffeeTea, FSQ.dessertShop]) assert.ok(!(food.searchParams.get("fsq_category_ids") as string).split(",").includes(id), id);
  assert.equal(food.searchParams.get("limit"), "20");
  for (const id of [FSQ.bar, FSQ.lounge, FSQ.wineBar]) assert.ok((drinks.searchParams.get("fsq_category_ids") as string).includes(id));
  for (const call of calls) {
    for (const id of DROP_CATEGORY_IDS) assert.ok(!(call.searchParams.get("fsq_category_ids") ?? "").includes(id), "never asks for a dropped category");
  }
});

// WO-0360 regression: the live Chicago shelf after #99 led food with counter spots (Native Foods,
// BenjYehuda, Bien MeSabe, Goddess and the Baker twice, Roti) and lost the sit-down places.
const CHICAGO_FOOD = fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-supply", "foursquare-chicago-food-2026-11-29.json"), "utf8");

async function shelf(kinds: string, body: string) {
  const fetch: FetchLike = async () => new Response(body, { status: 200 });
  const response = await handleSupplyRequest(
    new Request(`https://koinophobialabs.com/api/its-a-date/supply?lat=41.88&lng=-87.63&from=2026-12-04&to=2026-12-06&kinds=${kinds}`, { headers: { "x-real-ip": "203.0.113.9" } }),
    { fetch, env: { FOURSQUARE_API_KEY: "fsq-test-key" }, now: () => 0, cache: new SupplyCache<SupplyResponse>(), limiter: new RateLimiter(), log: () => {} },
  );
  return (await response.json()) as SupplyResponse;
}

test("Chicago food shelf: sit-down places only, independents first, sit-down chains after", async () => {
  const data = await shelf("food", CHICAGO_FOOD);
  assert.deepEqual(data.items.map((i) => i.name), [
    "The Gage", "Cindy's", "Siena Tavern",
    "RPM Seafood", "The Smith", "Gibsons Italia",
  ]);
  for (const counter of ["Native Foods", "BenjYehuda", "Bien MeSabe Arepa Bar", "Goddess and the Baker", "Roti Modern Mediterranean"]) {
    assert.ok(!data.items.some((i) => i.name.startsWith(counter)), counter);
  }
});

test("one tile per place: a name with a location suffix is the same place", async () => {
  assert.equal(placeNameKey("Goddess and the Baker, 181 W Madison"), placeNameKey("Goddess and the Baker"));
  assert.equal(placeNameKey("Siena Tavern - River North"), "siena tavern");
  assert.equal(placeNameKey("Gibsons Italia (Riverfront)"), "gibsons italia");
  assert.notEqual(placeNameKey("Gibsons Italia"), placeNameKey("Gibsons Bar & Steakhouse"));
  // Drinks keep the shelf filter (a bakery-café is fine), but the two Goddess entries are one tile.
  const goddess = JSON.parse(CHICAGO_FOOD).results.filter((p: { name: string }) => p.name.startsWith("Goddess"));
  assert.equal(goddess.length, 2);
  const data = await shelf("drinks", JSON.stringify({ results: goddess }));
  assert.deepEqual(data.items.map((i) => i.name), ["Goddess and the Baker"]);
});

test("food tiles use the /verify rules; drinks keep the shelf filter", () => {
  const place = (ids: string[], chains: string[] = []) => ({ name: "X", categories: ids.map((id) => ({ fsq_category_id: id })), chains: chains.map((name) => ({ name })) });
  assert.equal(shelfTier(place([FSQ.gastropub]), "food"), 0);
  assert.equal(shelfTier(place([FSQ.seafood], ["RPM Restaurants"]), "food"), 2, "sit-down chain: second, after independents");
  assert.equal(shelfTier(place([FSQ.taco]), "food"), null);
  assert.equal(shelfTier(place(["4bf58dd8d48988d1c0941735"]), "food"), null, "Mediterranean has no sit-down signal");
  assert.equal(shelfTier(place([FSQ.american, FSQ.burgerJoint]), "food"), null, "American plus a counter category is not sit-down");
  assert.equal(shelfTier(place([FSQ.american]), "food"), 0);
  assert.equal(shelfTier(place([FSQ.cocktailBar]), "drinks"), 0);
  assert.equal(shelfTier(place([FSQ.brewery], ["Goose Island"]), "drinks"), 1);
});
