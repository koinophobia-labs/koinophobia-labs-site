// It's a Date build 16, site part of A1 and A4 (date-planner playtest/FIXES-BUILD-16.md): opening
// hours on /leads (Foursquare Premium `hours`, only for a start from 9:30 pm, never cached), the
// start-time drops, the unknown-hours rule after 10:30 pm, the v8 daytime name rule, the Premium
// cost guard, and (WO-0366) that no Foursquare field is cached anywhere on the server.
// Build 21 (WO-0370): from a 22:30 start only verified (researched override) hours stay, so these
// Foursquare-only fixtures are checked before 22:30, and after it they must all drop (unverified_late).
// Fixtures use the documented hours shape (see each file's _about); the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import type { PhotoOutcome } from "../lib/its-a-date-supply/commons";
import { DATE_WORTHY_VERSION, FSQ } from "../lib/its-a-date-supply/date-worthy";
import { isDaytimeOnly, matchesDaytimeName } from "../lib/its-a-date-supply/daypart";
import {
  DEFAULT_PREMIUM_DAILY_CAP, HOURS_TTL_MS, HoursCache, PremiumMeter, isHoursStart, isLateStart, minutesOpenAfter, parseFoursquareHours,
  resolveStart, weekRanges,
} from "../lib/its-a-date-supply/hours";
import { LEADS_FIELDS, LEADS_HOURS_FIELDS, handleLeadsRequest, parseLeadsQuery, type LeadsResponse } from "../lib/its-a-date-supply/leads";
import { createPhotoService, photoKey } from "../lib/its-a-date-supply/photo";
import { handleSupplyRequest } from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyResponse } from "../lib/its-a-date-supply/types";
import { handleVerifyRequest, type VerifyOutcome } from "../lib/its-a-date-supply/verify";

const FIXTURES = path.join(__dirname, "fixtures", "its-a-date-hours");
const read = (file: string) => fs.readFileSync(path.join(FIXTURES, file), "utf8");
const KEY = "fsq-test-key";
const ip = { "x-real-ip": "203.0.113.16" };

/** 12:01 am ET, Monday 2026-11-30 (Sunday night in the playtest). */
const NYC_0001 = Date.parse("2026-11-30T05:01:00Z");
/** 10:55 pm ET, Sunday 2026-11-29. */
const NYC_2255 = Date.parse("2026-11-30T03:55:00Z");
/** 10:20 pm MT, Sunday 2026-11-29 (PLAYTEST-BUILD15 H2). */
const DEN_2220 = Date.parse("2026-11-30T05:20:00Z");
/** 7:00 pm MT, Sunday 2026-11-29. */
const DEN_1900 = Date.parse("2026-11-30T02:00:00Z");
/** 9:00 pm MT, Monday 2026-11-30 (Osteria Marco closes at 10 pm on Mondays). */
const DEN_MON_2100 = Date.parse("2026-12-01T04:00:00Z");
/** 9:00 pm MT, Friday 2026-12-04 (it closes at 11 pm on Fridays). */
const DEN_FRI_2100 = Date.parse("2026-12-05T04:00:00Z");

const NYC = "lat=40.70&lng=-74.01";
const NY_TZ = "tz=America%2FNew_York";
const DEN = "lat=39.75&lng=-105.00&kind=dinner";
const DEN_TZ = "tz=America%2FDenver";

function harness(file: string, opts: { now: number; env?: Record<string, string>; hoursCache?: HoursCache; meter?: PremiumMeter }) {
  const calls: URL[] = [];
  const logs: string[] = [];
  let now = opts.now;
  const fetch: FetchLike = async (input) => {
    calls.push(new URL(input));
    return new Response(read(file), { status: 200 });
  };
  const deps = {
    fetch,
    env: opts.env ?? { FOURSQUARE_API_KEY: KEY },
    now: () => now,
    cache: new SupplyCache<LeadsResponse>(() => now),
    limiter: new RateLimiter(),
    log: (line: string) => logs.push(line),
    hoursCache: opts.hoursCache ?? new HoursCache(() => now),
    meter: opts.meter ?? new PremiumMeter(() => now),
  };
  const ask = async (qs: string) => {
    const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${qs}`, { headers: ip }), deps);
    assert.equal(response.status, 200, qs);
    return { response, body: (await response.json()) as LeadsResponse };
  };
  const premium = () => calls.filter((c) => c.searchParams.get("fields") === LEADS_HOURS_FIELDS).length;
  return { ask, calls, logs, deps, premium, setNow: (ms: number) => { now = ms; } };
}
const names = (body: LeadsResponse) => body.items.map((item) => item.name);
const item = (body: LeadsResponse, name: string) => body.items.find((i) => i.name === name);

// ---------------------------------------------------------------------------------------------
// Parsing hours

test("hours: the documented regular rows become weekly intervals in local time", () => {
  const hours = parseFoursquareHours({
    display: "Mon 5:00 PM-2:00 AM; Sun 3:00 PM-9:00 PM", is_local_holiday: false, open_now: false,
    regular: [
      { day: 7, open: "1500", close: "2100" },
      { day: 1, open: "1700", close: "+0200" },
      { day: 2, open: "1700", close: "0200" },
      { day: 9, open: "1000", close: "1100" },
      { day: 3, open: "late", close: "1100" },
    ],
  });
  assert.deepEqual(hours, [
    { day: 1, open: "17:00", close: "02:00", nextDay: true },
    { day: 2, open: "17:00", close: "02:00", nextDay: true },
    { day: 7, open: "15:00", close: "21:00", nextDay: false },
  ], "bad rows are skipped, a close after midnight is the next day either way");
  assert.equal(parseFoursquareHours(undefined), null);
  assert.equal(parseFoursquareHours({ display: "", regular: [] }), null);
  assert.equal(parseFoursquareHours({ regular: [{ day: 1, open: "x", close: "y" }] }), null);
});

test("hours: openUntil follows intervals across midnight and the week's end, capped at a day", () => {
  const sun = parseFoursquareHours({ regular: [{ day: 7, open: "1600", close: "+0200" }] })!;
  const monday0001 = 1;
  assert.equal(minutesOpenAfter(sun, monday0001), 119, "Sunday 4 pm to Monday 2 am wraps the week");
  assert.equal(minutesOpenAfter(sun, 6 * 1440 + 23 * 60), 180);
  assert.equal(minutesOpenAfter(sun, 3 * 60), 0, "closed at 3 am Monday");
  const allDay = parseFoursquareHours({ regular: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: "0000", close: "0000" })) })!;
  assert.deepEqual(weekRanges(allDay)[0], [0, 1440]);
  assert.equal(minutesOpenAfter(allDay, 6 * 1440 + 23 * 60 + 59), 1440, "24/7 reports a full day");
  const split = parseFoursquareHours({ regular: [{ day: 5, open: "1700", close: "2400" }, { day: 6, open: "0000", close: "0130" }] })!;
  assert.equal(minutesOpenAfter(split, 4 * 1440 + 23 * 60), 150, "back-to-back rows join");
});

test("hours: the start resolves in the place's time zone; hours from 9:30 pm, late from 10:30 pm, to 5 am", () => {
  assert.deepEqual(resolveStart("00:01", "America/New_York", NYC_0001), { weekMinute: 1, dayMinute: 1, isoDay: 1 });
  assert.equal(resolveStart("00:30", "America/New_York", NYC_2255).isoDay, 1, "a 12:30 am start at 10:55 pm Sunday is Monday");
  assert.equal(resolveStart("23:00", "America/New_York", NYC_2255).isoDay, 7);
  assert.equal(resolveStart("22:45", "America/Denver", DEN_2220).weekMinute, 6 * 1440 + 22 * 60 + 45);
  assert.ok(isLateStart(22 * 60 + 30) && isLateStart(1) && !isLateStart(22 * 60 + 29) && !isLateStart(5 * 60));
  assert.ok(isHoursStart(21 * 60 + 30) && isHoursStart(4 * 60 + 59) && !isHoursStart(21 * 60 + 29) && !isHoursStart(5 * 60));
});

// ---------------------------------------------------------------------------------------------
// /leads with hours

test("Delmonico's (Sunday close 9 pm) drops at 12:01 am; the bar open until 2 am stays at 9:45 pm and drops unverified at 12:01 am", async () => {
  const h = harness("nyc-late-dinner.json", { now: NYC_0001 });
  const { body, response } = await h.ask(`${NYC}&kind=dinner&daypart=late&start=00:01&${NY_TZ}`);
  assert.deepEqual(names(body), [], "build 21: Foursquare hours alone never lead after 10:30 pm");
  const served = () => h.logs.map((l) => JSON.parse(l)).filter((l) => l.event === "served").at(-1).dropped;
  assert.deepEqual(served(), { closed: 1, closing_soon: 0, unknown_late: 1, weak_late: 0, unverified_late: 2 }, "Delmonico's closed; Night Owl and Bar Sardinia unverified");
  assert.equal(body.start, "00:01");
  assert.equal(body.tz, "America/New_York");
  assert.equal(response.headers.get("cache-control"), "no-store", "Foursquare places are never kept at the edge (WO-0366)");
  assert.equal(h.calls.length, 1, "one search: the Premium one, in place of the Pro search");
  assert.equal(h.premium(), 1);
  // Monday 9:45 pm (before 10:30 pm): Foursquare's hours still count.
  const early = (await h.ask(`${NYC}&kind=dinner&daypart=late&start=21:45&${NY_TZ}`)).body;
  assert.ok(!names(early).includes("Delmonico's"), "closes at 10 pm: 15 minutes is too close");
  assert.equal(item(early, "Night Owl Tavern")?.openUntil, 255);
  assert.equal(item(early, "Night Owl Tavern")?.hoursUnknown, false);
  assert.equal(item(early, "Night Owl Tavern")?.hoursVerified, false);
  assert.deepEqual(item(early, "Night Owl Tavern")?.hours?.[0], { day: 1, open: "16:00", close: "02:00", nextDay: true });
});

test("unknown hours after 10:30 pm: a plain restaurant drops as unknown_late, and build 21 drops the late-friendly one too", async () => {
  const h = harness("nyc-late-dinner.json", { now: NYC_2255 });
  const { body } = await h.ask(`${NYC}&kind=dinner&daypart=late&start=23:00&${NY_TZ}`);
  assert.deepEqual(names(body), []);
  const dropped = h.logs.map((l) => JSON.parse(l)).filter((l) => l.event === "served").at(-1).dropped;
  assert.equal(dropped.closed, 1, "Delmonico's: closed at 11 pm on Sunday too");
  assert.equal(dropped.unknown_late, 1, "Corner Trattoria");
  assert.equal(dropped.unverified_late, 2, "Night Owl (Foursquare hours) and Bar Sardinia (unknown)");
  // 10:15 pm: before the verified-only rule, the late-friendly place with unknown hours stays flagged.
  const early = (await h.ask(`${NYC}&kind=dinner&daypart=late&start=22:15&${NY_TZ}`)).body;
  assert.equal(item(early, "Bar Sardinia")?.hoursUnknown, true);
  assert.equal(item(early, "Bar Sardinia")?.openUntil, null);
  assert.equal(item(early, "Bar Sardinia")?.hours, null);
  assert.equal(item(early, "Bar Sardinia")?.hoursVerified, false);
});

test("unknown hours at 10:15 pm: a bar stays, and a bar open until 2 am reports 225 minutes; at 11 pm both are unverified", async () => {
  const h = harness("nyc-late-drinks.json", { now: NYC_2255 });
  const { body } = await h.ask(`${NYC}&kind=drinks&daypart=late&start=22:15&${NY_TZ}`);
  assert.deepEqual(names(body), ["The Late Pour", "Quiet Glass"]);
  assert.equal(item(body, "The Late Pour")?.openUntil, 225);
  assert.equal(item(body, "Quiet Glass")?.hoursUnknown, true);
  const late = (await h.ask(`${NYC}&kind=drinks&daypart=late&start=23:00&${NY_TZ}`)).body;
  assert.deepEqual(names(late), [], "build 21: verified hours only from 10:30 pm");
});

test("Osteria Marco: closed at 10:45 pm Sunday (9 pm close), closing within the hour at 9:30 pm Monday, kept at 9:30 pm Friday", async () => {
  const sunday = harness("denver-osteria-marco.json", { now: DEN_2220 });
  assert.deepEqual(names((await sunday.ask(`${DEN}&daypart=late&start=22:45&${DEN_TZ}`)).body), []);
  const monday = harness("denver-osteria-marco.json", { now: DEN_MON_2100 });
  assert.deepEqual(names((await monday.ask(`${DEN}&daypart=evening&start=21:30&${DEN_TZ}`)).body), []);
  const served = monday.logs.map((l) => JSON.parse(l)).filter((l) => l.event === "served");
  assert.deepEqual(served[0].dropped, { closed: 0, closing_soon: 1, unknown_late: 0, weak_late: 0, unverified_late: 0 });
  const friday = (await harness("denver-osteria-marco.json", { now: DEN_FRI_2100 }).ask(`${DEN}&daypart=evening&start=21:30&${DEN_TZ}`)).body;
  assert.equal(item(friday, "Osteria Marco")?.openUntil, 90);
});

test("before 9:30 pm no hours are fetched and unknown hours are fine; without a start, none either", async () => {
  const h = harness("denver-osteria-marco.json", { now: DEN_1900 });
  for (const qs of [`${DEN}&daypart=evening&start=20:15&${DEN_TZ}`, `${DEN}&daypart=evening&start=21:29&${DEN_TZ}`, `${DEN}&daypart=late`]) {
    const { body, response } = await h.ask(qs);
    assert.deepEqual(names(body), ["Osteria Marco"], qs);
    assert.equal(item(body, "Osteria Marco")?.hours, null, qs);
    assert.equal(item(body, "Osteria Marco")?.hoursUnknown, true, qs);
    assert.equal(item(body, "Osteria Marco")?.openUntil, null, qs);
    assert.equal(response.headers.get("cache-control"), "no-store", qs);
  }
  assert.equal(h.premium(), 0);
});

test("start and tz are checked", () => {
  for (const qs of ["start=24:00&tz=America/Denver", "start=7pm&tz=America/Denver", "start=19:00", "start=19:00&tz=Mars/Base", "tz=../../etc"]) {
    assert.equal(parseLeadsQuery(new URLSearchParams(`${DEN}&${qs}`)).ok, false, qs);
  }
  const ok = parseLeadsQuery(new URLSearchParams(`${DEN}&daypart=late&start=23:15&tz=America/Denver`));
  assert.ok(ok.ok && ok.query.start === "23:15" && ok.query.tz === "America/Denver");
});

// ---------------------------------------------------------------------------------------------
// v8: daytime names

test("v8: Atlanta Breakfast Club (American Restaurant only) drops for evening and late, stays for morning", async () => {
  assert.ok(DATE_WORTHY_VERSION >= 8);
  for (const daypart of ["evening", "late"]) {
    const { body } = await harness("atlanta-breakfast-club.json", { now: NYC_2255 }).ask(`lat=33.76&lng=-84.39&kind=dinner&daypart=${daypart}`);
    assert.deepEqual(names(body), ["South City Kitchen Midtown"], daypart);
  }
  const morning = await harness("atlanta-breakfast-club.json", { now: NYC_2255 }).ask("lat=33.76&lng=-84.39&kind=dinner&daypart=morning");
  assert.ok(names(morning.body).includes("Atlanta Breakfast Club"));
});

test("v8: the name rule covers breakfast club, pancake, waffle, brunch, bagel and donut", () => {
  const american = [{ id: FSQ.american, name: "American Restaurant" }];
  for (const name of ["Atlanta Breakfast Club", "The Original Pancake House", "Waffle Window", "Brunch & Co", "Bagel Bistro", "Donut Bar Kitchen", "Doughnut Plant"]) {
    assert.ok(matchesDaytimeName(name), name);
    assert.ok(isDaytimeOnly(name, american), name);
  }
  assert.ok(!isDaytimeOnly("Bagel & Bourbon", [...american, { id: FSQ.bar, name: "Bar" }]), "a bar still rescues it");
  assert.ok(!isDaytimeOnly("24 Hour Pancake House", american), "a 24-hour name is not daytime");
  assert.ok(!matchesDaytimeName("Club Brunchetti") && !matchesDaytimeName("Gibsons Bar & Steakhouse"));
});

// ---------------------------------------------------------------------------------------------
// Cost guard

test("cost guard: morning and afternoon never request hours, even with a late start; no daypart doesn't either", async () => {
  const h = harness("denver-osteria-marco.json", { now: DEN_2220 });
  for (const qs of [`${DEN}&daypart=morning`, `${DEN}&daypart=afternoon&start=21:45&${DEN_TZ}`, DEN]) {
    const { body } = await h.ask(qs);
    assert.equal(body.items[0]?.hours, null, qs);
    assert.equal(body.items[0]?.hoursUnknown, true, qs);
  }
  assert.equal(h.premium(), 0);
  assert.ok(h.calls.every((c) => c.searchParams.get("fields") === LEADS_FIELDS));
});

test("cost guard: every Premium call is counted and logged, with nothing cached between requests", async () => {
  assert.equal(HOURS_TTL_MS, 0, "hours aren't cached until Foursquare allows it");
  assert.equal(DEFAULT_PREMIUM_DAILY_CAP, 300);
  const now = DEN_2220;
  const hoursCache = new HoursCache(() => now);
  const meter = new PremiumMeter(() => now);
  const a = harness("denver-osteria-marco.json", { now, hoursCache, meter });
  await a.ask(`${DEN}&daypart=late&start=22:45&${DEN_TZ}`);
  await a.ask(`${DEN}&daypart=late&start=22:45&${DEN_TZ}`);
  assert.equal(a.premium(), 2, "no cache: each timed late request is one Premium call");
  assert.equal(a.calls.length, 2, "and no Pro call alongside it");
  assert.equal(meter.total, 2);
  assert.equal(hoursCache.size, 0, "the hours cache stays empty");
  const logged = a.logs.map((l) => JSON.parse(l)).filter((l) => l.event === "premium_call");
  assert.deepEqual(logged.at(-1), { scope: "its-a-date-leads", event: "premium_call", field: "hours", today: 2, total: 2 });
  for (const line of a.logs) assert.ok(!/39\.7|105\.0|Osteria/.test(line), "logs carry no coordinates or names");
});

test("cost guard: over the daily cap, the Pro search runs and places report hoursUnknown", async () => {
  const h = harness("nyc-late-drinks.json", { now: NYC_2255, env: { FOURSQUARE_API_KEY: KEY, FOURSQUARE_PREMIUM_DAILY_CAP: "0" } });
  const { body } = await h.ask(`${NYC}&kind=drinks&daypart=late&start=23:00&${NY_TZ}`);
  assert.equal(h.premium(), 0);
  assert.equal(h.calls.length, 1);
  assert.ok(body.items.every((i) => i.hoursUnknown), "bars stay with unknown hours");
  assert.ok(h.logs.some((l) => JSON.parse(l).event === "premium_capped"));
});

test("a failed Premium search falls back to the Pro search and serves the pool with unknown hours", async () => {
  const calls: URL[] = [];
  const fetch: FetchLike = async (input) => {
    calls.push(new URL(input));
    return calls.length === 1 ? new Response("{}", { status: 500 }) : new Response(read("nyc-late-drinks.json"), { status: 200 });
  };
  const logs: string[] = [];
  const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${NYC}&kind=drinks&daypart=late&start=22:15&${NY_TZ}`, { headers: ip }), {
    fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NYC_2255, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: (l) => logs.push(l),
  });
  const body = (await response.json()) as LeadsResponse;
  assert.equal(body.source, "ok");
  assert.deepEqual(names(body), ["The Late Pour", "Quiet Glass"]);
  assert.ok(body.items.every((i) => i.hoursUnknown));
  assert.deepEqual(calls.map((c) => c.searchParams.get("fields")), [LEADS_HOURS_FIELDS, LEADS_FIELDS]);
  assert.ok(logs.some((l) => JSON.parse(l).event === "premium_failed"));
});

// ---------------------------------------------------------------------------------------------
// WO-0366: Foursquare's Usage Guidelines allow a self-service account to cache only ids

/** Foursquare values from the fixtures that must never sit in a server cache. */
const FSQ_VALUES = ["Osteria Marco", "The Late Pour", "Quiet Glass", "Elliott's Oyster House", "Seafood Restaurant", "Italian Restaurant", "Cocktail Bar", "LoDo", "Financial District"];

function assertNoFoursquareFields(label: string, stored: unknown) {
  const text = JSON.stringify(stored);
  for (const value of FSQ_VALUES) assert.ok(!text.includes(value), `${label} holds "${value}"`);
  for (const field of ["\"categories\":[\"", "\"hours\":[", "\"latitude\"", "\"lat\":"]) assert.ok(!text.includes(field), `${label} holds ${field}`);
}

test("no Foursquare field is cached: /leads, hours, /verify, supply and photo keys", async () => {
  // /leads: a plain pool, a Premium pool with hours, and a drinks pool.
  const leadsCache = new SupplyCache<LeadsResponse>();
  const hoursCache = new HoursCache();
  for (const [file, qs, now] of [
    ["denver-osteria-marco.json", `${DEN}&daypart=evening`, DEN_1900],
    ["denver-osteria-marco.json", `${DEN}&daypart=evening&start=21:30&${DEN_TZ}`, DEN_FRI_2100],
    ["nyc-late-drinks.json", `${NYC}&kind=drinks&daypart=late&start=22:15&${NY_TZ}`, NYC_2255],
  ] as const) {
    const fetch: FetchLike = async () => new Response(read(file), { status: 200 });
    const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${qs}`, { headers: ip }), {
      fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => now, cache: leadsCache, limiter: new RateLimiter(), log: () => {}, hoursCache, meter: new PremiumMeter(() => now),
    });
    assert.equal(response.headers.get("cache-control"), "no-store", qs);
    assert.ok(((await response.json()) as LeadsResponse).items.length > 0, qs);
  }
  assert.equal(leadsCache.size, 0, "no /leads pool is stored");
  assert.equal(hoursCache.size, 0, "no hours are stored");

  // /verify: a match is not stored; a no-match (our own answer, no Foursquare fields) is.
  const verifyCache = new SupplyCache<VerifyOutcome>();
  const verifyFixture = fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-verify", "elliotts-oyster-house.json"), "utf8");
  const verify = await handleVerifyRequest(new Request("https://koinophobialabs.com/api/its-a-date/verify?name=Elliotts%20Oyster%20House&lat=47.6062&lng=-122.3421", { headers: ip }), {
    fetch: async () => new Response(verifyFixture, { status: 200 }), env: { FOURSQUARE_API_KEY: KEY }, cache: verifyCache, limiter: new RateLimiter(), log: () => {},
  });
  assert.equal(((await verify.json()) as { match: boolean }).match, true);
  assert.equal(verify.headers.get("cache-control"), "no-store");
  assert.equal(verifyCache.size, 0, "a match is not stored");

  // Supply: events are cached, Foursquare venues are not; the photo cache keys them by id only.
  const supplyCache = new SupplyCache<SupplyResponse>();
  const photoCache = new SupplyCache<PhotoOutcome>();
  const deferred: (() => Promise<unknown>)[] = [];
  const supplyFetch: FetchLike = async (input) => {
    const host = new URL(input).hostname;
    if (host.includes("foursquare")) return new Response(fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-supply", "foursquare-search.json"), "utf8"), { status: 200 });
    if (host.includes("wikimedia")) return Response.json({ batchcomplete: true, query: { geosearch: [] } });
    return Response.json({});
  };
  const supply = await handleSupplyRequest(new Request("https://koinophobialabs.com/api/its-a-date/supply?lat=41.88&lng=-87.63&from=2026-12-04&to=2026-12-06&kinds=drinks", { headers: ip }), {
    fetch: supplyFetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NYC_2255, cache: supplyCache, limiter: new RateLimiter(), log: () => {},
    photos: createPhotoService({ fetch: supplyFetch, cache: photoCache }), defer: (task) => { deferred.push(task); },
  });
  const supplyBody = (await supply.json()) as SupplyResponse;
  assert.ok(supplyBody.items.some((i) => i.src === "foursquare"));
  assert.equal(supply.headers.get("cache-control"), "no-store");
  for (const task of deferred) await task();
  for (const value of supplyCache.values()) assert.ok(value.items.every((i) => i.src !== "foursquare"), "supply stores no Foursquare venue");
  assertNoFoursquareFields("supply cache", supplyCache.values());
  assertNoFoursquareFields("photo cache", photoCache.values());
  assert.ok(photoCache.size > 0, "the photo fill ran and stored its answers");
  const venue = supplyBody.items.find((i) => i.src === "foursquare")!;
  const key = photoKey({ lat: venue.lat!, lng: venue.lng!, name: venue.name, kind: venue.kind, cacheId: venue.id });
  assert.equal(key, `id:${venue.id}|${venue.kind}`, "a Foursquare venue's photo is keyed by its id only");
  assert.ok(!key.includes(venue.name.toLowerCase()) && !key.includes(String(venue.lat)));
});

// ---------------------------------------------------------------------------------------------
// Production triage (2026-11-30): a Foursquare refusal is logged with its HTTP status and code

test("a Foursquare refusal logs the HTTP status and Foursquare's code, never the key", async () => {
  const SECRET = "FSQ3SECRETKEYabcdefghijklmnopqrstuvwxyz0123";
  for (const [status, body, code] of [
    [429, JSON.stringify({ message: "Rate limit exceeded. Quota for this key has been used." }), "Rate limit exceeded. Quota for this key has been used."],
    [401, JSON.stringify({ message: `Invalid request token ${SECRET}` }), "Invalid request token [redacted]"],
    [402, "Payment Required", "Payment Required"],
  ] as const) {
    const logs: string[] = [];
    const fetch: FetchLike = async () => new Response(body, { status });
    const leadsResponse = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${DEN}`, { headers: ip }), {
      fetch, env: { FOURSQUARE_API_KEY: SECRET }, now: () => DEN_1900, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: (l) => logs.push(l),
    });
    assert.equal(((await leadsResponse.json()) as LeadsResponse).source, "error");
    const served = logs.map((l) => JSON.parse(l)).find((l) => l.event === "served");
    assert.equal(served.httpStatus, status);
    assert.equal(served.providerCode, code);

    const supplyLogs: string[] = [];
    await handleSupplyRequest(new Request("https://koinophobialabs.com/api/its-a-date/supply?lat=41.88&lng=-87.63&from=2026-12-04&to=2026-12-06&kinds=drinks", { headers: ip }), {
      fetch, env: { FOURSQUARE_API_KEY: SECRET }, now: () => DEN_1900, cache: new SupplyCache<SupplyResponse>(), limiter: new RateLimiter(), log: (l) => supplyLogs.push(l),
    });
    const supplyServed = JSON.parse(supplyLogs.at(-1)!);
    assert.equal(supplyServed.sources.foursquare, "error");
    assert.deepEqual(supplyServed.foursquareError, { httpStatus: status, providerCode: code });

    const verifyLogs: string[] = [];
    await handleVerifyRequest(new Request("https://koinophobialabs.com/api/its-a-date/verify?name=Kumiko&lat=41.8851&lng=-87.6521", { headers: ip }), {
      fetch, env: { FOURSQUARE_API_KEY: SECRET }, cache: new SupplyCache<VerifyOutcome>(), limiter: new RateLimiter(), log: (l) => verifyLogs.push(l),
    });
    assert.equal(JSON.parse(verifyLogs.at(-1)!).httpStatus, status);
    for (const line of [...logs, ...supplyLogs, ...verifyLogs]) assert.ok(!line.includes(SECRET) && !line.includes("SECRETKEY"), "the key never reaches the logs");
  }
});
