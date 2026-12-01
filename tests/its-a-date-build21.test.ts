// Build 21 (date-planner playtest/FIXES-BUILD-21.md item 3, the site side of items 5 and 11; evidence in
// PLAYTEST-BUILD20-LIVE.md Highs H1–H22 and new issues #2, #4, #8 and #9): `hoursVerified` on /leads,
// verified hours only from 22:30, override flags (permanently closed, members-only), the strict boundary,
// the Georgia cap on researched hours, and the v10 junk rules, on /leads, /supply and /verify.
// Fixtures are live-shaped Foursquare results for the playtest's places; the network is never touched.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import { DATE_WORTHY_VERSION, FSQ, hasOnlySocialUrls, isSocialUrl, matchesJunkName } from "../lib/its-a-date-supply/date-worthy";
import { HoursOverrides, blockOf, loadOverrides, sharedHoursOverrides, verifiedOn } from "../lib/its-a-date-supply/hours-overrides";
import {
  STOP_START_LAG_MINUTES, VERIFIED_ONLY_FROM, VERIFIED_SOURCES, isVerifiedOnlyStart, lastCallFor, parseLateParams, saneHours, stateCode,
  stateFor, tooCloseToClose, trustsOnlyAsHotel,
} from "../lib/its-a-date-supply/last-call";
import { parseFoursquareHours } from "../lib/its-a-date-supply/hours";
import { handleLeadsRequest, type Lead, type LeadsResponse } from "../lib/its-a-date-supply/leads";
import { handleSupplyRequest } from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyResponse } from "../lib/its-a-date-supply/types";
import { handleVerifyRequest, type VerifyOutcome, type VerifyResult } from "../lib/its-a-date-supply/verify";

const LIB = path.join(__dirname, "..", "lib", "its-a-date-supply");
const KEY = "fsq-test-key";
const ip = { "x-real-ip": "203.0.113.21" };

// ---------------------------------------------------------------------------------------------
// Fixtures

const cat = (id: string | null, name: string) => ({ fsq_category_id: id, name });
const BAR = cat(FSQ.bar, "Bar");
const COCKTAIL = cat(FSQ.cocktailBar, "Cocktail Bar");
const PUB = cat(null, "Pub");
const AMERICAN = cat(FSQ.american, "American Restaurant");
const NEW_AMERICAN = cat(FSQ.newAmerican, "New American Restaurant");
const HOTEL = cat("4bf58dd8d48988d1fa931735", "Hotel");
const HOTEL_BAR = cat("4bf58dd8d48988d1d5941735", "Hotel Bar");
const NIGHTCLUB = cat("4bf58dd8d48988d11f941735", "Night Club");
const ARTS = cat(FSQ.artsAndEntertainment, "Arts and Entertainment");
const DINER = cat("4bf58dd8d48988d147941735", "Diner");

const every = (open: string, close: string) => ({ regular: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open, close })) });

type Place = Record<string, unknown>;
let n = 0;
function place(name: string, categories: unknown[], extra: Partial<{ lat: number; lng: number; hours: unknown; region: string; popularity: number }> = {}): Place {
  n += 1;
  return {
    fsq_place_id: `5f2100000000000000000${String(n).padStart(3, "0")}`,
    name,
    latitude: extra.lat ?? 42.35,
    longitude: extra.lng ?? -71.06,
    categories,
    chains: [],
    location: { ...(extra.region ? { region: extra.region } : {}), locality: "City" },
    distance: 40,
    ...(extra.hours !== undefined ? { hours: extra.hours } : {}),
    ...(extra.popularity !== undefined ? { popularity: extra.popularity } : {}),
  };
}

/** Boston, Monday 11:45 pm ET (H1 Cheers). */
const BOS_MON_2345 = Date.parse("2026-12-01T04:45:00Z");
/** Denver, Monday 10:45 pm MT (H19 Columbine Cafe). */
const DEN_MON_2245 = Date.parse("2026-12-01T05:45:00Z");
/** New York, Tuesday 12:08 am ET (H4 Greenwich Hotel). */
const NYC_TUE_0008 = Date.parse("2026-12-01T05:08:00Z");
/** Atlanta, Tuesday 12:15 am ET (issue #8 Sister Louisa's). */
const ATL_TUE_0015 = Date.parse("2026-12-01T05:15:00Z");
/** Austin, Monday 11:34 pm CT (H14 Seven Grand). */
const ATX_MON_2334 = Date.parse("2026-12-01T05:34:00Z");
/** Seattle, Monday 11:00 pm PT (Mercury @ MachineWerks). */
const SEA_MON_2300 = Date.parse("2026-12-01T07:00:00Z");

const allWeek = (open: string, close: string) => [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open, close, nextDay: close <= open }));

/** Researched overrides in the shared shape (v2 adds `status` and `membersOnly`). */
const OVERRIDES = new HoursOverrides(loadOverrides({
  version: 2,
  places: [
    // jm Curley: researched, open (bar and kitchen) to 2 am. The verified control for Cheers.
    { name: "jm Curley", city: "Boston", lat: 42.3547, lng: -71.0622, kind: "dinner", hours: allWeek("16:00", "02:00"), hoursSource: "test", hoursChecked: "2026-12-01" },
    { name: "Seven Grand", city: "Austin", lat: 30.2672, lng: -97.7400, kind: "drinks", status: "permanently_closed", hours: null, hoursSource: "test", hoursChecked: "2026-12-01" },
    { name: "Mercury @ MachineWerks", city: "Seattle", lat: 47.6215, lng: -122.3205, kind: "drinks", membersOnly: true, hours: allWeek("21:00", "02:00"), hoursSource: "test", hoursChecked: "2026-12-01" },
    { name: "Columbine Cafe", city: "Denver", lat: 39.7365, lng: -105.0810, kind: "drinks", hours: allWeek("11:00", "00:00"), hoursSource: "test", hoursChecked: "2026-12-01" },
    { name: "Midnight Rambler", city: "Denver", lat: 39.7380, lng: -105.0790, kind: "drinks", hours: allWeek("16:00", "00:01"), hoursSource: "test", hoursChecked: "2026-12-01" },
  ],
}));

function leadsHarness(results: Place[], now: number, overrides: HoursOverrides = OVERRIDES) {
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
    const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${qs}`, { headers: ip }), deps);
    assert.equal(response.status, 200, qs);
    return (await response.json()) as LeadsResponse;
  };
  const dropped = () => JSON.parse(logs.filter((l) => l.includes('"served"')).at(-1) ?? "{}").dropped;
  return { ask, calls, logs, dropped };
}
const byName = (body: LeadsResponse, name: string): Lead | undefined => body.items.find((i) => i.name === name);
const refs = (cats: { fsq_category_id: string | null; name: string }[]) => cats.map((c) => ({ id: c.fsq_category_id, name: c.name }));

// ---------------------------------------------------------------------------------------------
// Contracts

test("the last-call copy carries planner-vectors v9 lateRules: verifiedOnlyFrom 22:30, verifiedSources, strictBoundary", () => {
  const copy = JSON.parse(fs.readFileSync(path.join(LIB, "last-call.json"), "utf8"));
  assert.ok(copy.plannerVectorsVersion >= 9);
  assert.equal(copy.lateRules.verifiedOnlyFrom, "22:30");
  assert.deepEqual(copy.lateRules.verifiedSources, ["override", "curated"]);
  assert.equal(copy.lateRules.strictBoundary, true);
  assert.equal(copy.lastCall.states.GA, 150);
  assert.equal(VERIFIED_ONLY_FROM, 22 * 60 + 30);
  assert.ok(VERIFIED_SOURCES.includes("override"));
  assert.ok(isVerifiedOnlyStart(22 * 60 + 30) && isVerifiedOnlyStart(0) && isVerifiedOnlyStart(4 * 60 + 59));
  assert.ok(!isVerifiedOnlyStart(22 * 60 + 29) && !isVerifiedOnlyStart(5 * 60) && !isVerifiedOnlyStart(22 * 60 + 15));
});

test("not-date-worthy is v10 with the repeated-letter, rental-room and social-only rules", () => {
  assert.equal(DATE_WORTHY_VERSION, 10);
  const copy = JSON.parse(fs.readFileSync(path.join(LIB, "not-date-worthy.json"), "utf8"));
  assert.ok(copy.junkNamePatterns.includes("([a-z])\\1{3,}"));
  assert.ok(copy.socialOnlyHosts.includes("facebook.com") && copy.socialOnlyHosts.includes("instagram.com"));
});

test("override flags: status permanently_closed and membersOnly load, even without hours", () => {
  const list = loadOverrides({
    places: [
      { name: "A", lat: 1, lng: 1, status: "permanently_closed", hours: "unreadable" },
      { name: "B", lat: 1, lng: 1, membersOnly: true, hours: null },
      { name: "C", lat: 1, lng: 1, status: "Permanently Closed", hours: null },
      { name: "D", lat: 1, lng: 1, hours: "unreadable" },
      { name: "E", lat: 1, lng: 1, status: "open", hours: [[1, "17:00", "23:00"]] },
    ],
  });
  assert.deepEqual(list.map((o) => [o.name, blockOf(o)]), [["A", "permanently_closed"], ["B", "members_only"], ["C", "permanently_closed"], ["E", null]]);
  assert.equal(verifiedOn(list[3], 1), true, "E has researched Monday hours");
  assert.equal(verifiedOn(list[1], 1), false, "a flagged place is never verified");
});

// ---------------------------------------------------------------------------------------------
// 1 and 2. hoursVerified and verified hours only from 22:30 (H1–H22)

const cheers = () => place("Cheers Beacon Hill", [AMERICAN, PUB], { lat: 42.3559, lng: -71.0710, region: "MA", hours: every("1100", "+0200"), popularity: 0.95 });
const curley = () => place("jm Curley", [NEW_AMERICAN, BAR], { lat: 42.3547, lng: -71.0622, region: "MA", hours: every("1100", "+0300"), popularity: 0.9 });

test("Cheers (Foursquare 2 am, unverified) drops at 11:45 pm; jm Curley (researched) stays, hoursVerified true (H1)", async () => {
  const h = leadsHarness([cheers(), curley()], BOS_MON_2345);
  for (const kind of ["dinner", "drinks"]) {
    const body = await h.ask(`lat=42.36&lng=-71.06&kind=${kind}&daypart=late&start=23:45&tz=America%2FNew_York`);
    assert.equal(byName(body, "Cheers Beacon Hill"), undefined, kind);
    const kept = byName(body, "jm Curley");
    assert.ok(kept, kind);
    assert.equal(kept.hoursVerified, true);
    assert.equal(kept.hoursSource, "override");
    assert.equal(kept.openUntil, 135, "researched 2 am, not Foursquare's 3 am");
    assert.equal(h.dropped().unverified_late, 1, kind);
  }
});

test("12:15 am is still verified-only (the night runs to 5 am)", async () => {
  const h = leadsHarness([cheers(), curley()], BOS_MON_2345);
  const after = await h.ask("lat=42.36&lng=-71.06&kind=drinks&daypart=late&start=00:15&tz=America%2FNew_York");
  assert.deepEqual(after.items.map((i) => i.name), ["jm Curley"]);
  assert.equal(h.dropped().unverified_late, 1);
});

test("10:15 pm: nothing changes; Cheers stays with hoursVerified false", async () => {
  const h = leadsHarness([cheers(), curley()], BOS_MON_2345);
  const body = await h.ask("lat=42.36&lng=-71.06&kind=drinks&daypart=late&start=22:15&tz=America%2FNew_York");
  const c = byName(body, "Cheers Beacon Hill");
  assert.ok(c);
  assert.equal(c.hoursVerified, false);
  assert.equal(c.hoursSource, "foursquare");
  assert.equal(c.openUntil, 225);
  assert.equal(byName(body, "jm Curley")?.hoursVerified, true);
  assert.equal(h.dropped().unverified_late, 0);
});

test("no start (build 20 morning asks): hoursVerified follows the source and nothing new drops", async () => {
  const body = await leadsHarness([cheers(), curley()], BOS_MON_2345).ask("lat=42.36&lng=-71.06&kind=drinks");
  assert.equal(byName(body, "Cheers Beacon Hill")?.hoursVerified, false);
  assert.equal(byName(body, "jm Curley")?.hoursVerified, true);
});

test("the response shape stays build 20's: the old fields plus hoursVerified", async () => {
  const body = await leadsHarness([cheers(), curley()], BOS_MON_2345).ask("lat=42.36&lng=-71.06&kind=drinks&daypart=late&start=22:15&tz=America%2FNew_York");
  assert.deepEqual(Object.keys(body).sort(), ["cell", "daypart", "fetched", "items", "kind", "source", "start", "tz", "v"]);
  assert.equal(body.v, 1);
  const keys = Object.keys(byName(body, "Cheers Beacon Hill")!).sort();
  assert.deepEqual(keys, [
    "area", "attr", "categories", "chain", "chainName", "closeTonight", "dateWorthy", "hours", "hoursSource", "hoursUnknown", "hoursVerified",
    "id", "lat", "lateFriendly", "lng", "name", "openUntil", "tableService", "url",
  ]);
  for (const item of body.items) assert.ok(!("fsqDays" in item) && !("weakLate" in item), "internal fields never leave");
});

// ---------------------------------------------------------------------------------------------
// 3. Override flags (H14 Seven Grand, Mercury @ MachineWerks)

test("Seven Grand (status permanently_closed) drops at every hour (H14)", async () => {
  const seven = place("Seven Grand", [COCKTAIL], { lat: 30.2672, lng: -97.7400, region: "TX", hours: every("1700", "+0200"), popularity: 0.9 });
  const h = leadsHarness([seven], ATX_MON_2334);
  for (const qs of ["", "&daypart=evening&start=19:00&tz=America%2FChicago", "&daypart=late&start=21:45&tz=America%2FChicago", "&daypart=late&start=00:00&tz=America%2FChicago"]) {
    const body = await h.ask(`lat=30.27&lng=-97.74&kind=drinks${qs}`);
    assert.deepEqual(body.items, [], qs || "no start");
  }
});

test("Mercury @ MachineWerks (membersOnly) drops at every hour, though its researched hours run to 2 am", async () => {
  const mercury = place("Mercury @ MachineWerks", [NIGHTCLUB, BAR], { lat: 47.6215, lng: -122.3205, region: "WA", hours: every("2100", "+0200"), popularity: 0.9 });
  const h = leadsHarness([mercury], SEA_MON_2300);
  for (const qs of ["", "&daypart=evening&start=21:30&tz=America%2FLos_Angeles", "&daypart=late&start=23:00&tz=America%2FLos_Angeles"]) {
    assert.deepEqual((await h.ask(`lat=47.62&lng=-122.32&kind=drinks${qs}`)).items, [], qs || "no start");
  }
});

// ---------------------------------------------------------------------------------------------
// 5. Strict boundary (H4, H19, H22)

test("tooCloseToClose: close minus (start + 15) at or below the minimum drops", () => {
  assert.equal(STOP_START_LAG_MINUTES, 15);
  assert.ok(tooCloseToClose(60, "drinks"), "Columbine: 60 open at 23:00, 45 from a 23:15 stop");
  assert.ok(!tooCloseToClose(61, "drinks"));
  assert.ok(tooCloseToClose(75, "dinner"));
  assert.ok(!tooCloseToClose(76, "dinner"));
});

test("Columbine Cafe: researched midnight close, start 23:00 (stop 23:15) drops; a 12:01 am close stays (H19)", async () => {
  const columbine = place("Columbine Cafe", [BAR], { lat: 39.7365, lng: -105.0810, region: "CO", hours: every("1100", "+0000"), popularity: 0.9 });
  const rambler = place("Midnight Rambler", [COCKTAIL], { lat: 39.7380, lng: -105.0790, region: "CO", popularity: 0.9 });
  const h = leadsHarness([columbine, rambler], DEN_MON_2245);
  const body = await h.ask("lat=39.74&lng=-105.08&kind=drinks&daypart=late&start=23:00&tz=America%2FDenver");
  assert.equal(byName(body, "Columbine Cafe"), undefined, "verified, but 45 minutes from the 23:15 stop is the boundary");
  assert.equal(h.dropped().closing_soon, 1);
  assert.equal(byName(body, "Midnight Rambler")?.openUntil, 61, "46 minutes from the stop: strictly more than 45");
  const atStop = await h.ask("lat=39.74&lng=-105.08&kind=drinks&daypart=late&start=23:15&tz=America%2FDenver");
  assert.equal(byName(atStop, "Columbine Cafe"), undefined, "the app's own stop time");
});

test("a place whose close is at or before the start drops as closed", async () => {
  const columbine = place("Columbine Cafe", [BAR], { lat: 39.7365, lng: -105.0810, region: "CO", popularity: 0.9 });
  const h = leadsHarness([columbine], DEN_MON_2245);
  const body = await h.ask("lat=39.74&lng=-105.08&kind=drinks&daypart=late&start=00:00&tz=America%2FDenver");
  assert.deepEqual(body.items, []);
  assert.equal(h.dropped().closed, 1);
});

test("Greenwich Hotel: a hotel bar whose only hours are a 24 h hotel record is unknown hours, and unverified at 12:30 am (H4)", async () => {
  const hours = parseFoursquareHours(every("0000", "2400"))!;
  assert.ok(trustsOnlyAsHotel("Greenwich Hotel", refs([HOTEL, HOTEL_BAR])));
  assert.ok(!trustsOnlyAsHotel("Glenn's Diner", refs([DINER])));
  assert.ok(!trustsOnlyAsHotel("The 24 Hour Lounge", refs([HOTEL_BAR])), "a name that says 24 hours is still believed");
  assert.equal(saneHours(hours, "Greenwich Hotel", refs([HOTEL, HOTEL_BAR]), 240).hours, null);
  assert.deepEqual(saneHours(hours, "Glenn's Diner", refs([DINER]), 120).hours, hours, "a diner's 24 hours still stands");
  const greenwich = place("Greenwich Hotel", [HOTEL, HOTEL_BAR], { lat: 40.7197, lng: -74.0099, region: "NY", hours: every("0000", "+0000"), popularity: 0.9 });
  const h = leadsHarness([greenwich], NYC_TUE_0008);
  const early = await h.ask("lat=40.72&lng=-74.01&kind=drinks&daypart=late&start=22:15&tz=America%2FNew_York");
  assert.equal(byName(early, "Greenwich Hotel")?.hoursUnknown, true, "not openUntil 1440");
  assert.equal(byName(early, "Greenwich Hotel")?.openUntil, null);
  const late = await h.ask("lat=40.72&lng=-74.01&kind=drinks&daypart=late&start=00:30&tz=America%2FNew_York");
  assert.deepEqual(late.items, []);
});

// ---------------------------------------------------------------------------------------------
// Georgia cap (issue #8, Sister Louisa's 3:00 am)

test("Georgia is detected from the region, the Atlanta point, or both; the time zone alone can't say", () => {
  assert.equal(stateCode("GA"), "GA");
  assert.equal(stateCode("Georgia"), "GA");
  assert.equal(stateFor("GA", null, "America/New_York"), "GA");
  assert.equal(stateFor(null, { lat: 33.75, lng: -84.37 }, "America/New_York"), "GA");
  assert.equal(stateFor(null, null, "America/New_York"), null, "New York time covers many states");
  assert.equal(lastCallFor("GA"), 150);
});

test("Sister Louisa's: the researched 3 am close is capped at Georgia's 2:30 am (the override skipped the cap)", async () => {
  // The real overrides (shared hours-overrides.json): Sister Louisa's researched Monday 17:00–03:00.
  const researched = sharedHoursOverrides.find("Sister Louisa's Church of the Living Room and Ping Pong Emporium", 33.754484, -84.372352);
  assert.ok(researched?.hours?.some((r) => r.day === 1 && r.close === "03:00"), "the research says 3 am");
  for (const extra of [{ region: "GA" }, {}]) {
    const louisa = place("Sister Louisa's Church of the Living Room and Ping Pong Emporium", [BAR], { lat: 33.7545, lng: -84.3724, popularity: 0.9, ...extra });
    const h = leadsHarness([louisa], ATL_TUE_0015, sharedHoursOverrides);
    const body = await h.ask("lat=33.75&lng=-84.37&kind=drinks&daypart=late&start=00:30&tz=America%2FNew_York");
    const item = byName(body, "Sister Louisa's Church of the Living Room and Ping Pong Emporium");
    assert.ok(item, JSON.stringify(extra));
    assert.equal(item.hoursVerified, true);
    assert.equal(item.openUntil, 120, "12:30 to 2:30 am, not 3:00");
    assert.equal(item.closeTonight, 1590, "2:30 am on the night's clock");
    assert.ok(item.hours?.filter((r) => r.day === 1).every((r) => r.close === "02:30"));
  }
});

test("a Foursquare-only Atlanta bar with a 3 am close is capped at 2:30 am too (region GA)", async () => {
  const parlor = place("Parlor", [COCKTAIL], { lat: 33.7488, lng: -84.4015, region: "GA", hours: every("1700", "+0300"), popularity: 0.9 });
  const body = await leadsHarness([parlor], ATL_TUE_0015).ask("lat=33.75&lng=-84.40&kind=drinks&daypart=late&start=22:15&tz=America%2FNew_York");
  assert.equal(byName(body, "Parlor")?.openUntil, 255, "10:15 pm to 2:30 am");
});

// ---------------------------------------------------------------------------------------------
// 6. Junk (issue #9)

test("junk: a letter repeated 4+ times and event-rental rooms drop; real names survive", async () => {
  for (const name of ["Savanssssss Hood", "Barrrrr", "Event Loft at Underground", "The Event Space ATL", "Events Hall Midtown", "Grand Banquet Hall", "Skyline Venue Rental"]) {
    assert.ok(matchesJunkName(name), name);
  }
  for (const name of ["Brrr Ice Cream", "The Event Horizon", "Eventide Oyster Co", "Hall of Fame Bar", "Room 4 Dessert", "Mississippi Mudd", "Assembly Hall", "Sister Louisa's Church", "Utopia"]) {
    assert.ok(!matchesJunkName(name), name);
  }
  const junk = place("Savanssssss Hood", [BAR], { lat: 33.7550, lng: -84.3900, popularity: 0.9 });
  const loft = place("Event Loft at Underground", [BAR], { lat: 33.7520, lng: -84.3910, popularity: 0.9 });
  const real = place("Kimball House", [NEW_AMERICAN, COCKTAIL], { lat: 33.7745, lng: -84.2963, popularity: 0.95 });
  const body = await leadsHarness([junk, loft, real], ATL_TUE_0015).ask("lat=33.75&lng=-84.39&kind=drinks&daypart=evening&start=19:00&tz=America%2FNew_York");
  assert.deepEqual(body.items.map((i) => i.name), ["Kimball House"]);
});

test("social-only URLs: Facebook and Instagram pages are social, a venue's own site isn't", () => {
  assert.ok(isSocialUrl("https://www.facebook.com/mediatainment"));
  assert.ok(isSocialUrl("m.facebook.com/pages/x"));
  assert.ok(isSocialUrl("https://instagram.com/somewhere"));
  assert.ok(!isSocialUrl("https://mediatainment.com"));
  assert.ok(!isSocialUrl("https://notfacebook.com"));
  assert.ok(hasOnlySocialUrls(["https://www.facebook.com/mediatainment"]));
  assert.ok(hasOnlySocialUrls(["https://www.facebook.com/a", "https://www.instagram.com/a"]));
  assert.ok(!hasOnlySocialUrls(["https://www.facebook.com/a", "https://venue.com"]));
  assert.ok(!hasOnlySocialUrls([]), "no URL at all isn't 'only social'");
  assert.ok(!hasOnlySocialUrls([null, ""]));
});

// ---------------------------------------------------------------------------------------------
// /verify

function verifyHarness(results: Place[], now: number) {
  const fetch: FetchLike = async () => new Response(JSON.stringify({ results }), { status: 200 });
  const deps = { fetch, env: { FOURSQUARE_API_KEY: KEY }, cache: new SupplyCache<VerifyOutcome>(), limiter: new RateLimiter(), log: () => {}, overrides: OVERRIDES, now: () => now };
  return async (qs: string) => {
    const response = await handleVerifyRequest(new Request(`https://koinophobialabs.com/api/its-a-date/verify?${qs}`, { headers: ip }), deps);
    return { status: response.status, body: (await response.json()) as VerifyResult };
  };
}

test("/verify: Mediatainment (culture, Facebook page only) drops; a bar with a Facebook page doesn't", async () => {
  const fb = encodeURIComponent("https://www.facebook.com/mediatainment");
  // A one-word name with no dining category is never matched (no_match, so it can't lead either).
  const oneWord = await verifyHarness([place("Mediatainment", [ARTS], { lat: 41.8800, lng: -87.6300 })], BOS_MON_2345)(`name=Mediatainment&lat=41.88&lng=-87.63&url=${fb}`);
  assert.equal(oneWord.body.match, false);
  assert.notEqual(oneWord.body.dateWorthy, "keep");
  const media = place("Mediatainment Live", [ARTS], { lat: 41.8800, lng: -87.6300 });
  const ask = verifyHarness([media], BOS_MON_2345);
  const dropped = await ask(`name=Mediatainment%20Live&lat=41.88&lng=-87.63&url=${fb}`);
  assert.equal(dropped.body.dateWorthy, "drop");
  assert.equal(dropped.body.reason, "not_a_venue");
  const own = await ask(`name=Mediatainment%20Live&lat=41.88&lng=-87.63&url=${encodeURIComponent("https://mediatainment.example")}`);
  assert.notEqual(own.body.dateWorthy, "drop");
  const none = await ask("name=Mediatainment%20Live&lat=41.88&lng=-87.63");
  assert.notEqual(none.body.dateWorthy, "drop", "no url: unchanged (build 20)");
  const bar = verifyHarness([place("Pour Decisions", [BAR], { lat: 41.8800, lng: -87.6300 })], BOS_MON_2345);
  assert.notEqual((await bar(`name=Pour%20Decisions&lat=41.88&lng=-87.63&url=${fb}`)).body.dateWorthy, "drop");
});

test("/verify: override flags drop at any hour; with a late start an unverified match is unverified_late", async () => {
  const seven = verifyHarness([place("Seven Grand", [COCKTAIL], { lat: 30.2672, lng: -97.7400 })], ATX_MON_2334);
  const flagged = await seven("name=Seven%20Grand&lat=30.2672&lng=-97.74");
  assert.equal(flagged.body.dateWorthy, "drop");
  assert.equal(flagged.body.reason, "not_a_venue");
  assert.equal(flagged.body.hoursVerified, undefined, "without a start the answer is build 20's shape");

  const cheersAsk = verifyHarness([place("Cheers Beacon Hill", [AMERICAN, PUB], { lat: 42.3559, lng: -71.0710 })], BOS_MON_2345);
  const late = await cheersAsk("name=Cheers%20Beacon%20Hill&lat=42.3559&lng=-71.071&start=23:45&tz=America%2FNew_York");
  assert.equal(late.body.dateWorthy, "drop");
  assert.equal(late.body.reason, "unverified_late");
  assert.equal(late.body.hoursVerified, false);
  const early = await cheersAsk("name=Cheers%20Beacon%20Hill&lat=42.3559&lng=-71.071&start=22:15&tz=America%2FNew_York");
  assert.notEqual(early.body.dateWorthy, "drop", "10:15 pm: unchanged");
  const plain = await cheersAsk("name=Cheers%20Beacon%20Hill&lat=42.3559&lng=-71.071");
  assert.equal(plain.body.hoursVerified, undefined);
  assert.notEqual(plain.body.dateWorthy, "drop");

  const curleyAsk = verifyHarness([place("jm Curley", [NEW_AMERICAN, BAR], { lat: 42.3547, lng: -71.0622 })], BOS_MON_2345);
  const verified = await curleyAsk("name=jm%20Curley&lat=42.3547&lng=-71.0622&start=23:45&tz=America%2FNew_York");
  assert.equal(verified.body.hoursVerified, true);
  assert.notEqual(verified.body.dateWorthy, "drop");
  assert.equal((await curleyAsk("name=jm%20Curley&lat=42.3547&lng=-71.0622&start=23:45")).status, 400, "start needs tz");
});

// ---------------------------------------------------------------------------------------------
// /supply

function supplyHarness(results: Place[], now: number) {
  const fetch: FetchLike = async (input) => {
    if (!input.includes("foursquare")) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ results }), { status: 200 });
  };
  const logs: string[] = [];
  const deps = {
    fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => now, cache: new SupplyCache<SupplyResponse>(() => now), limiter: new RateLimiter(),
    log: (line: string) => logs.push(line), overrides: OVERRIDES,
  };
  return async (qs: string) => {
    const response = await handleSupplyRequest(new Request(`https://koinophobialabs.com/api/its-a-date/supply?from=2026-11-30&to=2026-12-01&kinds=drinks&${qs}`, { headers: ip }), deps);
    assert.equal(response.status, 200, qs);
    return ((await response.json()) as SupplyResponse).items.map((i) => i.name).sort();
  };
}

test("/supply: Seven Grand drops at any hour; with a late start only verified venues stay (build 20 sends no start)", async () => {
  const ask = supplyHarness([
    place("Cheers Beacon Hill", [PUB, BAR], { lat: 42.3559, lng: -71.0710 }),
    place("jm Curley", [NEW_AMERICAN, BAR], { lat: 42.3547, lng: -71.0622 }),
    place("Seven Grand", [COCKTAIL], { lat: 30.2672, lng: -97.7400 }),
  ], BOS_MON_2345);
  assert.deepEqual(await ask("lat=42.36&lng=-71.06"), ["Cheers Beacon Hill", "jm Curley"]);
  assert.deepEqual(await ask("lat=42.36&lng=-71.06&start=22:15&tz=America%2FNew_York"), ["Cheers Beacon Hill", "jm Curley"]);
  assert.deepEqual(await ask("lat=42.36&lng=-71.06&start=23:45&tz=America%2FNew_York"), ["jm Curley"]);
});

test("late params: start needs tz, both must be valid, and neither is fine", () => {
  assert.deepEqual(parseLateParams(new URLSearchParams("")), { ok: true, start: null, tz: null });
  assert.deepEqual(parseLateParams(new URLSearchParams("start=23:45&tz=America/New_York")), { ok: true, start: "23:45", tz: "America/New_York" });
  assert.equal(parseLateParams(new URLSearchParams("start=23:45")).ok, false);
  assert.equal(parseLateParams(new URLSearchParams("start=25:00&tz=America/New_York")).ok, false);
  assert.equal(parseLateParams(new URLSearchParams("start=23:45&tz=Mars/Base")).ok, false);
});

test("the real overrides (v2): status and membersOnly are read, Greenwich Hotel and Mercury are members-only", () => {
  const copy = JSON.parse(fs.readFileSync(path.join(LIB, "hours-overrides.json"), "utf8"));
  assert.ok(copy.version >= 2);
  // An entry without coordinates can't be matched (the loader skips it), so only located ones are checked.
  const places = (copy.places as { name: string; lat: unknown; lng: unknown; status?: string; membersOnly?: boolean }[])
    .filter((p): p is { name: string; lat: number; lng: number; status?: string; membersOnly?: boolean } => typeof p.lat === "number" && typeof p.lng === "number");
  const members = places.filter((p) => p.membersOnly === true);
  const closed = places.filter((p) => p.status === "permanently_closed");
  assert.ok(members.some((p) => p.name === "Mercury @ MachineWerks") && members.some((p) => p.name === "Greenwich Hotel"));
  for (const p of members) assert.equal(blockOf(sharedHoursOverrides.find(p.name, p.lat, p.lng)), "members_only", p.name);
  assert.ok(closed.length > 0);
  for (const p of closed) assert.equal(blockOf(sharedHoursOverrides.find(p.name, p.lat, p.lng)), "permanently_closed", p.name);
});
