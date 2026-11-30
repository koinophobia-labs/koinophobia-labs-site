// It's a Date build 15, site part of items 2 and 3 (date-planner playtest/FIXES-BUILD-15.md):
// /leads?daypart=evening|late drops breakfast and lunch-only places, and daypart=late ranks
// late-friendly places first (not-date-worthy.json v7). Fixtures are live-shaped (see each
// file's _about); the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import { FSQ, DATE_WORTHY_VERSION } from "../lib/its-a-date-supply/date-worthy";
import { FSQ_V7, isDaytimeOnly, isLateFriendly, matchesLateName } from "../lib/its-a-date-supply/daypart";
import { handleLeadsRequest, leadsUrl, parseLeadsQuery, type LeadsResponse } from "../lib/its-a-date-supply/leads";
import type { FetchLike } from "../lib/its-a-date-supply/types";

const FIXTURES = path.join(__dirname, "fixtures");
const read = (rel: string) => fs.readFileSync(path.join(FIXTURES, rel), "utf8");
const KEY = "fsq-test-key";
const ip = { "x-real-ip": "203.0.113.15" };
const CHICAGO = "lat=41.88&lng=-87.63&kind=dinner";

const cat = (id: string | null, name: string) => ({ id, name });
const BREAKFAST = cat(FSQ_V7.breakfastSpot, "Breakfast Spot");
const DINER = cat(FSQ_V7.diner, "Diner");
const CAFE = cat(FSQ_V7.cafe, "Café");
const AMERICAN = cat(FSQ.american, "American Restaurant");
const BAR = cat(FSQ.bar, "Bar");
const STEAKHOUSE = cat(FSQ.steakhouse, "Steakhouse");

async function leads(file: string, qs: string): Promise<{ body: LeadsResponse; urls: string[] }> {
  const urls: string[] = [];
  const fetch: FetchLike = async (input) => {
    urls.push(String(input));
    return new Response(read(`its-a-date-leads/${file}`), { status: 200 });
  };
  const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${qs}`, { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => 0, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: () => {} });
  assert.equal(response.status, 200);
  return { body: (await response.json()) as LeadsResponse, urls };
}
const names = (body: LeadsResponse) => body.items.map((item) => item.name);

// ---------------------------------------------------------------------------------------------
// The rules

test("v7: daytime-only categories, café only when alone, diner unless it says late", () => {
  assert.equal(DATE_WORTHY_VERSION, 7);
  assert.ok(isDaytimeOnly("Lou Mitchell's", [BREAKFAST, DINER, AMERICAN]));
  assert.ok(isDaytimeOnly("Milk & Honey", [CAFE, BREAKFAST, AMERICAN]));
  assert.ok(isDaytimeOnly("Kasey's Diner", [DINER, AMERICAN]), "a plain diner is a daytime place");
  assert.ok(isDaytimeOnly("Sunday Kitchen", [cat(null, "Brunch Restaurant")]), "brunch counts by name");
  for (const name of ["Bagel Shop", "Bakery", "Juice Bar"]) assert.ok(isDaytimeOnly("Somewhere", [cat(null, name)]), name);
  assert.ok(isDaytimeOnly("Little Cafe", [CAFE]), "café-only");
  assert.ok(!isDaytimeOnly("Café Spiaggia", [CAFE, cat(FSQ.italian, "Italian Restaurant")]), "a café that is also a restaurant");
  assert.ok(!isDaytimeOnly("Sunrise 24 Hour Diner", [DINER, AMERICAN]), "24-hour by name");
  assert.ok(!isDaytimeOnly("Golden Spoon", [DINER, cat(null, "Late Night Diner")]), "late-night by category");
  assert.ok(!isDaytimeOnly("Gibsons Bar & Steakhouse", [STEAKHOUSE]));
  assert.ok(!isDaytimeOnly("Bakery Bar", [cat(FSQ.bakery, "Bakery"), BAR]), "a bar keeps a daytime place");
  for (const name of ["24 Hour Diner", "Open 24/7 Grill", "Late-Night Eats", "All Night Diner", "Midnight Diner"]) assert.ok(matchesLateName(name), name);
  assert.ok(!matchesLateName("The 24th Street Diner"));
});

test("v7: late-friendly is restaurant plus bar, gastropub, pizza, izakaya, late diner, cocktail bar with food", () => {
  assert.ok(isLateFriendly("Taverna", [cat(FSQ.italian, "Italian Restaurant"), cat(FSQ.lounge, "Lounge")]));
  assert.ok(isLateFriendly("The Gage", [cat(FSQ.gastropub, "Gastropub")]));
  assert.ok(isLateFriendly("Piece", [cat(FSQ.pizzeria, "Pizzeria"), BAR]));
  assert.ok(isLateFriendly("Izakaya Mita", [cat(null, "Izakaya")]));
  assert.ok(isLateFriendly("Sunrise 24 Hour Diner", [DINER, AMERICAN]));
  assert.ok(isLateFriendly("Kumiko", [cat(FSQ.cocktailBar, "Cocktail Bar"), cat(null, "Japanese Restaurant")]));
  assert.ok(!isLateFriendly("The Violet Hour", [cat(FSQ.cocktailBar, "Cocktail Bar")]), "no food");
  assert.ok(!isLateFriendly("Kasey's Diner", [DINER, AMERICAN]));
  assert.ok(!isLateFriendly("Gibsons Bar & Steakhouse", [STEAKHOUSE]));
});

// ---------------------------------------------------------------------------------------------
// /leads

test("evening: Lou Mitchell's and Milk & Honey drop, Gibsons stays", async () => {
  const { body } = await leads("chicago-loop-dinner.json", `${CHICAGO}&daypart=evening`);
  const got = names(body);
  assert.ok(!got.includes("Lou Mitchell's"), got.join(", "));
  assert.ok(!got.includes("Milk & Honey"), got.join(", "));
  assert.ok(got.includes("Gibsons Bar & Steakhouse"), got.join(", "));
  assert.ok(got.includes("Sunrise 24 Hour Diner"), "a 24-hour diner isn't a daytime place");
  assert.ok(!got.includes("The Violet Hour"), "a cocktail bar with no food isn't dinner");
  assert.ok(!got.includes("Pequod's Pizza"), "a pizza counter isn't sit-down");
  assert.ok(!got.includes("Izakaya Mita"), "unknown table service only counts for late");
});

test("no daypart and morning keep the daytime places (they're only out after 4 pm)", async () => {
  for (const qs of [CHICAGO, `${CHICAGO}&daypart=morning`, `${CHICAGO}&daypart=afternoon`]) {
    const got = names((await leads("chicago-loop-dinner.json", qs)).body);
    assert.ok(got.includes("Lou Mitchell's") && got.includes("Milk & Honey"), `${qs}: ${got.join(", ")}`);
  }
});

test("late: daytime places drop, the 24-hour diner and Gibsons stay, late-friendly places lead", async () => {
  const { body } = await leads("chicago-loop-dinner.json", `${CHICAGO}&daypart=late`);
  const got = names(body);
  assert.ok(!got.includes("Lou Mitchell's") && !got.includes("Milk & Honey"), got.join(", "));
  assert.ok(got.includes("Sunrise 24 Hour Diner"), got.join(", "));
  assert.ok(got.includes("Gibsons Bar & Steakhouse"), got.join(", "));
  assert.ok(got.includes("Izakaya Mita"), "an izakaya runs late even when Foursquare can't tell table service");
  assert.ok(!got.includes("Pequod's Pizza") && !got.includes("The Violet Hour"), got.join(", "));
  // Late-friendly first (The Gage, the diner, Izakaya Mita), then the rest (Monteverde, then the Gibsons chain).
  const firstOther = body.items.findIndex((item) => !item.lateFriendly);
  assert.ok(firstOther > 0 && body.items.slice(firstOther).every((item) => !item.lateFriendly), got.join(", "));
  assert.deepEqual(got.slice(firstOther), ["Monteverde", "Gibsons Bar & Steakhouse"]);
  assert.equal(body.items.find((item) => item.name === "Izakaya Mita")?.tableService, "unknown");
  assert.equal(body.items.find((item) => item.name === "The Gage")?.tableService, "yes");
});

test("late dinner also asks Foursquare for diners, pizza and cocktail bars; evening doesn't", async () => {
  const late = new URL(leadsUrl((parseLeadsQuery(new URLSearchParams(`${CHICAGO}&daypart=late`)) as { ok: true; query: never }).query));
  const evening = new URL(leadsUrl((parseLeadsQuery(new URLSearchParams(`${CHICAGO}&daypart=evening`)) as { ok: true; query: never }).query));
  const lateIds = late.searchParams.get("fsq_category_ids")!.split(",");
  const eveningIds = evening.searchParams.get("fsq_category_ids")!.split(",");
  for (const id of [FSQ_V7.diner, FSQ.pizzeria, FSQ.cocktailBar]) {
    assert.ok(lateIds.includes(id), id);
    assert.ok(!eveningIds.includes(id), id);
  }
  assert.equal(late.searchParams.get("query"), null, "no search text after 4 pm");
});

test("evening drinks: a bar stays, a juice bar never leads", async () => {
  const fetch: FetchLike = async () => new Response(JSON.stringify({ results: [
    { fsq_place_id: "d1", name: "Press Juicery", latitude: 41.88, longitude: -87.63, categories: [{ fsq_category_id: FSQ.juiceBar, name: "Juice Bar" }], chains: [], location: {} },
    { fsq_place_id: "d2", name: "The Berkshire Room", latitude: 41.89, longitude: -87.62, categories: [{ fsq_category_id: FSQ.cocktailBar, name: "Cocktail Bar" }], chains: [], location: {} },
  ] }), { status: 200 });
  const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?lat=41.88&lng=-87.63&kind=drinks&daypart=evening`, { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => 0, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: () => {} });
  assert.deepEqual(names((await response.json()) as LeadsResponse), ["The Berkshire Room"]);
});
