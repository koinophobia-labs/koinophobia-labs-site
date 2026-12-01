// Build 17 (date-planner playtest/FIXES-BUILD-17.md items 1, 2, 5, 6 and 7; PLAYTEST-BUILD16-SIM.md H1–H10
// and new issues #1–#3): distrust bad hours, researched hours overrides, the adult filter and the junk filter
// on /leads, /supply and /verify. Fixtures are live-shaped Foursquare results for the playtest's places.
// Build 21 (WO-0370): from a 22:30 start only verified (override) hours stay, so the Foursquare-hours
// rules here are checked at 10:15 pm; tests/its-a-date-build21.test.ts covers the late rules.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import {
  FSQ, PIN_RADIUS_METERS, hardDropReason, matchesAdultAddress, matchesJunkName, pinDropReasons, type CategoryRef,
} from "../lib/its-a-date-supply/date-worthy";
import { fetchFoursquare } from "../lib/its-a-date-supply/foursquare";
import { parseFoursquareHours, type HoursInterval } from "../lib/its-a-date-supply/hours";
import { HoursOverrides, loadOverrides, parseOverrideHours, sharedHoursOverrides } from "../lib/its-a-date-supply/hours-overrides";
import {
  LAST_CALL_DEFAULT, capHours, isAllWeek, lastCallFor, minStayFor, saneHours, stateCode, stateFor, trustsLateHours,
} from "../lib/its-a-date-supply/last-call";
import {
  LEADS_HOURS_FIELDS, MIN_LATE_POPULARITY, handleLeadsRequest, judgeLead, looksLikeVenueName, type Lead, type LeadsResponse,
} from "../lib/its-a-date-supply/leads";
import type { FetchLike } from "../lib/its-a-date-supply/types";
import { lookupPlace } from "../lib/its-a-date-supply/verify";

const SHARED = "C:\\Users\\koino\\OneDrive\\Home Base\\projects\\date-planner\\shared";
const LIB = path.join(__dirname, "..", "lib", "its-a-date-supply");
const KEY = "fsq-test-key";

// ---------------------------------------------------------------------------------------------
// Fixtures

const cat = (id: string | null, name: string) => ({ fsq_category_id: id, name });
const MEXICAN = cat("4bf58dd8d48988d1c1941735", "Mexican Restaurant");
const COCKTAIL = cat(FSQ.cocktailBar, "Cocktail Bar");
const BAR = cat(FSQ.bar, "Bar");
const LOUNGE = cat(FSQ.lounge, "Lounge");
const STEAK = cat(FSQ.steakhouse, "Steakhouse");
const NEW_AMERICAN = cat(FSQ.newAmerican, "New American Restaurant");
const AMERICAN = cat(FSQ.american, "American Restaurant");
const SEAFOOD = cat(FSQ.seafood, "Seafood Restaurant");
const SOUTHERN = cat("4bf58dd8d48988d14f941735", "Southern Food Restaurant");
const ROOFTOP = cat(FSQ.rooftopBar, "Rooftop Bar");
const DESSERT = cat(FSQ.dessertShop, "Dessert Shop");
const STRIP_CLUB = cat("4bf58dd8d48988d1d6941735", "Strip Club");
const CAPITOL = cat("4bf58dd8d48988d12a941735", "Capitol Building");
const DINER = cat("4bf58dd8d48988d147941735", "Diner");

const every = (open: string, close: string) => ({ regular: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open, close })) });

type Place = Record<string, unknown>;
let n = 0;
function place(name: string, categories: unknown[], extra: Partial<{ lat: number; lng: number; hours: unknown; region: string; address: string; popularity: number }> = {}): Place {
  n += 1;
  return {
    fsq_place_id: `5f0000000000000000000${String(n).padStart(3, "0")}`,
    name,
    latitude: extra.lat ?? 42.35,
    longitude: extra.lng ?? -71.06,
    categories,
    chains: [],
    location: {
      ...(extra.address ? { address: extra.address.split(",")[0], formatted_address: extra.address } : {}),
      ...(extra.region ? { region: extra.region } : {}),
      locality: "City",
    },
    distance: 40,
    ...(extra.hours !== undefined ? { hours: extra.hours } : {}),
    ...(extra.popularity !== undefined ? { popularity: extra.popularity } : {}),
  };
}

/** Boston, Monday 11:47 pm ET (PLAYTEST-BUILD16-SIM H1, H3). */
const BOS_MON_2347 = Date.parse("2026-12-01T04:47:00Z");
/** Chicago, Monday 11:05 pm CT (H2). */
const CHI_MON_2305 = Date.parse("2026-12-01T05:05:00Z");
/** Denver, Monday 10:40 pm MT (H8). */
const DEN_MON_2240 = Date.parse("2026-12-01T05:40:00Z");
/** Atlanta, Tuesday 12:15 am ET (H6, H7, Magic City). */
const ATL_TUE_0015 = Date.parse("2026-12-01T05:15:00Z");

function leadsHarness(results: Place[], now: number, overrides = new HoursOverrides([])) {
  const calls: URL[] = [];
  const logs: string[] = [];
  const fetch: FetchLike = async (input) => {
    calls.push(new URL(input));
    return new Response(JSON.stringify({ results }), { status: 200 });
  };
  const deps = {
    fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => now, cache: new SupplyCache<LeadsResponse>(() => now), limiter: new RateLimiter(),
    log: (line: string) => logs.push(line), overrides,
  };
  const ask = async (qs: string) => {
    const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${qs}`, { headers: { "x-real-ip": "203.0.113.17" } }), deps);
    assert.equal(response.status, 200);
    return (await response.json()) as LeadsResponse;
  };
  const dropped = () => JSON.parse(logs.filter((l) => l.includes('"served"')).at(-1) ?? "{}").dropped;
  return { ask, calls, logs, dropped };
}
const byName = (body: LeadsResponse, name: string): Lead | undefined => body.items.find((i) => i.name === name);
const refs = (cats: { fsq_category_id: string | null; name: string }[]): CategoryRef[] => cats.map((c) => ({ id: c.fsq_category_id, name: c.name }));

// ---------------------------------------------------------------------------------------------
// Contracts

test("the last-call copy matches shared planner-vectors lastCall and lateRules when it is on this machine", (t) => {
  const copy = JSON.parse(fs.readFileSync(path.join(LIB, "last-call.json"), "utf8"));
  assert.ok(copy.plannerVectorsVersion >= 8);
  assert.equal(copy.lastCall.states.IL, 120);
  assert.equal(copy.lastCall.states.NY, 240);
  assert.equal(copy.lateRules.minStayDinnerMinutes, 60);
  assert.equal(copy.lateRules.minStayMinutes, 45);
  const shared = path.join(SHARED, "planner-vectors.json");
  if (!fs.existsSync(shared)) { t.skip("shared date-planner folder not on this machine"); return; }
  const vectors = JSON.parse(fs.readFileSync(shared, "utf8"));
  assert.equal(copy.plannerVectorsVersion, vectors.version, "re-copy lastCall and lateRules from planner-vectors.json");
  assert.deepEqual(copy.lastCall, vectors.lastCall);
  assert.deepEqual(copy.lateRules, vectors.lateRules);
});

test("the hours-overrides copy matches the shared file when it is on this machine", (t) => {
  const copy = JSON.parse(fs.readFileSync(path.join(LIB, "hours-overrides.json"), "utf8"));
  assert.ok(Array.isArray(copy.places));
  assert.ok(copy.version >= 1, "the research lane's file, not the placeholder");
  const located = copy.places.filter((p: { lat: unknown; lng: unknown }) => typeof p.lat === "number" && typeof p.lng === "number");
  assert.equal(loadOverrides(copy).length, located.length, "every override with coordinates parses");
  assert.equal(sharedHoursOverrides.size, located.length);
  const shared = path.join(SHARED, "hours-overrides.json");
  if (!fs.existsSync(shared)) { t.skip("shared hours-overrides.json not written yet"); return; }
  assert.deepEqual(copy, JSON.parse(fs.readFileSync(shared, "utf8")), "re-copy hours-overrides.json from the date-planner project");
});

// ---------------------------------------------------------------------------------------------
// 1. Distrust bad hours

test("Lolita 'open 24 hours' on a bar and restaurant is unknown hours (H1)", async () => {
  const hours = parseFoursquareHours(every("0000", "+0000"));
  assert.ok(hours && isAllWeek(hours));
  assert.equal(saneHours(hours, "Lolita Cocina & Tequila Bar", refs([MEXICAN, COCKTAIL]), 120).hours, null);
  const lolita = place("Lolita Cocina & Tequila Bar", [MEXICAN, COCKTAIL], { lat: 42.3514, lng: -71.0493, region: "MA", hours: every("0000", "+0000"), popularity: 0.95 });
  const h = leadsHarness([lolita], BOS_MON_2347);
  const body = await h.ask("lat=42.35&lng=-71.06&kind=drinks&daypart=late&start=22:15&tz=America%2FNew_York");
  assert.equal(h.calls[0].searchParams.get("fields"), LEADS_HOURS_FIELDS);
  const item = byName(body, "Lolita Cocina & Tequila Bar");
  assert.ok(item, "a bar with unknown hours stays before 10:30 pm (the apps say call ahead)");
  assert.equal(item.hoursUnknown, true);
  assert.equal(item.openUntil, null);
  assert.equal(item.closeTonight, null);
  assert.equal(item.hours, null);
  const late = await h.ask("lat=42.35&lng=-71.06&kind=drinks&daypart=late&start=02:00&tz=America%2FNew_York");
  assert.equal(byName(late, "Lolita Cocina & Tequila Bar"), undefined, "build 21: unknown hours never lead after 10:30 pm");
});

test("24 hours is believed for a diner or a name that says 24 hours", () => {
  const hours = parseFoursquareHours(every("0000", "2400"))!;
  assert.ok(isAllWeek(hours));
  assert.ok(trustsLateHours("Glenn's Diner", refs([DINER])));
  assert.deepEqual(saneHours(hours, "Glenn's Diner", refs([DINER]), 120).hours, hours);
  assert.deepEqual(saneHours(hours, "Bar 24 Hours", refs([BAR]), 120).hours, hours);
  assert.equal(saneHours(hours, "Some Bar", refs([BAR]), 120).hours, null);
});

test("Chicago Cut: a close past Illinois last call is capped at 2 am (IL 120), and openUntil and closeTonight follow (H2)", async () => {
  const late = { regular: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: "1100", close: "+0300" })) };
  const capped = capHours(parseFoursquareHours(late)!, lastCallFor("IL"));
  assert.ok(capped.every((h) => h.close === "02:00" && h.nextDay));
  const cut = place("Chicago Cut Steakhouse", [STEAK], { lat: 41.8885, lng: -87.6297, region: "IL", hours: late, popularity: 0.9 });
  const h = leadsHarness([cut], CHI_MON_2305);
  const body = await h.ask("lat=41.89&lng=-87.63&kind=dinner&daypart=late&start=22:15&tz=America%2FChicago");
  const item = byName(body, "Chicago Cut Steakhouse");
  assert.ok(item);
  assert.equal(item.openUntil, 225, "10:15 pm to 2:00 am, not 3:00 am");
  assert.equal(item.closeTonight, 1560, "2:00 am on the night's clock");
  assert.equal(item.hoursSource, "foursquare");
  assert.ok(item.hours?.every((row) => row.close === "02:00"));
});

test("Chicago Cut with no region: the state comes from the point (Chicago → IL), then the time zone", async () => {
  assert.equal(stateFor(null, { lat: 41.89, lng: -87.63 }, "America/Chicago"), "IL");
  assert.equal(stateFor("Massachusetts", { lat: 41.89, lng: -87.63 }, null), "MA", "the region wins");
  assert.equal(stateFor(null, { lat: 33.75, lng: -84.39 }, "America/New_York"), "GA");
  assert.equal(stateFor(null, null, "America/Denver"), "CO");
  assert.equal(stateFor(null, { lat: 44.0, lng: -100.0 }, "America/Chicago"), null, "no metro, and Chicago time covers many states");
  assert.equal(lastCallFor(null), LAST_CALL_DEFAULT);
  assert.equal(lastCallFor("NY"), 240);
  assert.equal(stateCode("ny"), "NY");
  assert.equal(stateCode("Ontario"), null);
  const late = { regular: [{ day: 1, open: "1700", close: "+0400" }] };
  const cut = place("Chicago Cut Steakhouse", [STEAK], { lat: 41.8885, lng: -87.6297, hours: late, popularity: 0.9 });
  const body = await leadsHarness([cut], CHI_MON_2305).ask("lat=41.89&lng=-87.63&kind=dinner&daypart=late&start=22:15&tz=America%2FChicago");
  assert.equal(byName(body, "Chicago Cut Steakhouse")?.openUntil, 225, "capped at 2 am, not 4 am");
});

test("the cap leaves the morning alone and trims a Monday-night tail after midnight", () => {
  const rows: HoursInterval[] = [
    { day: 1, open: "17:00", close: "00:00", nextDay: true },
    { day: 2, open: "00:00", close: "04:00", nextDay: false },
    { day: 3, open: "07:00", close: "15:00", nextDay: false },
  ];
  assert.deepEqual(capHours(rows, 120), [
    { day: 1, open: "17:00", close: "00:00", nextDay: true },
    { day: 2, open: "00:00", close: "02:00", nextDay: false },
    { day: 3, open: "07:00", close: "15:00", nextDay: false },
  ]);
  assert.deepEqual(capHours(rows, 240), rows, "New York's 4 am leaves it");
});

test("Ophelia's: dinner with exactly 60 minutes from the earliest stop drops at the boundary (H8); drinks need more than 45", async () => {
  assert.equal(minStayFor("dinner"), 60);
  assert.equal(minStayFor("drinks"), 45);
  // A fixture close of 11:15 pm keeps the boundary before 10:30 pm (the build 21 strict boundary adds the 15-minute stop lag).
  const hours = { regular: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: "1700", close: "2315" })) };
  const ophelias = place("Ophelia's Electric Soapbox", [NEW_AMERICAN, BAR], { lat: 39.7527, lng: -104.9877, region: "CO", hours, popularity: 0.9 });
  const h = leadsHarness([ophelias], DEN_MON_2240);
  const dinner = await h.ask("lat=39.75&lng=-104.99&kind=dinner&daypart=late&start=22:00&tz=America%2FDenver");
  assert.equal(byName(dinner, "Ophelia's Electric Soapbox"), undefined, "75 open, 60 from a 10:15 pm stop: the boundary, dropped");
  assert.equal(h.dropped().closing_soon, 1);
  const drinks = await h.ask("lat=39.75&lng=-104.99&kind=drinks&daypart=late&start=22:00&tz=America%2FDenver");
  assert.equal(byName(drinks, "Ophelia's Electric Soapbox")?.openUntil, 75, "drinks need more than 45 from the stop");
  const boundary = await h.ask("lat=39.75&lng=-104.99&kind=drinks&daypart=late&start=22:15&tz=America%2FDenver");
  assert.equal(byName(boundary, "Ophelia's Electric Soapbox"), undefined, "drinks at exactly 45 from a 10:30 pm stop drop");
});

// ---------------------------------------------------------------------------------------------
// 2. Hours overrides

const OVERRIDES_FIXTURE = {
  version: 1,
  about: "test fixture in the shared shape",
  places: [
    { name: "Yvonne's", city: "Boston", lat: 42.3557, lng: -71.0617, hours: [[1, 1020, 1500], [2, 1020, 1500], [3, 1020, 1500], [4, 1020, 1500], [5, 1020, 1560], [6, 1020, 1560]], hoursSource: "test", hoursChecked: "2026-11-30" },
    { name: "Chicago Cut Steakhouse", city: "Chicago", lat: 41.8885, lng: -87.6297, hours: [[1, 660, 1320], [2, 660, 1320], [3, 660, 1320], [4, 660, 1380], [5, 660, 1380], [6, 660, 1380], [7, 660, 1320]], hoursSource: "test", hoursChecked: "2026-11-30" },
    { name: "Music Box Theatre", city: "Chicago", lat: 41.9497, lng: -87.6638, hours: "closed:mon,tue", hoursSource: "test", hoursChecked: "2026-11-30" },
    { name: "Bad Row", city: "Nowhere", lat: "x", lng: 0, hours: [] },
  ],
};

test("overrides: rows in minutes or HH:MM, closed nights, and bad rows skipped", () => {
  const list = loadOverrides(OVERRIDES_FIXTURE);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0].hours?.[0], { day: 1, open: "17:00", close: "01:00", nextDay: true });
  assert.deepEqual(parseOverrideHours([[5, "17:00", "02:00"]])?.hours, [{ day: 5, open: "17:00", close: "02:00", nextDay: true }]);
  assert.deepEqual(parseOverrideHours([{ day: 2, open: "11:00", close: "22:00", nextDay: false }])?.hours, [{ day: 2, open: "11:00", close: "22:00", nextDay: false }]);
  assert.deepEqual(parseOverrideHours("closed:mon,tue"), { hours: null, closedDays: [1, 2] });
  assert.deepEqual(parseOverrideHours("closed:all")?.closedDays, [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(parseOverrideHours("sometimes"), null);
  const overrides = new HoursOverrides(list);
  assert.equal(overrides.find("Yvonne's", 42.3558, -71.0618)?.city, "Boston", "same name within 150 m");
  assert.equal(overrides.find("Yvonnes - Downtown Crossing", 42.3558, -71.0618)?.city, "Boston", "placeNameKey ignores the suffix");
  assert.equal(overrides.find("Yvonne's", 42.3600, -71.0617), null, "about 480 m away: not the same place");
  assert.equal(overrides.find("Lolita", 42.3557, -71.0617), null);
});

test("Yvonne's: dinner at 12:15 am with a researched 1 am close drops (H3), replacing Foursquare's 2 am", async () => {
  const fsqHours = { regular: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: "1700", close: "+0200" })) };
  const yvonnes = place("Yvonne's", [NEW_AMERICAN, COCKTAIL], { lat: 42.3557, lng: -71.0617, region: "MA", hours: fsqHours, popularity: 0.9 });
  const qs = "lat=42.36&lng=-71.06&kind=dinner&daypart=late&start=00:15&tz=America%2FNew_York";
  const without = await leadsHarness([yvonnes], BOS_MON_2347).ask(qs);
  assert.equal(byName(without, "Yvonne's"), undefined, "build 21: Foursquare's 2 am alone isn't verified after 10:30 pm");
  const h = leadsHarness([yvonnes], BOS_MON_2347, new HoursOverrides(loadOverrides(OVERRIDES_FIXTURE)));
  const body = await h.ask(qs);
  assert.equal(byName(body, "Yvonne's"), undefined, "45 minutes left of a 60-minute dinner");
  assert.equal(h.dropped().closing_soon, 1);
  const early = await h.ask("lat=42.36&lng=-71.06&kind=dinner&daypart=late&start=23:30&tz=America%2FNew_York");
  const item = byName(early, "Yvonne's");
  assert.equal(item?.hoursSource, "override");
  assert.equal(item?.hoursVerified, true);
  assert.equal(item?.openUntil, 90);
  assert.equal(item?.closeTonight, 1500);
});

test("Chicago Cut: the researched Monday 10 pm close drops it at 11:30 pm, even with no Premium hours", async () => {
  const cut = place("Chicago Cut Steakhouse", [STEAK], { lat: 41.8885, lng: -87.6297, region: "IL" });
  const h = leadsHarness([cut], CHI_MON_2305, new HoursOverrides(loadOverrides(OVERRIDES_FIXTURE)));
  const body = await h.ask("lat=41.89&lng=-87.63&kind=dinner&daypart=late&start=23:30&tz=America%2FChicago");
  assert.equal(byName(body, "Chicago Cut Steakhouse"), undefined);
  assert.equal(h.dropped().closed, 1);
});

// ---------------------------------------------------------------------------------------------
// 3. Adult filter

const MAGIC_CITY_ADDRESS = "241 Forsyth St SW, Atlanta, GA 30303";

test("Asai Magic City drops by name and by address; a renamed place at 241 Forsyth St drops too", async () => {
  const cats = refs([AMERICAN, SEAFOOD, SOUTHERN]);
  assert.equal(hardDropReason("Asai Magic City", cats), "adult");
  assert.ok(matchesAdultAddress(MAGIC_CITY_ADDRESS));
  assert.ok(matchesAdultAddress("241  FORSYTH ST SW"));
  assert.ok(!matchesAdultAddress("214 Forsyth St SW, Atlanta"));
  assert.equal(hardDropReason("Asai Seafood Kitchen", cats, MAGIC_CITY_ADDRESS), "adult");
  const asai = place("Asai Magic City", [AMERICAN, SEAFOOD, SOUTHERN], { lat: 33.7483, lng: -84.3973, region: "GA", address: MAGIC_CITY_ADDRESS, popularity: 0.9 });
  const renamed = place("Asai Seafood Kitchen", [AMERICAN, SEAFOOD, SOUTHERN], { lat: 33.7483, lng: -84.3973, region: "GA", address: MAGIC_CITY_ADDRESS, popularity: 0.9 });
  const body = await leadsHarness([asai, renamed], ATL_TUE_0015).ask("lat=33.75&lng=-84.39&kind=dinner&daypart=late&start=00:45&tz=America%2FNew_York");
  assert.deepEqual(body.items, []);
});

test("a place sharing a pin with a strip club in the same answer drops (leads, supply, verify)", async () => {
  const club = place("Club X", [STRIP_CLUB], { lat: 33.7483, lng: -84.3973 });
  const neighbour = place("Sunset Grill Lounge", [AMERICAN, LOUNGE], { lat: 33.7484, lng: -84.3972 });
  const far = place("Kimball House", [NEW_AMERICAN, COCKTAIL], { lat: 33.7745, lng: -84.2963 });
  const reasons = pinDropReasons([club, neighbour, far]);
  assert.equal(reasons.get(1), "adult");
  assert.ok(!reasons.has(2));
  assert.ok(PIN_RADIUS_METERS === 25);
  const fetch: FetchLike = async () => new Response(JSON.stringify({ results: [club, neighbour, far] }), { status: 200 });
  const supply = await fetchFoursquare(
    { lat: 33.75, lng: -84.39, cell: "33.75,-84.39", from: "2026-11-30", to: "2026-12-01", kinds: ["drinks"] },
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, timeoutMs: 1000 },
  );
  assert.deepEqual(supply.items.map((i) => i.name), ["Kimball House"]);
  const verify = await lookupPlace({ name: "Sunset Grill Lounge", lat: 33.7484, lng: -84.3972 }, { fetch, env: { FOURSQUARE_API_KEY: KEY } });
  assert.equal(verify.result.dateWorthy, "drop");
  assert.equal(verify.result.reason, "adult");
  const leads = judgeLead(neighbour, "drinks", {}, "late");
  assert.ok(leads, "alone, the neighbour looks fine: the pin rule needs the club in the answer");
});

test("/verify: the Magic City address drops a renamed match", async () => {
  const renamed = place("Asai Seafood Kitchen", [AMERICAN, SEAFOOD, SOUTHERN], { lat: 33.7483, lng: -84.3973, address: MAGIC_CITY_ADDRESS });
  const fetch: FetchLike = async () => new Response(JSON.stringify({ results: [renamed] }), { status: 200 });
  const verify = await lookupPlace({ name: "Asai Seafood Kitchen", lat: 33.7483, lng: -84.3973 }, { fetch, env: { FOURSQUARE_API_KEY: KEY } });
  assert.equal(verify.result.reason, "adult");
});

// ---------------------------------------------------------------------------------------------
// 4. Junk filter

test("Senate Mezzanine 2 and 'Happy Hour - the5iveto9ine.com' drop as junk (H6, H7)", async () => {
  assert.ok(matchesJunkName("Senate Mezzanine 2"));
  assert.ok(matchesJunkName("Happy Hour - the5iveto9ine.com"));
  assert.ok(matchesJunkName("www.bestbar.net"));
  assert.ok(matchesJunkName("Suite 400"));
  const senate = place("Senate Mezzanine 2", [LOUNGE], { lat: 33.7475, lng: -84.3879 });
  const promo = place("Happy Hour - the5iveto9ine.com", [LOUNGE], { lat: 33.7477, lng: -84.3881 });
  const real = place("Kimball House", [NEW_AMERICAN, COCKTAIL], { lat: 33.7745, lng: -84.2963, popularity: 0.95 });
  const h = leadsHarness([senate, promo, real], ATL_TUE_0015);
  const body = await h.ask("lat=33.75&lng=-84.39&kind=drinks&daypart=late&start=22:15&tz=America%2FNew_York");
  assert.deepEqual(body.items.map((i) => i.name), ["Kimball House"]);
  const fetch: FetchLike = async () => new Response(JSON.stringify({ results: [senate] }), { status: 200 });
  const verify = await lookupPlace({ name: "Senate Mezzanine 2", lat: 33.7475, lng: -84.3879 }, { fetch, env: { FOURSQUARE_API_KEY: KEY } });
  assert.equal(verify.result.dateWorthy, "drop");
  assert.equal(verify.result.reason, "not_a_venue");
});

test("government buildings never lead, whatever else they list, and neither does a place on their pin", () => {
  assert.equal(hardDropReason("Georgia State Capitol", refs([CAPITOL, LOUNGE])), "not_a_venue");
  assert.equal(hardDropReason("Fulton County Courthouse Cafe", refs([cat(null, "Courthouse"), AMERICAN])), "not_a_venue");
  const capitol = place("Georgia State Capitol", [CAPITOL], { lat: 33.7490, lng: -84.3880 });
  const lounge = place("The Gold Dome Lounge", [LOUNGE], { lat: 33.7491, lng: -84.3881 });
  assert.equal(pinDropReasons([capitol, lounge]).get(1), "not_a_venue");
});

test("negatives: Room 4 Dessert, Level 9 Rooftop and Capitol Grille survive", () => {
  for (const name of ["Room 4 Dessert", "Level 9 Rooftop", "Capitol Grille", "Courthouse Pub", "The Happy Camper"]) {
    assert.ok(!matchesJunkName(name), name);
    assert.ok(looksLikeVenueName(name), name);
  }
  assert.ok(judgeLead(place("Room 4 Dessert", [COCKTAIL, DESSERT]), "drinks", {}, "late"));
  assert.ok(judgeLead(place("Level 9 Rooftop", [ROOFTOP]), "drinks", {}, "late"));
  assert.ok(judgeLead(place("Capitol Grille", [STEAK]), "dinner", {}, "late"));
  assert.ok(!looksLikeVenueName("Lobby Lounge"));
  assert.ok(!looksLikeVenueName("Mezzanine Bar 2"));
});

test("after 10:30 pm an unknown-hours lead needs popularity; without it a lounge needs a venue-like name", async () => {
  const popular = place("Lobby Lounge", [LOUNGE], { lat: 33.7601, lng: -84.3880, popularity: 0.9 });
  const quiet = place("Pour Decisions", [BAR], { lat: 33.7602, lng: -84.3881, popularity: MIN_LATE_POPULARITY - 0.3 });
  const h = leadsHarness([popular, quiet], ATL_TUE_0015);
  const body = await h.ask("lat=33.75&lng=-84.39&kind=drinks&daypart=late&start=00:45&tz=America%2FNew_York");
  // Build 21: both are unverified after 10:30 pm, so nothing stays; the weak one still counts as weak_late.
  assert.deepEqual(body.items.map((i) => i.name), []);
  assert.equal(h.dropped().weak_late, 1);
  assert.equal(h.dropped().unverified_late, 1, "Lobby Lounge: popular, but its hours aren't verified");
  // No popularity (the Pro search, when the Premium cap is reached): only generic lounge names are weak.
  const lobby = place("Lobby Lounge", [LOUNGE], { lat: 33.7601, lng: -84.3880 });
  const named = place("Sound Table Lounge", [LOUNGE], { lat: 33.7603, lng: -84.3882 });
  const bar = place("Pour Decisions", [BAR], { lat: 33.7602, lng: -84.3881 });
  const proHarness = leadsHarness([lobby, named, bar], ATL_TUE_0015);
  const pro = await proHarness.ask("lat=33.75&lng=-84.39&kind=drinks&daypart=late&start=00:45&tz=America%2FNew_York");
  assert.deepEqual(pro.items.map((i) => i.name), []);
  assert.equal(proHarness.dropped().weak_late, 1, "Lobby Lounge");
  assert.equal(proHarness.dropped().unverified_late, 2, "Pour Decisions and Sound Table Lounge");
  // Before 10:30 pm nothing needs a signal.
  const early = await leadsHarness([lobby], Date.parse("2026-12-01T02:00:00Z")).ask("lat=33.75&lng=-84.39&kind=drinks&daypart=evening&start=21:45&tz=America%2FNew_York");
  assert.deepEqual(early.items.map((i) => i.name), ["Lobby Lounge"]);
});

test("the hours search asks for popularity on the same Premium call (no extra call)", async () => {
  const h = leadsHarness([place("Kimball House", [NEW_AMERICAN, COCKTAIL], { popularity: 0.9 })], ATL_TUE_0015);
  await h.ask("lat=33.75&lng=-84.39&kind=drinks&daypart=late&start=00:45&tz=America%2FNew_York");
  assert.equal(h.calls.length, 1);
  assert.ok(LEADS_HOURS_FIELDS.split(",").includes("popularity"));
  assert.ok(LEADS_HOURS_FIELDS.split(",").includes("hours"));
});

// ---------------------------------------------------------------------------------------------
// The research lane's real overrides (lib/its-a-date-supply/hours-overrides.json, v1)

/** Los Angeles, Monday 10:30 pm PT. */
const LA_MON_2230 = Date.parse("2026-12-01T06:30:00Z");
/** Seattle, Sunday 10:30 pm PT. */
const SEA_SUN_2230 = Date.parse("2026-11-30T06:30:00Z");
const late2 = (open: string, close: string) => ({ regular: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open, close })) });
const real = (results: Place[], now: number) => leadsHarness(results, now, sharedHoursOverrides);

test("real overrides: Yvonne's Monday dinner at 12:15 am drops on the kitchen close (11 pm), though the bar runs to 1 am", async () => {
  const yvonnes = place("Yvonne's", [NEW_AMERICAN, COCKTAIL], { lat: 42.3554, lng: -71.0614, region: "MA", hours: late2("1700", "+0200"), popularity: 0.9 });
  const h = real([yvonnes], BOS_MON_2347);
  const dinner = await h.ask("lat=42.36&lng=-71.06&kind=dinner&daypart=late&start=00:15&tz=America%2FNew_York");
  assert.equal(byName(dinner, "Yvonne's"), undefined);
  assert.equal(h.dropped().closed, 1);
  const drinks = await h.ask("lat=42.36&lng=-71.06&kind=drinks&daypart=late&start=23:50&tz=America%2FNew_York");
  const bar = byName(drinks, "Yvonne's");
  assert.equal(bar?.hoursSource, "override");
  assert.equal(bar?.closeTonight, 1500, "drinks go by the bar: 1 am");
});

test("real overrides: Lolita drinks at 2:03 am Tuesday drops (bar closes 1 am), not 'open 24 hours'", async () => {
  const lolita = place("Lolita Cocina & Tequila Bar", [MEXICAN, COCKTAIL], { lat: 42.3502, lng: -71.0514, region: "MA", hours: every("0000", "+0000"), popularity: 0.95 });
  const h = real([lolita], BOS_MON_2347);
  const body = await h.ask("lat=42.35&lng=-71.05&kind=drinks&daypart=late&start=02:03&tz=America%2FNew_York");
  assert.equal(byName(body, "Lolita Cocina & Tequila Bar"), undefined);
  assert.equal(h.dropped().closed, 1);
});

test("real overrides: Chicago Cut dinner at 11:30 pm Monday drops (kitchen and door 11 pm)", async () => {
  const cut = place("Chicago Cut Steakhouse", [STEAK], { lat: 41.8882, lng: -87.6334, region: "IL", hours: late2("1100", "+0200"), popularity: 0.9 });
  const h = real([cut], CHI_MON_2305);
  const body = await h.ask("lat=41.89&lng=-87.63&kind=dinner&daypart=late&start=23:30&tz=America%2FChicago");
  assert.equal(byName(body, "Chicago Cut Steakhouse"), undefined);
  assert.equal(h.dropped().closed, 1);
});

test("real overrides: La Fe is closed Mondays", async () => {
  const lafe = place("La Fe", [BAR], { lat: 34.0762, lng: -118.2559, region: "CA", hours: late2("1600", "+0200"), popularity: 0.9 });
  const h = real([lafe], LA_MON_2230);
  const body = await h.ask("lat=34.08&lng=-118.26&kind=drinks&daypart=late&start=23:00&tz=America%2FLos_Angeles");
  assert.equal(byName(body, "La Fe"), undefined);
  assert.equal(h.dropped().closed, 1);
});

test("real overrides: an unknownDays night (The Hideout, Sunday) falls back to Foursquare's hours, capped at WA last call", async () => {
  const qs = "lat=47.61&lng=-122.33&kind=drinks&daypart=late&start=22:15&tz=America%2FLos_Angeles";
  const withFsq = place("The Hideout", [COCKTAIL], { lat: 47.6094, lng: -122.3254, region: "WA", hours: late2("1600", "+0300"), popularity: 0.9 });
  const body = await real([withFsq], SEA_SUN_2230).ask(qs);
  const item = byName(body, "The Hideout");
  assert.ok(item, "Sunday isn't closed");
  assert.equal(item.hoursSource, "override");
  assert.equal(item.hoursVerified, false, "Sunday's hours are Foursquare's, not researched");
  assert.equal(item.openUntil, 225, "Foursquare's Sunday close, capped at 2 am");
  assert.ok(item.hours?.some((h) => h.day === 1 && h.close === "02:00"), "the researched Monday stays");
  const late = await real([withFsq], SEA_SUN_2230).ask(qs.replace("22:15", "23:00"));
  assert.equal(byName(late, "The Hideout"), undefined, "build 21: an unresearched night isn't verified after 10:30 pm");
  // No Foursquare hours either: unknown on Sunday, still a bar with a late signal.
  const noFsq = place("The Hideout", [COCKTAIL], { lat: 47.6094, lng: -122.3254, region: "WA", popularity: 0.9 });
  const unknown = byName(await real([noFsq], SEA_SUN_2230).ask(qs), "The Hideout");
  assert.ok(unknown);
  assert.equal(unknown.hoursUnknown, true);
  assert.equal(unknown.hours, null);
  assert.deepEqual(unknown.unknownDays, [7]);
});

test("real overrides: a permanently closed place (The Escondite) always drops", async () => {
  const gone = place("The Escondite", [BAR], { lat: 34.0461, lng: -118.2422, region: "CA", hours: late2("1600", "+0200"), popularity: 0.9 });
  const body = await real([gone], LA_MON_2230).ask("lat=34.05&lng=-118.24&kind=drinks&daypart=late&start=23:00&tz=America%2FLos_Angeles");
  assert.deepEqual(body.items, []);
  const morning = await real([gone], LA_MON_2230).ask("lat=34.05&lng=-118.24&kind=drinks");
  assert.deepEqual(morning.items, [], "without a start too");
});

test("real overrides: hours null (Satellite Bar) keeps Foursquare's hours, after the last-call cap", async () => {
  const sat = place("Satellite Bar", [BAR], { lat: 39.7399, lng: -104.9832, region: "CO", hours: late2("1600", "+0300"), popularity: 0.9 });
  const body = await real([sat], DEN_MON_2240).ask("lat=39.74&lng=-104.98&kind=drinks&daypart=late&start=22:15&tz=America%2FDenver");
  const item = byName(body, "Satellite Bar");
  assert.equal(item?.hoursSource, "foursquare");
  assert.equal(item?.hoursVerified, false);
  assert.equal(item?.openUntil, 225);
});

test("real overrides: kitchenHours, unknownDays, permanentlyClosed and latestShow are read", () => {
  const o = sharedHoursOverrides;
  assert.ok(o.find("Yvonne's", 42.355427, -71.061372)?.kitchenHours?.some((h) => h.day === 1 && h.close === "23:00"));
  assert.deepEqual(o.find("The Hideout", 47.609437, -122.325446)?.unknownDays, [7]);
  assert.equal(o.find("The Escondite", 34.046106, -118.242205)?.permanentlyClosed, true);
  assert.ok((o.find("Comedy Works", 39.747766, -104.998113)?.latestShow.length ?? 0) > 0);
  assert.equal(o.find("Lolita Cocina & Tequila Bar", 42.350685, -71.077404)?.city, "Boston", "two Lolitas, matched by distance");
});
