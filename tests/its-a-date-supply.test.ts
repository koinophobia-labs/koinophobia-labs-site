import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { tagUrl } from "../lib/its-a-date-supply/affiliate";
import { RateLimiter, SupplyCache, FRESH_MS } from "../lib/its-a-date-supply/cache";
import { dedupeEvents, sameEvent } from "../lib/its-a-date-supply/dedupe";
import { FOURSQUARE_API_VERSION, FOURSQUARE_ATTR } from "../lib/its-a-date-supply/foursquare";
import { cellOf, parseSupplyQuery, round2 } from "../lib/its-a-date-supply/input";
import { SEATGEEK_ATTR } from "../lib/its-a-date-supply/seatgeek";
import { DEGRADED_CACHE_CONTROL, EDGE_CACHE_CONTROL, PROVIDER_TIMEOUT_MS, handleSupplyRequest, type SupplyDeps } from "../lib/its-a-date-supply/supply";
import { TICKETMASTER_ATTR, geohash } from "../lib/its-a-date-supply/ticketmaster";
import type { Env, FetchLike, SupplyItem, SupplyResponse } from "../lib/its-a-date-supply/types";

const FIXTURES = path.join(__dirname, "fixtures", "its-a-date-supply");
const fixture = (name: string) => fs.readFileSync(path.join(FIXTURES, name), "utf8");
const ALL_KEYS: Env = { TICKETMASTER_API_KEY: "tm-test-key", SEATGEEK_CLIENT_ID: "sg-test-id", FOURSQUARE_API_KEY: "fsq-test-key" };
const BASE = "https://koinophobialabs.com/api/its-a-date/supply";
const NOW = Date.parse("2026-12-04T15:00:00Z");

interface Call { url: URL; headers: Record<string, string> }

function recordedFetch(overrides: Partial<Record<"ticketmaster" | "seatgeek" | "foursquare", FetchLike>> = {}) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    calls.push({ url, headers: init?.headers ?? {} });
    const source = url.hostname.includes("ticketmaster") ? "ticketmaster" : url.hostname.includes("seatgeek") ? "seatgeek" : "foursquare";
    const override = overrides[source];
    if (override) return override(input, init);
    const body = { ticketmaster: "ticketmaster-events.json", seatgeek: "seatgeek-events.json", foursquare: "foursquare-search.json" }[source];
    return new Response(fixture(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

function deps(partial: Partial<SupplyDeps> = {}): SupplyDeps & { logs: string[] } {
  const logs: string[] = [];
  return {
    fetch: recordedFetch().fetch,
    env: ALL_KEYS,
    now: () => NOW,
    cache: new SupplyCache<SupplyResponse>(() => NOW),
    limiter: new RateLimiter(),
    log: (line) => logs.push(line),
    logs,
    ...partial,
  };
}

function req(query: string, ip = "203.0.113.7") {
  return new Request(`${BASE}?${query}`, { headers: { "x-real-ip": ip } });
}

async function body(response: Response) { return (await response.json()) as SupplyResponse & { error?: string }; }
const DEFAULT_QUERY = "lat=41.8781&lng=-87.6298&from=2026-12-04&to=2026-12-06";

test("rounds coordinates to 2 decimals and builds the cell", () => {
  assert.equal(round2(41.8781), 41.88);
  assert.equal(round2(-87.6298), -87.63);
  assert.equal(round2(-0.001), 0);
  assert.equal(cellOf(41.8781, -87.6298), "41.88,-87.63");
  assert.equal(cellOf(-0.001, 0.004), "0.00,0.00");
  const parsed = parseSupplyQuery(new URLSearchParams("lat=41.87654321&lng=-87.62999&from=2026-12-04&to=2026-12-04&kinds=Music, comedy,music"));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.query, { lat: 41.88, lng: -87.63, cell: "41.88,-87.63", from: "2026-12-04", to: "2026-12-04", kinds: ["comedy", "music"] });
});

test("rejects bad input with 400 and no provider calls", async () => {
  const bad = [
    "lng=-87.63&from=2026-12-04&to=2026-12-06",
    "lat=abc&lng=-87.63&from=2026-12-04&to=2026-12-06",
    "lat=1e3&lng=-87.63&from=2026-12-04&to=2026-12-06",
    "lat=91&lng=-87.63&from=2026-12-04&to=2026-12-06",
    "lat=41.88&lng=-181&from=2026-12-04&to=2026-12-06",
    "lat=41.88&lng=-87.63&from=12/04/2026&to=2026-12-06",
    "lat=41.88&lng=-87.63&from=2026-02-31&to=2026-03-02",
    "lat=41.88&lng=-87.63&from=2026-12-06&to=2026-12-04",
    "lat=41.88&lng=-87.63&from=2026-12-01&to=2026-12-16",
    "lat=41.88&lng=-87.63&from=2026-12-04&to=2026-12-06&kinds=music,raves",
  ];
  for (const query of bad) {
    const recorder = recordedFetch();
    const response = await handleSupplyRequest(req(query), deps({ fetch: recorder.fetch }));
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.ok((await body(response)).error, query);
    assert.equal(recorder.calls.length, 0, query);
  }
  const ok = await handleSupplyRequest(req("lat=41.88&lng=-87.63&from=2026-12-01&to=2026-12-15"), deps());
  assert.equal(ok.status, 200, "a 14-day range is allowed");
});

test("maps all three providers, dedupes SeatGeek against Ticketmaster and sets edge caching", async () => {
  const recorder = recordedFetch();
  const d = deps({ fetch: recorder.fetch });
  const response = await handleSupplyRequest(req(DEFAULT_QUERY), d);
  assert.equal(response.status, 200);
  // WO-0366: the answer carries Foursquare venues, so it is never kept at the edge.
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(EDGE_CACHE_CONTROL, "s-maxage=21600, stale-while-revalidate");
  const eventsOnly = await handleSupplyRequest(req(`${DEFAULT_QUERY}&kinds=music`), deps());
  assert.equal(eventsOnly.headers.get("cache-control"), EDGE_CACHE_CONTROL, "events only: the 6-hour edge cache");
  const data = await body(response);
  assert.equal(data.v, 1);
  assert.equal(data.cell, "41.88,-87.63");
  assert.equal(data.fetched, "2026-12-04T15:00:00Z");
  assert.deepEqual(data.sources, { ticketmaster: "ok", seatgeek: "ok", foursquare: "ok" });

  const ids = data.items.map((i) => i.id);
  // Cancelled TM show, the out-of-range TM game and SG game, and the SG copy of Lake Street Dive are gone.
  assert.deepEqual(ids, [
    "tm:G5vYZ9fixture2", "tm:G5vYZ9fixture1", "sg:7000002",
    "fsq:4b0586d0f964a5203f6b22e3", "fsq:5a1f00aa1234567890abcdef",
  ]);

  const lsd = data.items.find((i) => i.id === "tm:G5vYZ9fixture1") as SupplyItem;
  assert.deepEqual(lsd, {
    id: "tm:G5vYZ9fixture1", src: "ticketmaster", type: "event", name: "Lake Street Dive", kind: "music",
    venue: "The Riviera Theatre", area: "Chicago", lat: 41.9679, lng: -87.6578, start: "2026-12-05T20:00", end: null,
    price: { min: 45, max: 101, cur: "USD" }, img: "https://s1.ticketm.net/dam/a/fixture/lsd_RETINA_LANDSCAPE_16_9.jpg", imgCredit: null,
    url: "https://www.ticketmaster.com/lake-street-dive-chicago-illinois-12-05-2026/event/04006F00FIXTURE1", attr: TICKETMASTER_ATTR,
  });
  const revue = data.items.find((i) => i.id === "tm:G5vYZ9fixture2") as SupplyItem;
  assert.equal(revue.kind, "comedy");
  assert.equal(revue.price, null);
  assert.equal(revue.img, null);

  const laughs = data.items.find((i) => i.id === "sg:7000002") as SupplyItem;
  assert.deepEqual(laughs, {
    id: "sg:7000002", src: "seatgeek", type: "event", name: "Late Night Laughs", kind: "comedy", venue: "Zanies Comedy Club",
    area: "Chicago", lat: 41.9105, lng: -87.6347, start: "2026-12-06T21:30", end: null, price: null,
    img: "https://seatgeek.com/images/performers-landscape/late-night-laughs/huge.jpg", imgCredit: null,
    url: "https://seatgeek.com/late-night-laughs-tickets/chicago-illinois-zanies-2026-12-06-9-30-pm/comedy/7000002", attr: SEATGEEK_ATTR,
  });

  const cafe = data.items.find((i) => i.id === "fsq:5a1f00aa1234567890abcdef") as SupplyItem;
  assert.equal(cafe.type, "venue");
  assert.equal(cafe.attr, FOURSQUARE_ATTR);
  assert.equal(cafe.url, "https://foursquare.com/v/cafe-ombre/5a1f00aa1234567890abcdef");
  assert.equal(cafe.start, null);
  assert.ok(["food", "drinks"].includes(cafe.kind));

  // Upstream requests carry only rounded coordinates, dates and categories.
  const tm = recorder.calls.find((c) => c.url.hostname === "app.ticketmaster.com") as Call;
  assert.equal(tm.url.pathname, "/discovery/v2/events.json");
  assert.equal(tm.url.searchParams.get("apikey"), "tm-test-key");
  assert.equal(tm.url.searchParams.get("geoPoint"), geohash(41.88, -87.63));
  assert.equal(tm.url.searchParams.get("startDateTime"), "2026-12-03T00:00:00Z");
  assert.equal(tm.url.searchParams.get("endDateTime"), "2026-12-07T23:59:59Z");
  assert.equal(tm.url.searchParams.has("latlong"), false);
  const sg = recorder.calls.find((c) => c.url.hostname === "api.seatgeek.com") as Call;
  assert.equal(sg.url.pathname, "/2/events");
  assert.equal(sg.url.searchParams.get("client_id"), "sg-test-id");
  assert.equal(sg.url.searchParams.get("lat"), "41.88");
  assert.equal(sg.url.searchParams.get("lon"), "-87.63");
  assert.equal(sg.url.searchParams.get("datetime_local.gte"), "2026-12-04T00:00:00");
  assert.equal(sg.url.searchParams.get("datetime_local.lte"), "2026-12-06T23:59:59");
  const fsq = recorder.calls.filter((c) => c.url.hostname === "places-api.foursquare.com");
  assert.equal(fsq.length, 2, "food and drinks by default");
  for (const call of fsq) {
    assert.equal(call.url.pathname, "/places/search");
    assert.equal(call.url.searchParams.get("ll"), "41.88,-87.63");
    assert.equal(call.headers.authorization, "Bearer fsq-test-key");
    assert.equal(call.headers["x-places-api-version"], FOURSQUARE_API_VERSION);
  }
  for (const call of recorder.calls) assert.ok(!call.url.toString().includes("41.8781"), "never forwards the precise point");
});

test("kinds narrows providers and items", async () => {
  const recorder = recordedFetch();
  const data = await body(await handleSupplyRequest(req(`${DEFAULT_QUERY}&kinds=comedy`), deps({ fetch: recorder.fetch })));
  assert.deepEqual(data.items.map((i) => i.id), ["tm:G5vYZ9fixture2", "sg:7000002"]);
  const tm = recorder.calls.find((c) => c.url.hostname === "app.ticketmaster.com") as Call;
  assert.equal(tm.url.searchParams.get("classificationName"), "Comedy");
  assert.equal(recorder.calls.some((c) => c.url.hostname.includes("foursquare")), false, "event-only kinds skip Foursquare");

  const venues = recordedFetch();
  const drinks = await body(await handleSupplyRequest(req(`${DEFAULT_QUERY}&kinds=drinks`), deps({ fetch: venues.fetch })));
  assert.deepEqual(venues.calls.map((c) => c.url.hostname), ["places-api.foursquare.com"]);
  assert.ok(drinks.items.every((i) => i.kind === "drinks" && i.src === "foursquare"));
});

test("a source with no key reports no_key and the endpoint still answers 200", async () => {
  const none = recordedFetch();
  const empty = await handleSupplyRequest(req(DEFAULT_QUERY), deps({ fetch: none.fetch, env: {} }));
  assert.equal(empty.status, 200);
  const emptyBody = await body(empty);
  assert.deepEqual(emptyBody.sources, { ticketmaster: "no_key", seatgeek: "no_key", foursquare: "no_key" });
  assert.deepEqual(emptyBody.items, []);
  assert.equal(none.calls.length, 0);

  const some = recordedFetch();
  const partial = await body(await handleSupplyRequest(req(DEFAULT_QUERY), deps({ fetch: some.fetch, env: { SEATGEEK_CLIENT_ID: "sg-test-id", TICKETMASTER_API_KEY: "  " } })));
  assert.deepEqual(partial.sources, { ticketmaster: "no_key", seatgeek: "ok", foursquare: "no_key" });
  // Without Ticketmaster there is nothing to dedupe against, so SeatGeek's Lake Street Dive stays.
  assert.deepEqual(partial.items.map((i) => i.id), ["sg:7000001", "sg:7000002"]);
});

test("a slow provider is dropped as timeout and the response is cached briefly", async () => {
  assert.equal(PROVIDER_TIMEOUT_MS, 4000);
  const hang: FetchLike = (_input, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
  const neverSettles: FetchLike = () => new Promise(() => {});
  for (const slow of [hang, neverSettles]) {
    const recorder = recordedFetch({ seatgeek: slow });
    const started = Date.now();
    const response = await handleSupplyRequest(req(DEFAULT_QUERY), deps({ fetch: recorder.fetch, timeoutMs: 50 }));
    assert.ok(Date.now() - started < 2000);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store", "Foursquare venues are in it");
    const data = await body(response);
    assert.deepEqual(data.sources, { ticketmaster: "ok", seatgeek: "timeout", foursquare: "ok" });
    assert.ok(data.items.every((i) => i.src !== "seatgeek"));
    const eventsOnly = await handleSupplyRequest(req(`${DEFAULT_QUERY}&kinds=music`), deps({ fetch: recordedFetch({ seatgeek: slow }).fetch, timeoutMs: 50 }));
    assert.equal(eventsOnly.headers.get("cache-control"), DEGRADED_CACHE_CONTROL, "events only: cached briefly");
  }
  const failing = recordedFetch({ ticketmaster: async () => new Response("nope", { status: 500 }) });
  const data = await body(await handleSupplyRequest(req(DEFAULT_QUERY), deps({ fetch: failing.fetch })));
  assert.equal(data.sources.ticketmaster, "error");
  assert.deepEqual(data.items.filter((i) => i.type === "event").map((i) => i.id), ["sg:7000001", "sg:7000002"]);
});

test("caches events per cell, date range and kinds in memory; Foursquare is asked every time (WO-0366)", async () => {
  let clock = NOW;
  const recorder = recordedFetch();
  const events = () => recorder.calls.filter((c) => !c.url.hostname.includes("foursquare")).length;
  const fsq = () => recorder.calls.filter((c) => c.url.hostname.includes("foursquare")).length;
  const d = deps({ fetch: recorder.fetch, cache: new SupplyCache<SupplyResponse>(() => clock) });
  await handleSupplyRequest(req(DEFAULT_QUERY), d);
  const first = events();
  const firstFsq = fsq();
  assert.ok(firstFsq > 0);
  // A different precise point in the same cell is the same cache entry for events.
  await handleSupplyRequest(req("lat=41.8799&lng=-87.6312&from=2026-12-04&to=2026-12-06"), d);
  assert.equal(events(), first);
  assert.equal(fsq(), firstFsq * 2, "Foursquare isn't cached");
  for (const value of d.cache.values()) assert.ok(value.items.every((i) => i.src !== "foursquare"), "no Foursquare item is stored");
  await handleSupplyRequest(req(`${DEFAULT_QUERY}&kinds=music`), d);
  assert.ok(events() > first, "different kinds miss the cache");

  const before = events();
  clock = NOW + FRESH_MS + 1000;
  await handleSupplyRequest(req(DEFAULT_QUERY), d);
  assert.ok(d.logs.at(-1)?.includes('"cache":"stale"'), "stale value served while it refreshes");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(events() > before, "background refresh ran");
});

test("limits each IP to 60 requests a minute", async () => {
  let clock = NOW;
  const d = deps({ limiter: new RateLimiter(60, 60_000, () => clock) });
  for (let i = 0; i < 60; i++) assert.equal((await handleSupplyRequest(req(DEFAULT_QUERY), d)).status, 200);
  const limited = await handleSupplyRequest(req(DEFAULT_QUERY), d);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("cache-control"), "no-store");
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.equal((await handleSupplyRequest(req(DEFAULT_QUERY, "198.51.100.2"), d)).status, 200, "other IPs are unaffected");
  clock += 60_000;
  assert.equal((await handleSupplyRequest(req(DEFAULT_QUERY), d)).status, 200);
});

test("logs never contain coordinates, the cell, query strings, IPs or keys", async () => {
  const d = deps();
  await handleSupplyRequest(req(DEFAULT_QUERY), d);
  await handleSupplyRequest(req("lat=bad&lng=-87.63&from=2026-12-04&to=2026-12-06"), d);
  const slow = deps({ fetch: recordedFetch({ ticketmaster: () => new Promise(() => {}) }).fetch, timeoutMs: 20 });
  await handleSupplyRequest(req(DEFAULT_QUERY), slow);
  for (const line of [...d.logs, ...slow.logs]) {
    for (const forbidden of ["41.8", "-87.6", "lat", "lng", "from=", "2026-12", "203.0.113.7", "test-key", "sg-test-id", "http"]) {
      assert.ok(!line.includes(forbidden), `${forbidden} in ${line}`);
    }
  }
});

test("dedupe matches name + venue + start within 30 minutes", () => {
  const base: SupplyItem = { id: "tm:1", src: "ticketmaster", type: "event", name: "The Nutcracker", kind: "theatre", venue: "Auditorium Theatre", area: null, lat: null, lng: null, start: "2026-12-05T19:30", end: null, price: null, img: null, imgCredit: null, url: "https://www.ticketmaster.com/x", attr: "Ticketmaster" };
  const other = (start: string, name = "Nutcracker", venue = "Auditorium Theater"): SupplyItem => ({ ...base, id: `sg:${start}`, src: "seatgeek", name, venue, start, attr: "SeatGeek" });
  assert.ok(sameEvent(base, other("2026-12-05T20:00")));
  assert.ok(sameEvent(base, other("2026-12-05T19:00")));
  assert.ok(!sameEvent(base, other("2026-12-05T20:01")));
  assert.ok(!sameEvent(base, other("2026-12-05T19:30", "Holiday Pops")));
  assert.ok(!sameEvent(base, other("2026-12-05T19:30", "The Nutcracker", "Lyric Opera House")));
  assert.ok(sameEvent(base, other("2026-12-05")), "a date-only start matches the same day");
  assert.deepEqual(dedupeEvents([base], [other("2026-12-05T19:45"), other("2026-12-06T19:30")]).map((i) => i.id), ["tm:1", "sg:2026-12-06T19:30"]);
});

test("affiliate hooks tag only when the env var is set", async () => {
  const tm = "https://www.ticketmaster.com/event/ABC";
  const sg = "https://seatgeek.com/some-tickets/concert/1";
  assert.equal(tagUrl(tm, {}), tm);
  assert.equal(tagUrl(sg, {}), sg);
  assert.equal(tagUrl("https://www.viator.com/tours/x", {}), "https://www.viator.com/tours/x");
  assert.equal(tagUrl(tm, { TM_IMPACT_ID: "123456" }), `https://ticketmaster.evyy.net/c/123456/264167/4272?u=${encodeURIComponent(tm)}`);
  assert.equal(tagUrl(sg, { SEATGEEK_AID: "777" }), `${sg}?aid=777`);
  assert.equal(tagUrl("https://www.viator.com/tours/x", { VIATOR_PID: "P001" }), "https://www.viator.com/tours/x?pid=P001&mcid=42383&medium=link");
  assert.equal(tagUrl("https://feverup.com/m/1", { FEVER_AFF: "https://fever.example/track?dest=" }), `https://fever.example/track?dest=${encodeURIComponent("https://feverup.com/m/1")}`);
  assert.equal(tagUrl("https://www.fandango.com/x", { FANDANGO_CJ: "999" }), "https://www.anrdoezrs.net/links/999/type/dlg/https://www.fandango.com/x");
  assert.equal(tagUrl(sg, { SEATGEEK_AID: "bad id&x=1" }), sg, "malformed ids are ignored");
  assert.equal(tagUrl("https://evil.example/seatgeek.com", { SEATGEEK_AID: "777" }), "https://evil.example/seatgeek.com");

  const data = await body(await handleSupplyRequest(req(DEFAULT_QUERY), deps({ env: { ...ALL_KEYS, SEATGEEK_AID: "777" } })));
  const laughs = data.items.find((i) => i.id === "sg:7000002") as SupplyItem;
  assert.ok(laughs.url.endsWith("?aid=777"));
  assert.ok(!data.items.find((i) => i.src === "ticketmaster")?.url.includes("evyy"));
});

test("env example lists the supply vars with no values", () => {
  const example = fs.readFileSync(path.join(__dirname, "..", ".env.example"), "utf8");
  for (const name of ["TICKETMASTER_API_KEY", "SEATGEEK_CLIENT_ID", "FOURSQUARE_API_KEY", "TM_IMPACT_ID", "SEATGEEK_AID", "VIATOR_PID", "FEVER_AFF", "FANDANGO_CJ"]) {
    assert.match(example, new RegExp(`^${name}=$`, "m"), name);
  }
});
