import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import {
  COMMONS_USER_AGENT, CommonsGate, LANDMARK_RADIUS_M, MAX_CONCURRENT, PARK_BEACH_NEAR_M, PHOTO_TIMEOUT_MS, STRICT_RADIUS_M, THUMB_WIDTH,
  allowedLicense, distinctiveWords, findCommonsPhoto, isParkOrBeach, landmarkMatch, ruleFor, strictWords, stripHtml,
  subjectWords, suggestsPeopleLogoOrMap, type PhotoOutcome, type PhotoQuery,
} from "../lib/its-a-date-supply/commons";
import {
  FILL_BUDGET_MS, PHOTO_CACHE_CONTROL, PHOTO_DEGRADED_CACHE_CONTROL, createPhotoService, handlePhotoRequest, parsePhotoQuery, type PhotoDeps,
} from "../lib/its-a-date-supply/photo";
import {
  DEGRADED_CACHE_CONTROL, EDGE_CACHE_CONTROL, MAX_PHOTO_LOOKUPS, attachPhotos, handleSupplyRequest, type SupplyDeps, type SupplyPhotos,
} from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyItem, SupplyResponse } from "../lib/its-a-date-supply/types";

// Handwritten from the documented Action API format (formatversion=2): list=geosearch and
// prop=imageinfo with iiprop=url|mime|extmetadata. Distances are from the query point.
const FIXTURES = path.join(__dirname, "fixtures", "its-a-date-photos");
const fixture = (name: string) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
const GEO = fixture("commons-geosearch.json");
const INFO = fixture("commons-imageinfo.json");

interface Call { url: URL; headers: Record<string, string> }

/** A fake Commons: geosearch honours gsradius, imageinfo returns only the requested pages. */
function commons(opts: { shift?: number; geosearch?: FetchLike; imageinfo?: FetchLike; delayMs?: number } = {}) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    calls.push({ url, headers: init?.headers ?? {} });
    assert.equal(url.hostname, "commons.wikimedia.org");
    if (opts.delayMs) await new Promise((resolve) => setTimeout(resolve, opts.delayMs));
    if (url.searchParams.get("list") === "geosearch") {
      if (opts.geosearch) return opts.geosearch(input, init);
      const radius = Number(url.searchParams.get("gsradius"));
      const hits = GEO.query.geosearch
        .map((h: { dist: number }) => ({ ...h, dist: h.dist + (opts.shift ?? 0) }))
        .filter((h: { dist: number }) => h.dist <= radius);
      return Response.json({ batchcomplete: true, query: { geosearch: hits } });
    }
    if (opts.imageinfo) return opts.imageinfo(input, init);
    const ids = new Set((url.searchParams.get("pageids") ?? "").split("|").map(Number));
    return Response.json({ batchcomplete: true, query: { pages: INFO.query.pages.filter((p: { pageid: number }) => ids.has(p.pageid)) } });
  };
  return { fetch, calls };
}

const POINT = { lat: 41.88271234, lng: -87.62331234 };
const q = (name: string, kind: PhotoQuery["kind"], area?: string): PhotoQuery => ({ ...POINT, name, kind, area });
const pageOf = (r: PhotoOutcome) => r.imgCredit?.url.replace("https://commons.wikimedia.org/wiki/", "") ?? null;
/** Each test gets its own gate so a back-off or a queue never leaks between tests. */
const find = (query: PhotoQuery, opts: Parameters<typeof commons>[0] = {}, gate = new CommonsGate(3, 5)) =>
  findCommonsPhoto(query, { fetch: commons(opts).fetch, gate });

test("license allowlist: CC0, public domain, CC BY and CC BY-SA only", () => {
  const meta = (code: string, short: string, extra: Record<string, string> = {}) => Object.fromEntries(
    Object.entries({ License: code, LicenseShortName: short, ...extra }).map(([k, v]) => [k, { value: v }]),
  );
  assert.equal(allowedLicense(meta("cc0", "CC0")), "CC0");
  assert.equal(allowedLicense(meta("pd", "Public domain")), "Public domain");
  assert.equal(allowedLicense(meta("cc-by-2.0", "CC BY 2.0")), "CC BY 2.0");
  assert.equal(allowedLicense(meta("cc-by-sa-4.0", "CC BY-SA 4.0")), "CC BY-SA 4.0");
  assert.equal(allowedLicense(meta("cc-by-sa-3.0-de", "CC BY-SA 3.0 de")), "CC BY-SA 3.0 de");
  assert.equal(allowedLicense(meta("cc-by-sa-4.0", "")), "CC BY-SA 4.0");
  assert.equal(allowedLicense(meta("", "Public domain")), "Public domain");
  for (const [code, short] of [["cc-by-nc-2.0", "CC BY-NC 2.0"], ["cc-by-nd-4.0", "CC BY-ND 4.0"], ["cc-by-nc-sa-2.0", "CC BY-NC-SA 2.0"],
    ["gfdl", "GFDL"], ["fal", "Free Art License"], ["", "Fair use"], ["attribution", "Attribution"], ["", ""]]) {
    assert.equal(allowedLicense(meta(code, short)), null, `${code} ${short}`);
  }
  assert.equal(allowedLicense(meta("cc-by-sa-4.0", "CC BY-SA 4.0", { NonFree: "true" })), null);
});

test("credit: author stripped of HTML, license and the Commons file page", async () => {
  assert.equal(stripHtml('<a href="//x">Jane &amp; Co <b>Photo</b></a>'), "Jane & Co Photo");
  assert.equal(stripHtml("<span>A&#39;s &quot;pics&quot;&nbsp;&#x263A;</span>"), "A's \"pics\" ☺");
  const { fetch, calls } = commons();
  const r = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch, gate: new CommonsGate() });
  assert.equal(r.status, "ok");
  assert.deepEqual(r.imgCredit, { author: "Jane & Co Photo", license: "CC BY-SA 4.0", url: "https://commons.wikimedia.org/wiki/File:Cloud_Gate%2C_Chicago_(2019).jpg" });
  assert.match(r.img as string, /^https:\/\/upload\.wikimedia\.org\/.+\/800px-/);

  // Wikimedia API etiquette and the request shape.
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.headers["user-agent"], COMMONS_USER_AGENT);
    assert.match(COMMONS_USER_AGENT, /https:\/\/koinophobialabs\.com/);
    assert.doesNotMatch(COMMONS_USER_AGENT, /@/, "no personal email");
  }
  const [geo, info] = calls.map((c) => c.url.searchParams);
  assert.equal(geo.get("list"), "geosearch");
  assert.equal(geo.get("gsnamespace"), "6");
  assert.equal(geo.get("gscoord"), "41.8827|-87.6233", "4 decimals at most");
  assert.equal(geo.get("gsradius"), String(LANDMARK_RADIUS_M));
  assert.equal(info.get("prop"), "imageinfo");
  assert.equal(info.get("iiurlwidth"), String(THUMB_WIDTH));
  assert.equal(THUMB_WIDTH, 800);
  assert.match(info.get("iiprop") as string, /extmetadata/);
  assert.ok((info.get("pageids") as string).split("|").length <= 50, "one batch");
});

test("a non-free license is skipped even when it is the best name match", async () => {
  // "Cloud Gate at night" (12 m) is CC BY-NC; the CC BY-SA file at 25 m wins instead.
  assert.equal(pageOf(await find(q("Cloud Gate", "arts"))), "File:Cloud_Gate%2C_Chicago_(2019).jpg");
  // GFDL-only "Lantern Arcade gfdl" (18 m) is skipped for the public-domain file at 20 m.
  const s = await find(q("Lantern Arcade", "games"));
  assert.equal(pageOf(s), "File:IMG_4410.jpg");
  assert.deepEqual(s.imgCredit, { author: "Unknown author", license: "Public domain", url: "https://commons.wikimedia.org/wiki/File:IMG_4410.jpg" });
});

test("strict kinds: a name match within 60 m, never a stranger's photo", async () => {
  assert.equal(STRICT_RADIUS_M, 60);
  assert.deepEqual(strictWords("The Lantern Arcade"), ["lantern", "arcade"]);
  assert.deepEqual(strictWords("The Bar"), [], "only venue-type words: nothing distinctive");
  // "Lantern Bar sign" (15 m) shares "lantern" but is someone else's bar; the description of
  // IMG 4410 names "Lantern Arcade", so that wins. The exact-title file at 70 m is too far.
  assert.equal(pageOf(await find(q("Lantern Arcade", "games"))), "File:IMG_4410.jpg");
  assert.equal(pageOf(await find(q("Lantern Bar", "drinks"))), "File:Lantern_Bar_sign.jpg");
  assert.equal(pageOf(await find(q("The Violet Hour", "drinks"))), "File:The_Violet_Hour%2C_Wicker_Park.jpg");

  // Nothing near carries the name: null, even with many free photos within 60 m.
  const stranger = await find(q("Kumiko", "drinks"));
  assert.deepEqual([stranger.img, stranger.imgCredit, stranger.status], [null, null, "ok"]);
  // Pushed 50 m further away, the arcade's own photos are out of range.
  assert.equal((await find(q("Lantern Arcade", "class"), { shift: 50 })).img, null);

  // No distinctive words: no Commons call at all.
  const none = commons();
  assert.equal((await findCommonsPhoto(q("The Bar", "drinks"), { fetch: none.fetch, gate: new CommonsGate() })).img, null);
  assert.equal(none.calls.length, 0);
});

test("music, comedy, theatre and film use the strict 60 m name rule", async () => {
  for (const kind of ["music", "comedy", "theatre", "film"] as const) {
    assert.equal(ruleFor(kind), "strict", kind);
    const { fetch, calls } = commons();
    const r = await findCommonsPhoto(q("Lantern Bar", kind), { fetch, gate: new CommonsGate() });
    assert.equal(pageOf(r), "File:Lantern_Bar_sign.jpg", kind);
    assert.equal(calls[0].url.searchParams.get("gsradius"), String(STRICT_RADIUS_M), kind);
    assert.equal((await find(q("Lantern Arcade Live", kind))).img, null, `${kind}: every name word must match`);
  }
  assert.deepEqual(["outdoors", "arts", "festival", "sports"].map((k) => ruleFor(k as PhotoQuery["kind"])), ["landmark", "landmark", "landmark", "landmark"]);
});

test("city and region words are not name words", async () => {
  assert.deepEqual(distinctiveWords("Art Institute of Chicago"), ["institute"]);
  assert.deepEqual(distinctiveWords("Downtown Chicago Riverwalk"), ["riverwalk"]);
  assert.deepEqual(distinctiveWords("Wicker Park Tavern", "Wicker Park"), [], "the place's own area counts as region");
  assert.deepEqual(strictWords("Wicker Park Tavern", "Wicker Park"), []);
  assert.deepEqual(strictWords("Chicago Bar"), [], "a city and a venue type is nothing distinctive");
  // Only a name made purely of venue and city words needs every word ("Chicago Theatre").
  assert.deepEqual(landmarkMatch("Chicago Theatre"), { words: ["chicago", "theatre"], need: 2 });
  // "Untitled (Strange Music), Art Inst Chicago" (8 m) used to match the Art Institute on "chicago".
  const art = await find(q("Art Institute of Chicago", "arts"));
  assert.equal(art.img, null);
});

test("landmarks: 2 shared words when the name has 2 or more; the 40 m fallback is for parks and beaches", async () => {
  assert.equal(LANDMARK_RADIUS_M, 100);
  assert.equal(PARK_BEACH_NEAR_M, 40);
  assert.deepEqual(landmarkMatch("Wrigley Field"), { words: ["wrigley"], need: 1 });
  assert.deepEqual(landmarkMatch("Cloud Gate"), { words: ["cloud", "gate"], need: 2 });
  assert.deepEqual(landmarkMatch("Field Museum"), { words: ["field", "museum"], need: 2 }, "only venue-type words: all of them");
  assert.deepEqual(distinctiveWords("Millennium Park"), ["millennium"]);
  // "Michigan Avenue ... from Cloud Gate" is a view from the place, not of it.
  assert.deepEqual(subjectWords("File:Michigan Avenue, Chicago, Illinois from Cloud Gate (1).jpg"), ["michigan", "avenue", "chicago", "illinois"]);

  // "Cloud formations, Chicago" (6 m) shares only "cloud": not Cloud Gate, and not "Cloud Nine".
  assert.equal(pageOf(await find(q("Cloud Gate", "outdoors"))), "File:Cloud_Gate%2C_Chicago_(2019).jpg");
  assert.equal((await find(q("Cloud Nine", "arts"))).img, null);

  // No file says "bean" and the Bean isn't a park: no fallback, no photo.
  assert.ok(!isParkOrBeach("The Bean"));
  assert.equal((await find(q("The Bean", "outdoors"))).img, null);
  // A park takes the nearest clean file within 40 m (Reflections, 3 m), skipping a Living-people
  // photo at 1 m, a portrait at 2 m and a personality-rights busker at 4 m.
  assert.ok(isParkOrBeach("Maggie Daley Park") && isParkOrBeach("Oak Street Beach"));
  assert.equal(pageOf(await find(q("Maggie Daley Park", "outdoors"))), "File:Reflections_in_Chicago_(2639698358).jpg");
  assert.equal(pageOf(await find(q("Oak Street Beach", "outdoors"))), "File:Reflections_in_Chicago_(2639698358).jpg");
  // Only for outdoors, and only within 40 m.
  for (const kind of ["arts", "festival", "sports"] as const) assert.equal((await find(q("Maggie Daley Park", kind))).img, null, kind);
  assert.equal((await find(q("Maggie Daley Park", "outdoors"), { shift: 40 })).img, null);
  // A name match still counts up to 100 m (Cloud Gate, 2019 is at 65 m after the shift)...
  assert.equal(pageOf(await find(q("Cloud Gate", "outdoors"), { shift: 40 })), "File:Cloud_Gate%2C_Chicago_(2019).jpg");
  // ...and not beyond.
  assert.equal((await find(q("Cloud Gate", "outdoors"), { shift: 80 })).img, null);
});

test("people, logos and maps are skipped", async () => {
  for (const title of ["File:Selfie at Cloud Gate.jpg", "File:Portrait of a stranger.jpg", "File:Our wedding, Millennium Park.jpg",
    "File:Billy Joel at Wrigley (1).jpg", "File:Cloud Gate logo.svg", "File:Park map.png", "File:Chicago Loop locator map.png",
    "File:Sign declaring closure of the Cloud Gate Plaza during Covid-19 pandemic.jpg"]) {
    assert.ok(suggestsPeopleLogoOrMap(title, "Cloud Gate"), title);
  }
  for (const title of ["File:Cloud Gate, Chicago (2019).jpg", "File:Jay Pritzker Pavilion Millennium Park Chicago 1.jpg", "File:Heritage at Millennium Park.jpg"]) {
    assert.ok(!suggestsPeopleLogoOrMap(title, "Millennium Park"), title);
  }
  assert.ok(!suggestsPeopleLogoOrMap("File:Girl and the Goat dining room.jpg", "Girl & the Goat"), "the place's own name words are not people");
  // Wrigley Field: "Billy Joel at Wrigley" (26 m, a concert) is skipped for the scoreboard at 40 m.
  assert.equal(pageOf(await find(q("Wrigley Field", "sports"))), "File:Wrigley_Field_(21173279894).jpg");
  // The SVG logo, the selfie and the map never even go to imageinfo.
  const { fetch, calls } = commons();
  await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch, gate: new CommonsGate() });
  const ids = (calls[1].url.searchParams.get("pageids") as string).split("|");
  for (const skipped of ["103", "104", "109", "110"]) assert.ok(!ids.includes(skipped), skipped);
});

test("a slow Commons gives nulls, never an error", async () => {
  assert.equal(PHOTO_TIMEOUT_MS, 6000);
  const hang: FetchLike = (_input, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
  const never: FetchLike = () => new Promise(() => {});
  for (const slow of [hang, never]) {
    for (const opts of [{ geosearch: slow }, { imageinfo: slow }]) {
      const started = Date.now();
      const r = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: commons(opts).fetch, timeoutMs: 40, gate: new CommonsGate() });
      assert.ok(Date.now() - started < 1000);
      assert.deepEqual(r, { img: null, imgCredit: null, status: "timeout" });
    }
  }
  const down = await find(q("Cloud Gate", "outdoors"), { imageinfo: async () => new Response("", { status: 500 }) });
  assert.equal(down.status, "error");
});

test("Commons load: at most 3 calls at once, and a shared back-off on too busy", async () => {
  assert.equal(MAX_CONCURRENT, 3);
  // Eight places at once (a supply fill) never put more than 3 calls in flight.
  const gate = new CommonsGate(3, 5);
  const slow = commons({ delayMs: 15 });
  const names = ["Cloud Gate", "Lantern Arcade", "Lantern Bar", "The Violet Hour", "Wrigley Field", "Kumiko", "Maggie Daley Park", "Field Museum"];
  const results = await Promise.all(names.map((name, i) => findCommonsPhoto({ ...q(name, i % 2 ? "drinks" : "outdoors") }, { fetch: slow.fetch, gate })));
  assert.equal(gate.peak, 3);
  assert.ok(results.every((r) => r.status === "ok"));

  // Waiting for a slot counts against the deadline.
  const one = new CommonsGate(1, 5);
  const never: FetchLike = () => new Promise(() => {});
  const blocker = findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: never, timeoutMs: 80, gate: one });
  const queued = await findCommonsPhoto(q("Lantern Bar", "drinks"), { fetch: commons().fetch, timeoutMs: 30, gate: one });
  assert.equal(queued.status, "timeout");
  await blocker;

  // "Too busy" once: back off, retry, succeed.
  let busyLeft = 1;
  const busyOnce = commons({ geosearch: async (input, init) => (busyLeft-- > 0 ? Response.json(fixture("commons-busy.json")) : commons().fetch(input, init)) });
  const startedOnce = Date.now();
  const retried = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: busyOnce.fetch, gate: new CommonsGate(3, 40) });
  assert.equal(pageOf(retried), "File:Cloud_Gate%2C_Chicago_(2019).jpg");
  assert.ok(Date.now() - startedOnce >= 35, "waited out the back-off");
  // HTTP 429 counts as busy too.
  let throttled = 1;
  const http429 = commons({ geosearch: async (input, init) => (throttled-- > 0 ? new Response("", { status: 429 }) : commons().fetch(input, init)) });
  assert.equal((await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: http429.fetch, gate: new CommonsGate(3, 5) })).status, "ok");

  // Always busy: four tries (backing off 5, 10 and 20 ms), then an error with nulls.
  const alwaysBusy = commons({ geosearch: async () => Response.json(fixture("commons-busy.json")) });
  const busy = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: alwaysBusy.fetch, gate: new CommonsGate(3, 5) });
  assert.deepEqual(busy, { img: null, imgCredit: null, status: "error" });
  assert.equal(alwaysBusy.calls.length, 4);

  // The back-off is shared: a lookup that starts during it waits too.
  const shared = new CommonsGate(3, 60);
  shared.backoff(0);
  const startedShared = Date.now();
  await findCommonsPhoto(q("Lantern Bar", "drinks"), { fetch: commons().fetch, gate: shared });
  assert.ok(Date.now() - startedShared >= 50);
  // A back-off longer than the deadline is a timeout, not a wait.
  const long = new CommonsGate(3, 10_000);
  long.backoff(0);
  assert.equal((await findCommonsPhoto(q("Lantern Bar", "drinks"), { fetch: commons().fetch, timeoutMs: 50, gate: long })).status, "timeout");
});

// ---------------------------------------------------------------------------------------------
// GET /api/its-a-date/photo

const PHOTO_BASE = "https://koinophobialabs.com/api/its-a-date/photo";
const preq = (query: string, ip = "203.0.113.7") => new Request(`${PHOTO_BASE}?${query}`, { headers: { "x-real-ip": ip } });

function photoDeps(partial: Partial<PhotoDeps> & { fetch?: FetchLike; timeoutMs?: number } = {}) {
  const logs: string[] = [];
  const fake = commons();
  const { fetch = fake.fetch, timeoutMs, ...rest } = partial;
  const d: PhotoDeps = {
    find: createPhotoService({ fetch, cache: new SupplyCache<PhotoOutcome>(), timeoutMs, gate: new CommonsGate() }).find,
    limiter: new RateLimiter(),
    log: (line) => logs.push(line),
    ...rest,
  };
  return { deps: d, logs, calls: fake.calls };
}

test("photo route: rounds to 4 decimals, limits names to 80 characters, validates input", () => {
  const ok = parsePhotoQuery(new URLSearchParams(`lat=41.912345678&lng=-87.677777&name=${encodeURIComponent("  Lantern\n  Arcade ")}&kind=Games`));
  assert.ok(ok.ok);
  assert.deepEqual(ok.query, { lat: 41.9123, lng: -87.6778, name: "Lantern Arcade", kind: "games" });
  const long = parsePhotoQuery(new URLSearchParams(`lat=1&lng=2&name=${"x".repeat(200)}`));
  assert.ok(long.ok);
  assert.equal(long.query.name.length, 80);
  assert.equal(long.query.kind, null, "kind is optional");
  for (const bad of ["lng=1&name=x", "lat=91&lng=0&name=x", "lat=1&lng=-181&name=x", "lat=1e2&lng=0&name=x", "lat=1&lng=2", "lat=1&lng=2&name=%20%20", "lat=1&lng=2&name=x&kind=raves"]) {
    assert.equal(parsePhotoQuery(new URLSearchParams(bad)).ok, false, bad);
  }
});

test("photo route: answers with img and imgCredit, 7-day edge cache, in-memory cache", async () => {
  const { deps: d, calls } = photoDeps();
  const response = await handlePhotoRequest(preq("lat=41.88271234&lng=-87.62331234&name=Cloud%20Gate&kind=outdoors"), d);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), PHOTO_CACHE_CONTROL);
  assert.equal(PHOTO_CACHE_CONTROL, "s-maxage=604800, stale-while-revalidate");
  const data = await response.json();
  assert.deepEqual(Object.keys(data), ["img", "imgCredit"]);
  assert.equal(data.imgCredit.license, "CC BY-SA 4.0");
  const first = calls.length;
  // Same name and rounded point (different trailing digits): served from memory.
  const again = await handlePhotoRequest(preq("lat=41.88270999&lng=-87.62330999&name=cloud%20gate&kind=outdoors"), d);
  assert.deepEqual(await again.json(), data);
  assert.equal(calls.length, first);
  for (const call of calls) assert.ok(!call.url.toString().includes("41.882712"), "never more than 4 decimals upstream");

  const miss = await handlePhotoRequest(preq("lat=41.8827&lng=-87.6233&name=Kumiko&kind=drinks"), d);
  assert.deepEqual(await miss.json(), { img: null, imgCredit: null });
  assert.equal(miss.headers.get("cache-control"), PHOTO_CACHE_CONTROL, "a clean no-match is cached too");
  const bad = await handlePhotoRequest(preq("lat=x&lng=1&name=a"), d);
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get("cache-control"), "no-store");
});

test("photo route: a Commons timeout is a 200 with nulls and a short cache", async () => {
  const never: FetchLike = () => new Promise(() => {});
  const { deps: d } = photoDeps({ fetch: never, timeoutMs: 30 });
  const response = await handlePhotoRequest(preq("lat=41.8827&lng=-87.6233&name=Cloud%20Gate&kind=outdoors"), d);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), PHOTO_DEGRADED_CACHE_CONTROL);
  assert.deepEqual(await response.json(), { img: null, imgCredit: null });
});

test("photo route: same per-IP limit as supply, and logs carry no coordinates or names", async () => {
  let clock = 0;
  const { deps: d, logs } = photoDeps({ limiter: new RateLimiter(60, 60_000, () => clock) });
  for (let i = 0; i < 60; i++) assert.equal((await handlePhotoRequest(preq(`lat=41.8827&lng=-87.6233&name=Cloud%20Gate&kind=outdoors`), d)).status, 200);
  const limited = await handlePhotoRequest(preq("lat=41.8827&lng=-87.6233&name=Cloud%20Gate"), d);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.equal((await handlePhotoRequest(preq("lat=41.8827&lng=-87.6233&name=Cloud%20Gate", "198.51.100.2"), d)).status, 200);
  clock += 60_000;
  await handlePhotoRequest(preq("lat=bad&lng=1&name=Cloud%20Gate"), d);
  for (const line of logs) {
    for (const forbidden of ["41.8", "-87.6", "lat", "lng", "Cloud", "cloud", "Gate", "name=", "203.0.113", "198.51", "http"]) {
      assert.ok(!line.includes(forbidden), `${forbidden} in ${line}`);
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Supply: cached photos only, background fill on a miss

const venue = (i: number, name: string, kind: SupplyItem["kind"] = "drinks"): SupplyItem => ({
  id: `fsq:${i}`, src: "foursquare", type: "venue", name, kind, venue: name, area: "Chicago", lat: 41.8827, lng: -87.6233,
  start: null, end: null, price: null, img: null, imgCredit: null, url: `https://foursquare.com/v/x/${i}`, attr: "Powered by Foursquare",
});

test("supply: reads the photo cache only; up to 20 misses go to the background fill", () => {
  assert.equal(MAX_PHOTO_LOOKUPS, 20, "every venue tile is covered");
  const looked: string[] = [];
  const photos: SupplyPhotos = {
    cached(query) {
      looked.push(query.name);
      assert.equal(query.area, "Chicago", "the item's area travels with the lookup");
      if (query.name === "The Violet Hour") return { value: { img: "https://upload.wikimedia.org/x/800px-v.jpg", imgCredit: { author: "A", license: "CC0", url: "https://commons.wikimedia.org/wiki/File:V.jpg" } }, fresh: true };
      if (query.name === "Spot 0") return { value: { img: null, imgCredit: null }, fresh: true };
      if (query.name === "Spot 1") return { value: { img: "https://upload.wikimedia.org/x/800px-s.jpg", imgCredit: { author: "B", license: "CC BY 2.0", url: "https://commons.wikimedia.org/wiki/File:S.jpg" } }, fresh: false };
      return undefined;
    },
    warm: async () => assert.fail("attachPhotos never fetches"),
  };
  const event: SupplyItem = { ...venue(0, "Show"), id: "tm:1", src: "ticketmaster", type: "event", img: "https://s1.ticketm.net/x.jpg" };
  const noPoint: SupplyItem = { ...venue(99, "Nowhere"), lat: null, lng: null };
  const items = [event, noPoint, venue(1, "The Violet Hour"), ...Array.from({ length: 30 }, (_, i) => venue(i + 2, `Spot ${i}`))];
  const { items: out, pending, matched } = attachPhotos(items, photos);
  assert.equal(looked.length, 20);
  assert.ok(!looked.includes("Show") && !looked.includes("Nowhere"));
  assert.equal(matched, 2);
  // Spot 1 is stale: served, and refreshed in the background. Spot 0 is a fresh no-match.
  assert.deepEqual(pending.map((p) => p.name), Array.from({ length: 18 }, (_, i) => `Spot ${i + 1}`));
  assert.equal(out[0].img, "https://s1.ticketm.net/x.jpg");
  assert.equal(out[0].imgCredit, null);
  assert.equal(out[2].imgCredit?.license, "CC0");
  assert.equal(out[4].imgCredit?.license, "CC BY 2.0");
  assert.equal(items[2].img, null, "the cached supply response is never mutated");
});

test("supply: a miss answers without photos at once, fills after the response, then serves them", async () => {
  const SUPPLY = "https://koinophobialabs.com/api/its-a-date/supply?lat=41.8781&lng=-87.6298&from=2026-12-04&to=2026-12-06&kinds=drinks";
  const supplyFixture = fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-supply", "foursquare-search.json"), "utf8");
  const setup = (commonsFetch: FetchLike, timeoutMs?: number) => {
    const deferred: (() => Promise<unknown>)[] = [];
    let commonsCalls = 0;
    const fetch: FetchLike = async (input, init) => {
      if (new URL(input).hostname !== "commons.wikimedia.org") return new Response(supplyFixture, { status: 200 });
      commonsCalls += 1;
      return commonsFetch(input, init);
    };
    const d: SupplyDeps = {
      fetch, env: { FOURSQUARE_API_KEY: "fsq-test-key" }, now: () => Date.parse("2026-12-04T15:00:00Z"),
      cache: new SupplyCache<SupplyResponse>(), limiter: new RateLimiter(), log: () => {},
      photos: createPhotoService({ fetch, cache: new SupplyCache<PhotoOutcome>(), timeoutMs, gate: new CommonsGate() }),
      defer: (task) => { deferred.push(task); },
    };
    const get = async () => {
      const response = await handleSupplyRequest(new Request(SUPPLY, { headers: { "x-real-ip": "203.0.113.7" } }), d);
      return { response, data: (await response.json()) as SupplyResponse };
    };
    return { get, deferred, calls: () => commonsCalls };
  };

  const s = setup(commons().fetch);
  const first = await s.get();
  assert.equal(s.calls(), 0, "the supply response never waits on Commons");
  assert.ok(first.data.items.every((i) => i.img === null));
  assert.equal(first.response.headers.get("cache-control"), "no-store", "Foursquare venues are never kept at the edge (WO-0366)");
  assert.equal(s.deferred.length, 1);
  await s.deferred[0]();
  assert.ok(s.calls() > 0);
  const second = await s.get();
  const violet = second.data.items.find((i) => i.name === "The Violet Hour") as SupplyItem;
  assert.deepEqual(violet.imgCredit, { author: "Bar Fan", license: "CC BY-SA 3.0", url: "https://commons.wikimedia.org/wiki/File:The_Violet_Hour%2C_Wicker_Park.jpg" });
  const other = second.data.items.find((i) => i.name !== "The Violet Hour") as SupplyItem;
  assert.deepEqual([other.img, other.imgCredit], [null, null]);
  assert.equal(second.response.headers.get("cache-control"), "no-store");
  assert.equal(s.deferred.length, 1, "nothing left to fill");

  // Commons hangs: the fill times out (6 s in production, 30 ms here), nothing fails, and the
  // edge copy stays short so a later fill can still land.
  const slow = setup(() => new Promise(() => {}), 30);
  const a = await slow.get();
  assert.equal(a.response.status, 200);
  await slow.deferred[0]();
  const b = await slow.get();
  assert.ok(b.data.items.every((i) => i.img === null && i.imgCredit === null));
  assert.equal(b.data.sources.foursquare, "ok", "a photo timeout is not a source failure");
  assert.equal(b.response.headers.get("cache-control"), "no-store");
  assert.ok(DEGRADED_CACHE_CONTROL && EDGE_CACHE_CONTROL, "still used for events-only answers");
});

test("background fill: three places at a time, each with its own 6 s, inside a 25 s budget", async () => {
  assert.equal(FILL_BUDGET_MS, 25_000);
  const cache = new SupplyCache<PhotoOutcome>();
  const gate = new CommonsGate();
  const slow = commons({ delayMs: 10 });
  const service = createPhotoService({ fetch: slow.fetch, cache, gate });
  const names = ["Cloud Gate", "Lantern Arcade", "Lantern Bar", "The Violet Hour", "Wrigley Field", "Kumiko", "Maggie Daley Park", "Field Museum"];
  const queries = names.map((name) => q(name, name.includes("Lantern") || name === "Kumiko" || name.includes("Violet") ? "drinks" : "outdoors"));
  await service.warm(queries);
  assert.ok(gate.peak <= 3);
  for (const query of queries) assert.equal(service.cached(query)?.fresh, true, query.name);
  assert.equal(service.cached(queries[0])?.value.imgCredit?.license, "CC BY-SA 4.0");

  // Past the budget, no new place starts; the rest stay misses for a later request.
  let clock = 0;
  const ticking = createPhotoService({
    fetch: async (input, init) => { clock += 13_000; return commons().fetch(input, init); },
    cache: new SupplyCache<PhotoOutcome>(() => clock), gate: new CommonsGate(1), now: () => clock,
  });
  const six = names.slice(0, 6).map((name) => q(name, "drinks"));
  await ticking.warm(six);
  const started = six.filter((query) => ticking.cached(query)).length;
  assert.ok(started >= 1 && started < six.length, `${started} of ${six.length} started`);
});
