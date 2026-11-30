// It's a Date build 16, site part of A1 and A4 (date-planner playtest/FIXES-BUILD-16.md): opening
// hours on /leads (Foursquare Premium `hours`, cached 7 days per place), the start-time drops, the
// unknown-hours rule after 10:30 pm, the v8 daytime name rule and the Premium cost guard.
// Fixtures use the documented hours shape (see each file's _about); the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import { DATE_WORTHY_VERSION, FSQ } from "../lib/its-a-date-supply/date-worthy";
import { isDaytimeOnly, matchesDaytimeName } from "../lib/its-a-date-supply/daypart";
import {
  HOURS_TTL_MS, HoursCache, PremiumMeter, isLateStart, minutesOpenAfter, parseFoursquareHours, resolveStart, weekRanges,
} from "../lib/its-a-date-supply/hours";
import { LEADS_FIELDS, LEADS_HOURS_FIELDS, handleLeadsRequest, parseLeadsQuery, type LeadsResponse } from "../lib/its-a-date-supply/leads";
import type { FetchLike } from "../lib/its-a-date-supply/types";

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

test("hours: the start resolves in the place's time zone; late means 10:30 pm to 5 am", () => {
  assert.deepEqual(resolveStart("00:01", "America/New_York", NYC_0001), { weekMinute: 1, dayMinute: 1, isoDay: 1 });
  assert.equal(resolveStart("00:30", "America/New_York", NYC_2255).isoDay, 1, "a 12:30 am start at 10:55 pm Sunday is Monday");
  assert.equal(resolveStart("23:00", "America/New_York", NYC_2255).isoDay, 7);
  assert.equal(resolveStart("22:45", "America/Denver", DEN_2220).weekMinute, 6 * 1440 + 22 * 60 + 45);
  assert.ok(isLateStart(22 * 60 + 30) && isLateStart(1) && !isLateStart(22 * 60 + 29) && !isLateStart(5 * 60));
});

// ---------------------------------------------------------------------------------------------
// /leads with hours

test("Delmonico's (Sunday close 9 pm) drops at 12:01 am; the bar open until 2 am stays", async () => {
  const h = harness("nyc-late-dinner.json", { now: NYC_0001 });
  const { body, response } = await h.ask(`${NYC}&kind=dinner&daypart=late&start=00:01&${NY_TZ}`);
  const got = names(body);
  assert.ok(!got.includes("Delmonico's"), got.join(", "));
  assert.equal(item(body, "Night Owl Tavern")?.openUntil, 119);
  assert.equal(item(body, "Night Owl Tavern")?.hoursUnknown, false);
  assert.deepEqual(item(body, "Night Owl Tavern")?.hours?.[0], { day: 1, open: "16:00", close: "02:00", nextDay: true });
  assert.equal(body.start, "00:01");
  assert.equal(body.tz, "America/New_York");
  assert.equal(response.headers.get("cache-control"), "s-maxage=300, stale-while-revalidate", "a timed answer is short-lived at the edge");
});

test("unknown hours after 10:30 pm: a plain restaurant drops, a late-friendly one stays flagged", async () => {
  const h = harness("nyc-late-dinner.json", { now: NYC_2255 });
  const { body } = await h.ask(`${NYC}&kind=dinner&daypart=late&start=23:00&${NY_TZ}`);
  const got = names(body);
  assert.ok(!got.includes("Corner Trattoria"), got.join(", "));
  assert.equal(item(body, "Bar Sardinia")?.hoursUnknown, true);
  assert.equal(item(body, "Bar Sardinia")?.openUntil, null);
  assert.equal(item(body, "Bar Sardinia")?.hours, null);
  assert.ok(!got.includes("Delmonico's"), "closed at 11 pm on Sunday too");
});

test("unknown hours at 11 pm: a bar stays, and a bar open until 2 am reports 180 minutes", async () => {
  const h = harness("nyc-late-drinks.json", { now: NYC_2255 });
  const { body } = await h.ask(`${NYC}&kind=drinks&daypart=late&start=23:00&${NY_TZ}`);
  assert.deepEqual(names(body), ["The Late Pour", "Quiet Glass"]);
  assert.equal(item(body, "The Late Pour")?.openUntil, 180);
  assert.equal(item(body, "Quiet Glass")?.hoursUnknown, true);
});

test("Osteria Marco (Sunday close 9 pm): closed at 10:45 pm, closing within the hour at 8:15 pm, kept at 7:30 pm", async () => {
  const late = await harness("denver-osteria-marco.json", { now: DEN_2220 }).ask(`${DEN}&daypart=late&start=22:45&${DEN_TZ}`);
  assert.deepEqual(names(late.body), []);
  const early = harness("denver-osteria-marco.json", { now: DEN_1900 });
  assert.deepEqual(names((await early.ask(`${DEN}&daypart=evening&start=20:15&${DEN_TZ}`)).body), []);
  const kept = (await early.ask(`${DEN}&daypart=evening&start=19:30&${DEN_TZ}`)).body;
  assert.equal(item(kept, "Osteria Marco")?.openUntil, 90);
  assert.equal(early.premium(), 1, "the second start reuses the cached pool and hours");
  const served = early.logs.map((l) => JSON.parse(l)).filter((l) => l.event === "served");
  assert.deepEqual(served[0].dropped, { closed: 0, closing_soon: 1, unknown_late: 0 });
});

test("without a start, evening items carry hours but nothing is dropped", async () => {
  const { body, response } = await harness("denver-osteria-marco.json", { now: DEN_2220 }).ask(`${DEN}&daypart=evening`);
  assert.deepEqual(names(body), ["Osteria Marco"]);
  assert.equal(item(body, "Osteria Marco")?.openUntil, null);
  assert.equal(item(body, "Osteria Marco")?.hours?.length, 7);
  assert.equal(body.start, null);
  assert.equal(response.headers.get("cache-control"), "s-maxage=21600, stale-while-revalidate");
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
  assert.equal(DATE_WORTHY_VERSION, 8);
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

test("cost guard: morning and afternoon never request hours; no daypart doesn't either", async () => {
  const h = harness("denver-osteria-marco.json", { now: DEN_1900 });
  for (const qs of [`${DEN}&daypart=morning`, `${DEN}&daypart=afternoon&start=13:00&${DEN_TZ}`, DEN]) {
    const { body } = await h.ask(qs);
    assert.equal(body.items[0]?.hours, null, qs);
    assert.equal(body.items[0]?.hoursUnknown, true, qs);
  }
  assert.equal(h.premium(), 0);
  assert.ok(h.calls.every((c) => c.searchParams.get("fields") === LEADS_FIELDS));
});

test("cost guard: Premium calls are counted and logged; hours are cached 7 days per place", async () => {
  let now = DEN_1900;
  const hoursCache = new HoursCache(() => now);
  const meter = new PremiumMeter(() => now);
  const a = harness("denver-osteria-marco.json", { now, hoursCache, meter });
  await a.ask(`${DEN}&daypart=evening`);
  await a.ask(`${DEN}&daypart=late`);
  assert.equal(a.premium(), 1, "late reuses the hours evening fetched");
  assert.equal(meter.total, 1);
  const logged = a.logs.map((l) => JSON.parse(l)).filter((l) => l.event === "premium_call");
  assert.deepEqual(logged, [{ scope: "its-a-date-leads", event: "premium_call", field: "hours", today: 1, total: 1 }]);
  for (const line of a.logs) assert.ok(!/39\.7|105\.0|Osteria/.test(line), "logs carry no coordinates or names");
  // A new pool six days later still finds the hours; past seven days it pays again.
  now = DEN_1900 + 6 * 24 * 3600 * 1000;
  const b = harness("denver-osteria-marco.json", { now, hoursCache, meter });
  await b.ask(`${DEN}&daypart=evening`);
  assert.equal(b.premium(), 0);
  now = DEN_1900 + HOURS_TTL_MS + 1;
  const c = harness("denver-osteria-marco.json", { now, hoursCache, meter });
  await c.ask(`${DEN}&daypart=evening`);
  assert.equal(c.premium(), 1);
  assert.equal(meter.total, 2);
});

test("cost guard: over the daily cap, hours are skipped and places report hoursUnknown", async () => {
  const h = harness("nyc-late-drinks.json", { now: NYC_2255, env: { FOURSQUARE_API_KEY: KEY, FOURSQUARE_PREMIUM_DAILY_CAP: "0" } });
  const { body } = await h.ask(`${NYC}&kind=drinks&daypart=late&start=23:00&${NY_TZ}`);
  assert.equal(h.premium(), 0);
  assert.ok(body.items.every((i) => i.hoursUnknown), "bars stay with unknown hours");
  assert.ok(h.logs.some((l) => JSON.parse(l).event === "premium_capped"));
});

test("a failed Premium call leaves hours unknown and still serves the pool", async () => {
  let n = 0;
  const fetch: FetchLike = async () => (n++ === 0 ? new Response(read("nyc-late-drinks.json"), { status: 200 }) : new Response("{}", { status: 500 }));
  const logs: string[] = [];
  const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${NYC}&kind=drinks&daypart=evening`, { headers: ip }), {
    fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NYC_2255, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: (l) => logs.push(l),
  });
  const body = (await response.json()) as LeadsResponse;
  assert.equal(body.source, "ok");
  assert.deepEqual(names(body), ["The Late Pour", "Quiet Glass"]);
  assert.ok(body.items.every((i) => i.hoursUnknown));
  assert.ok(logs.some((l) => JSON.parse(l).event === "premium_failed"));
});
