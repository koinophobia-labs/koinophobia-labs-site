// It's a Date build 13, site section S (date-planner playtest/FIXES-BUILD-13.md, item 14): counter
// joints (BBQ, hot dog, fried chicken) are counter food unless a sit-down category is also listed,
// festivals and events are never bars, counter categories count by name, and joint, shack, stand
// and truck are counter name words (not-date-worthy.json v6). Fixtures are live-shaped (see each
// file's _about); the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import {
  DATE_WORTHY_VERSION, DROP_CATEGORY_IDS, EVENT_CATEGORY_IDS, FSQ, UNSURE_CATEGORY_IDS, hardDropReason, hasCounterName,
  judgeFoursquarePlace, matchesEventName,
} from "../lib/its-a-date-supply/date-worthy";
import { FSQ_V5_CATEGORY_IDS } from "../lib/its-a-date-supply/fsq-categories";
import { shelfTier } from "../lib/its-a-date-supply/foursquare";
import { handleLeadsRequest, type LeadsResponse } from "../lib/its-a-date-supply/leads";
import { handleSupplyRequest } from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyResponse } from "../lib/its-a-date-supply/types";
import { classifyPlace, handleVerifyRequest, type VerifyOutcome, type VerifyResult } from "../lib/its-a-date-supply/verify";

const FIXTURES = path.join(__dirname, "fixtures");
const read = (rel: string) => fs.readFileSync(path.join(FIXTURES, rel), "utf8");
const KEY = "fsq-test-key";
const ip = { "x-real-ip": "203.0.113.12" };

const cat = (id: string, name: string) => ({ fsq_category_id: id, name });
const BBQ = cat(FSQ.bbqJoint, "BBQ Joint");
const AMERICAN = cat(FSQ.american, "American Restaurant");
const NEW_AMERICAN = cat(FSQ.newAmerican, "New American Restaurant");
const STEAKHOUSE = cat(FSQ.steakhouse, "Steakhouse");
const COCKTAIL = cat(FSQ.cocktailBar, "Cocktail Bar");
const BAR = cat(FSQ.bar, "Bar");
const FRIED_CHICKEN = cat(FSQ.friedChicken, "Fried Chicken Joint");
const HOT_DOG = cat(FSQ.hotDog, "Hot Dog Joint");
const MUSIC_FESTIVAL = cat(FSQ_V5_CATEGORY_IDS["Music Festival"][0], "Music Festival");
const place = (name: string, categories: object[], chains: string[] = []) => ({ name, categories, chains: chains.map((n) => ({ name: n })) });

async function leads(file: string, qs: string): Promise<LeadsResponse> {
  const fetch: FetchLike = async () => new Response(read(`its-a-date-leads/${file}`), { status: 200 });
  const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${qs}`, { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => 0, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: () => {} });
  assert.equal(response.status, 200);
  return (await response.json()) as LeadsResponse;
}

async function shelf(file: string, kind: "food" | "drinks", lat: string, lng: string): Promise<SupplyResponse> {
  const fetch: FetchLike = async () => new Response(read(`its-a-date-supply/${file}`), { status: 200 });
  const response = await handleSupplyRequest(
    new Request(`https://koinophobialabs.com/api/its-a-date/supply?lat=${lat}&lng=${lng}&from=2026-12-04&to=2026-12-06&kinds=${kind}`, { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => 0, cache: new SupplyCache<SupplyResponse>(), limiter: new RateLimiter(), log: () => {} },
  );
  return (await response.json()) as SupplyResponse;
}

async function verifyWith(name: string, results: object[]): Promise<VerifyResult> {
  const fetch: FetchLike = async () => new Response(JSON.stringify({ results }), { status: 200 });
  const response = await handleVerifyRequest(
    new Request(`https://koinophobialabs.com/api/its-a-date/verify?${new URLSearchParams({ name, lat: "41.8885", lng: "-87.6270" })}`, { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, cache: new SupplyCache<VerifyOutcome>(), limiter: new RateLimiter(), log: () => {} },
  );
  return (await response.json()) as VerifyResult;
}

// ---------------------------------------------------------------------------------------------
// The rules file

test("v6: counter joints are unsure, Food Truck stays a drop, and the Event tree is listed", () => {
  assert.equal(DATE_WORTHY_VERSION, 6);
  for (const id of [FSQ.bbqJoint, FSQ.hotDog, FSQ.friedChicken]) {
    assert.ok(UNSURE_CATEGORY_IDS.has(id), id);
    assert.ok(!DROP_CATEGORY_IDS.has(id), id);
  }
  assert.ok(DROP_CATEGORY_IDS.has(FSQ.foodTruck) && DROP_CATEGORY_IDS.has(FSQ.foodStand), "a truck or stand is never sit-down");
  for (const name of ["Event", "Festival", "Music Festival", "Beer Festival", "Street Fair", "Street Food Gathering"]) {
    assert.ok(FSQ_V5_CATEGORY_IDS[name].every((id) => EVENT_CATEGORY_IDS.has(id)), name);
  }
  for (const name of ["Martin's Bar-B-Que Joint", "Prince's Hot Chicken Shack", "Lemonade Stand", "Taco Truck", "The Hot Dog Stands"]) {
    assert.ok(hasCounterName(name), name);
  }
  for (const name of ["Jointly Bistro", "Shackleton's", "Standard Tavern", "Trucker's Lounge"]) assert.ok(!hasCounterName(name), name);
});

// ---------------------------------------------------------------------------------------------
// Counter joints

test("S14: Martin's Bar-B-Que Joint (BBQ Joint, American Restaurant) is counter, so it drops from /leads", async () => {
  const martins = classifyPlace(place("Martin's Bar-B-Que Joint", [BBQ, AMERICAN]));
  assert.equal(martins.tableService, "no");
  assert.equal(martins.dateWorthy, "unsure");
  assert.equal(martins.reason, "unsure_not_lead");
  // The category alone is enough, and so is the name alone.
  assert.equal(classifyPlace(place("Smoke Pit", [BBQ])).dateWorthy, "unsure");
  assert.equal(classifyPlace(place("Smoky's BBQ Joint", [AMERICAN])).dateWorthy, "unsure");

  const body = await leads("nashville-dinner.json", "lat=36.16&lng=-86.78&kind=dinner&daypart=evening");
  assert.equal(body.source, "ok");
  assert.deepEqual(body.items.map((i) => i.name), ["Jeff Ruby's Steakhouse", "Oak & Ember Smokehouse"]);
  for (const gone of ["Martin's Bar-B-Que Joint", "Prince's Hot Chicken Shack", "I Dream of Weenie"]) {
    assert.ok(!body.items.some((i) => i.name === gone), gone);
  }
});

test("S14: a sit-down BBQ restaurant with table service is kept", async () => {
  const room = classifyPlace(place("Oak & Ember Smokehouse", [BBQ, NEW_AMERICAN]));
  assert.equal(room.tableService, "yes");
  assert.equal(room.dateWorthy, "keep");
  assert.equal(shelfTier(place("Oak & Ember Smokehouse", [BBQ, NEW_AMERICAN]), "food"), 0);
  assert.equal(classifyPlace(place("The Smoke Joint", [BBQ, STEAKHOUSE])).tableService, "yes", "a counter word doesn't beat a real sit-down category");
  const body = await leads("nashville-dinner.json", "lat=36.16&lng=-86.78&kind=dinner&daypart=evening");
  const lead = body.items.find((i) => i.name === "Oak & Ember Smokehouse");
  assert.equal(lead?.tableService, "yes");
  assert.deepEqual(lead?.categories, ["BBQ Joint", "New American Restaurant"]);
});

test("S14: hot dog and fried chicken joints are counter unless a sit-down category is listed", () => {
  for (const c of [HOT_DOG, FRIED_CHICKEN]) {
    const counter = classifyPlace(place("Corner Spot", [c, AMERICAN]));
    assert.equal(counter.dateWorthy, "unsure", c.name);
    assert.equal(counter.tableService, "no", c.name);
    assert.equal(classifyPlace(place("Corner Spot", [c, NEW_AMERICAN])).tableService, "yes", c.name);
  }
  // Wanderlust Wine Co Barton Springs (build 12 "dropped, correctly"): a truck stays a drop even with a wine bar.
  const truck = classifyPlace(place("Wanderlust Wine Co Barton Springs", [cat(FSQ.foodTruck, "Food Truck"), cat(FSQ.wineBar, "Wine Bar")]));
  assert.equal(truck.dateWorthy, "drop");
});

test("S14: Happy Chicks drops, even when Foursquare names the chicken category with an id we don't know", async () => {
  const body = await leads("austin-dinner.json", "lat=30.27&lng=-97.74&kind=dinner&daypart=evening");
  assert.deepEqual(body.items.map((i) => i.name), ["Taverna"]);
  const byName = classifyPlace(place("Happy Chicks", [AMERICAN, { name: "Fried Chicken Joint" }]));
  assert.equal(byName.dateWorthy, "unsure");
  assert.equal(byName.tableService, "no");
  assert.equal(classifyPlace(place("Happy Chicks", [AMERICAN, FRIED_CHICKEN])).dateWorthy, "unsure");
  assert.equal(shelfTier(place("Happy Chicks", [AMERICAN, { name: "Fried Chicken Joint" }]), "food"), null);
});

// ---------------------------------------------------------------------------------------------
// Festivals and events

test("S14: Live On The Green Music Festival is never a bar; Alley Taps stays", async () => {
  const body = await leads("nashville-drinks.json", "lat=36.16&lng=-86.78&kind=drinks&daypart=late");
  assert.deepEqual(body.items.map((i) => i.name), ["Alley Taps"]);
  const festival = place("Live On The Green Music Festival", [MUSIC_FESTIVAL, BAR]);
  assert.equal(classifyPlace(festival).dateWorthy, "drop");
  assert.equal(classifyPlace(festival).reason, "not_a_venue");
  assert.equal(classifyPlace(festival).tableService, "unknown");
  assert.deepEqual(judgeFoursquarePlace(festival), { keep: false, reason: "not_a_venue" });
  assert.equal(shelfTier(festival, "drinks"), null);
  // A festival name on a bar listing drops too; a park or plaza with a festival name is still a place.
  assert.equal(hardDropReason("Live On The Green Music Festival", [{ id: FSQ.bar, name: "Bar" }]), "not_a_venue");
  assert.equal(hardDropReason("Nashville Beer Fest", [{ id: FSQ.brewery, name: "Brewery" }]), "not_a_venue");
  assert.equal(hardDropReason("Festival Park", [{ id: FSQ.landmarksAndOutdoors, name: "Landmarks and Outdoors" }]), null);
  assert.ok(matchesEventName("Zilker Holiday Street Fair") && !matchesEventName("Festivalbar Lounge"));
  // The category alone, by id or by name.
  assert.equal(hardDropReason("On The Green", [{ id: null, name: "Music Festival" }, { id: FSQ.bar, name: "Bar" }]), "not_a_venue");
});

test("S14: Atlanta Underground Market (a street food gathering listed as a beer garden) is off the drinks shelf", async () => {
  const data = await shelf("foursquare-atlanta-drinks-2026-11-29.json", "drinks", "33.75", "-84.39");
  const names = data.items.map((i) => i.name);
  assert.ok(!names.includes("Atlanta Underground Market"), names.join(", "));
  assert.ok(names.includes("Sister Louisa's Church of the Living Room & Ping Pong Emporium"));
  // And as food: the broad American Restaurant with a market name is counter (v5), and an event category drops.
  assert.equal(shelfTier(place("Atlanta Underground Market", [AMERICAN]), "food"), null);
  assert.equal(classifyPlace(place("Atlanta Underground Market", [cat(FSQ_V5_CATEGORY_IDS["Street Food Gathering"][0], "Street Food Gathering"), NEW_AMERICAN])).dateWorthy, "drop");
});

// ---------------------------------------------------------------------------------------------
// Deli and market counters

test("S14: Casa Razdora (a deli counter) is off the Boston food shelf; Union Oyster House stays", async () => {
  const data = await shelf("foursquare-boston-food-2026-11-29.json", "food", "42.36", "-71.06");
  assert.deepEqual(data.items.map((i) => i.name), ["Union Oyster House"]);
  assert.equal(classifyPlace(place("Casa Razdora", [AMERICAN, { name: "Deli" }])).dateWorthy, "drop", "Deli is a drop category, by name too");
  assert.equal(classifyPlace(place("Casa Razdora", [cat(FSQ.deli, "Deli"), cat(FSQ.italian, "Italian Restaurant")])).dateWorthy, "drop");
  assert.equal(classifyPlace(place("Casa Razdora", [AMERICAN, { name: "Market" }])).dateWorthy, "unsure", "a market counter");
});

// ---------------------------------------------------------------------------------------------
// Still kept

test("S14: Kumiko is still kept, by /verify and by /leads", async () => {
  const kumiko = { name: "Kumiko", distance: 12, categories: [COCKTAIL, cat("4bf58dd8d48988d111941735", "Japanese Restaurant")], chains: [] };
  const body = await verifyWith("Kumiko", [kumiko]);
  assert.equal(body.match, true);
  assert.equal(body.dateWorthy, "keep");
  assert.equal(body.tableService, "yes");
  assert.deepEqual(judgeFoursquarePlace(kumiko), { keep: true, tier: 0 });
  assert.equal(shelfTier(kumiko, "drinks"), 0);
});
