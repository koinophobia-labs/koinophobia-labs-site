import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import {
  COMMONS_USER_AGENT, LANDMARK_RADIUS_M, OUTDOORS_NEAR_M, PHOTO_TIMEOUT_MS, STRICT_RADIUS_M, THUMB_WIDTH,
  allowedLicense, distinctiveWords, landmarkMatch, findCommonsPhoto, strictWords, stripHtml, suggestsPeopleLogoOrMap, subjectWords,
  type PhotoOutcome, type PhotoQuery,
} from "../lib/its-a-date-supply/commons";
import {
  PHOTO_CACHE_CONTROL, PHOTO_DEGRADED_CACHE_CONTROL, cachedPhotoFinder, handlePhotoRequest, parsePhotoQuery, type PhotoDeps,
} from "../lib/its-a-date-supply/photo";
import { MAX_PHOTO_LOOKUPS, attachPhotos, handleSupplyRequest, type SupplyDeps } from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyItem, SupplyResponse } from "../lib/its-a-date-supply/types";

// Handwritten from the documented Action API format (formatversion=2): list=geosearch and
// prop=imageinfo with iiprop=url|mime|extmetadata. Distances are from the query point.
const FIXTURES = path.join(__dirname, "fixtures", "its-a-date-photos");
const fixture = (name: string) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
const GEO = fixture("commons-geosearch.json");
const INFO = fixture("commons-imageinfo.json");

interface Call { url: URL; headers: Record<string, string> }

/** A fake Commons: geosearch honours gsradius, imageinfo returns only the requested pages. */
function commons(opts: { shift?: number; geosearch?: FetchLike; imageinfo?: FetchLike } = {}) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    calls.push({ url, headers: init?.headers ?? {} });
    assert.equal(url.hostname, "commons.wikimedia.org");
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
const q = (name: string, kind: PhotoQuery["kind"]): PhotoQuery => ({ ...POINT, name, kind });
const pageOf = (r: PhotoOutcome) => r.imgCredit?.url.replace("https://commons.wikimedia.org/wiki/", "") ?? null;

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
  const r = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch });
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
  const r = await findCommonsPhoto(q("Cloud Gate", "arts"), { fetch: commons().fetch });
  assert.equal(pageOf(r), "File:Cloud_Gate%2C_Chicago_(2019).jpg");
  // GFDL-only "Lantern Arcade gfdl" (18 m) is skipped for the public-domain file at 20 m.
  const s = await findCommonsPhoto(q("Lantern Arcade", "games"), { fetch: commons().fetch });
  assert.equal(pageOf(s), "File:IMG_4410.jpg");
  assert.deepEqual(s.imgCredit, { author: "Unknown author", license: "Public domain", url: "https://commons.wikimedia.org/wiki/File:IMG_4410.jpg" });
});

test("strict kinds: a name match within 60 m, never a stranger's photo", async () => {
  assert.equal(STRICT_RADIUS_M, 60);
  assert.deepEqual(strictWords("The Lantern Arcade"), ["lantern", "arcade"]);
  assert.deepEqual(strictWords("The Bar"), [], "only venue-type words: nothing distinctive");
  // "Lantern Bar sign" (15 m) shares "lantern" but is someone else's bar; the description of
  // IMG 4410 names "Lantern Arcade", so that wins. The exact-title file at 70 m is too far.
  const arcade = await findCommonsPhoto(q("Lantern Arcade", "games"), { fetch: commons().fetch });
  assert.equal(pageOf(arcade), "File:IMG_4410.jpg");
  const bar = await findCommonsPhoto(q("Lantern Bar", "drinks"), { fetch: commons().fetch });
  assert.equal(pageOf(bar), "File:Lantern_Bar_sign.jpg");
  const violet = await findCommonsPhoto(q("The Violet Hour", "drinks"), { fetch: commons().fetch });
  assert.equal(pageOf(violet), "File:The_Violet_Hour%2C_Wicker_Park.jpg");

  // Nothing near carries the name: null, even with many free photos within 60 m.
  const stranger = await findCommonsPhoto(q("Kumiko", "drinks"), { fetch: commons().fetch });
  assert.deepEqual([stranger.img, stranger.imgCredit, stranger.status], [null, null, "ok"]);
  // Pushed 50 m further away, the arcade's own photos are out of range.
  const far = await findCommonsPhoto(q("Lantern Arcade", "class"), { fetch: commons({ shift: 50 }).fetch });
  assert.equal(far.img, null);

  // No distinctive words: no Commons call at all.
  const none = commons();
  assert.equal((await findCommonsPhoto(q("The Bar", "drinks"), { fetch: none.fetch })).img, null);
  assert.equal(none.calls.length, 0);
});

test("landmark kinds: name word within 100 m; outdoors alone falls back to a file within 40 m", async () => {
  assert.deepEqual([LANDMARK_RADIUS_M, OUTDOORS_NEAR_M], [100, 40]);
  assert.deepEqual(distinctiveWords("Millennium Park"), ["millennium"]);
  assert.deepEqual(landmarkMatch("Field Museum"), { words: ["field", "museum"], all: true }, "only venue-type words: all must match");
  // "Michigan Avenue ... from Cloud Gate" is a view from the place, not of it.
  assert.deepEqual(subjectWords("File:Michigan Avenue, Chicago, Illinois from Cloud Gate (1).jpg"), ["michigan", "avenue", "chicago", "illinois"]);

  // No file says "bean": outdoors takes the nearest clean file within 40 m (Reflections, 3 m),
  // skipping a Living-people photo at 1 m, a portrait at 2 m and a personality-rights busker at 4 m.
  const bean = await findCommonsPhoto(q("The Bean", "outdoors"), { fetch: commons().fetch });
  assert.equal(pageOf(bean), "File:Reflections_in_Chicago_(2639698358).jpg");
  // The 40 m fallback is for outdoors only.
  for (const kind of ["arts", "festival", "sports"] as const) {
    assert.equal((await findCommonsPhoto(q("The Bean", kind), { fetch: commons().fetch })).img, null, kind);
  }
  // Everything 40 m further out: no file is within 40 m, so no fallback...
  const shifted = await findCommonsPhoto(q("The Bean", "outdoors"), { fetch: commons({ shift: 40 }).fetch });
  assert.equal(shifted.img, null);
  // ...but a name match still counts up to 100 m (Cloud Gate, 2019 is now at 65 m).
  const named = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: commons({ shift: 40 }).fetch });
  assert.equal(pageOf(named), "File:Cloud_Gate%2C_Chicago_(2019).jpg");
  const tooFar = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: commons({ shift: 80 }).fetch });
  assert.equal(tooFar.img, null);
});

test("people, logos and maps are skipped", async () => {
  for (const title of ["File:Selfie at Cloud Gate.jpg", "File:Portrait of a stranger.jpg", "File:Our wedding, Millennium Park.jpg",
    "File:Billy Joel at Wrigley (1).jpg", "File:Cloud Gate logo.svg", "File:Park map.png", "File:Chicago Loop locator map.png", "File:Sign declaring closure of the Cloud Gate Plaza during Covid-19 pandemic.jpg"]) {
    assert.ok(suggestsPeopleLogoOrMap(title, "Cloud Gate"), title);
  }
  for (const title of ["File:Cloud Gate, Chicago (2019).jpg", "File:Jay Pritzker Pavilion Millennium Park Chicago 1.jpg", "File:Heritage at Millennium Park.jpg"]) {
    assert.ok(!suggestsPeopleLogoOrMap(title, "Millennium Park"), title);
  }
  assert.ok(!suggestsPeopleLogoOrMap("File:Girl and the Goat dining room.jpg", "Girl & the Goat"), "the place's own name words are not people");
  // Wrigley Field: "Billy Joel at Wrigley" (26 m, a concert) is skipped for the scoreboard at 40 m.
  const wrigley = await findCommonsPhoto(q("Wrigley Field", "sports"), { fetch: commons().fetch });
  assert.equal(pageOf(wrigley), "File:Wrigley_Field_(21173279894).jpg");
  // The SVG logo, the selfie and the map never even go to imageinfo.
  const { fetch, calls } = commons();
  await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch });
  const ids = (calls[1].url.searchParams.get("pageids") as string).split("|");
  for (const skipped of ["103", "104", "109", "110"]) assert.ok(!ids.includes(skipped), skipped);
});

test("a slow or busy Commons gives nulls, never an error", async () => {
  assert.equal(PHOTO_TIMEOUT_MS, 3000);
  const hang: FetchLike = (_input, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
  const never: FetchLike = () => new Promise(() => {});
  for (const slow of [hang, never]) {
    for (const opts of [{ geosearch: slow }, { imageinfo: slow }]) {
      const started = Date.now();
      const r = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: commons(opts).fetch, timeoutMs: 40 });
      assert.ok(Date.now() - started < 1000);
      assert.deepEqual(r, { img: null, imgCredit: null, status: "timeout" });
    }
  }
  const busy = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: commons({ geosearch: async () => Response.json(fixture("commons-busy.json")) }).fetch });
  assert.deepEqual(busy, { img: null, imgCredit: null, status: "error" }, "HTTP 200 with an API error body");
  const down = await findCommonsPhoto(q("Cloud Gate", "outdoors"), { fetch: commons({ imageinfo: async () => new Response("", { status: 503 }) }).fetch });
  assert.equal(down.status, "error");
});

// ---------------------------------------------------------------------------------------------
// GET /api/its-a-date/photo

const PHOTO_BASE = "https://koinophobialabs.com/api/its-a-date/photo";
const preq = (query: string, ip = "203.0.113.7") => new Request(`${PHOTO_BASE}?${query}`, { headers: { "x-real-ip": ip } });

function photoDeps(partial: Partial<PhotoDeps> & { fetch?: FetchLike; timeoutMs?: number } = {}) {
  const logs: string[] = [];
  const fake = commons();
  const fetch = partial.fetch ?? fake.fetch;
  const d: PhotoDeps = {
    find: cachedPhotoFinder({ fetch, cache: new SupplyCache<PhotoOutcome>(), timeoutMs: partial.timeoutMs }),
    limiter: new RateLimiter(),
    log: (line) => logs.push(line),
    ...partial,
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
// Supply integration

const venue = (i: number, name: string, kind: SupplyItem["kind"] = "drinks"): SupplyItem => ({
  id: `fsq:${i}`, src: "foursquare", type: "venue", name, kind, venue: name, area: null, lat: 41.8827, lng: -87.6233,
  start: null, end: null, price: null, img: null, imgCredit: null, url: `https://foursquare.com/v/x/${i}`, attr: "Powered by Foursquare",
});

test("supply: at most 8 lookups per response, in parallel; events keep their own image", async () => {
  assert.equal(MAX_PHOTO_LOOKUPS, 8);
  let active = 0;
  let peak = 0;
  const asked: string[] = [];
  const photos = async (query: PhotoQuery) => {
    asked.push(query.name);
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    return query.name === "The Violet Hour" ? { img: "https://upload.wikimedia.org/x/800px-v.jpg", imgCredit: { author: "A", license: "CC0", url: "https://commons.wikimedia.org/wiki/File:V.jpg" } } : { img: null, imgCredit: null };
  };
  const event: SupplyItem = { ...venue(0, "Show"), id: "tm:1", src: "ticketmaster", type: "event", img: "https://s1.ticketm.net/x.jpg" };
  const noPoint: SupplyItem = { ...venue(99, "Nowhere"), lat: null, lng: null };
  const items = [event, noPoint, venue(1, "The Violet Hour"), ...Array.from({ length: 10 }, (_, i) => venue(i + 2, `Spot ${i}`))];
  assert.equal(await attachPhotos(items, photos), 1);
  assert.equal(asked.length, 8);
  assert.ok(!asked.includes("Show") && !asked.includes("Nowhere"));
  assert.equal(peak, 8, "all eight run at once");
  assert.equal(items[0].img, "https://s1.ticketm.net/x.jpg");
  assert.equal(items[0].imgCredit, null);
  assert.equal(items[2].imgCredit?.license, "CC0");
  assert.equal(items.at(-1)?.imgCredit, null);
});

test("supply: Commons photos are attached to Foursquare venues, and a timeout leaves img null", async () => {
  const SUPPLY = "https://koinophobialabs.com/api/its-a-date/supply?lat=41.8781&lng=-87.6298&from=2026-12-04&to=2026-12-06&kinds=drinks";
  const supplyFixture = (name: string) => fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-supply", name), "utf8");
  const run = async (commonsFetch: FetchLike, timeoutMs?: number) => {
    const fetch: FetchLike = async (input, init) => (new URL(input).hostname === "commons.wikimedia.org"
      ? commonsFetch(input, init)
      : new Response(supplyFixture("foursquare-search.json"), { status: 200 }));
    const d: SupplyDeps = {
      fetch, env: { FOURSQUARE_API_KEY: "fsq-test-key" }, now: () => Date.parse("2026-12-04T15:00:00Z"),
      cache: new SupplyCache<SupplyResponse>(), limiter: new RateLimiter(), log: () => {},
      photos: cachedPhotoFinder({ fetch, cache: new SupplyCache<PhotoOutcome>(), timeoutMs }),
    };
    const started = Date.now();
    const response = await handleSupplyRequest(new Request(SUPPLY, { headers: { "x-real-ip": "203.0.113.7" } }), d);
    return { response, ms: Date.now() - started, data: (await response.json()) as SupplyResponse };
  };
  const { data } = await run(commons().fetch);
  const violet = data.items.find((i) => i.name === "The Violet Hour") as SupplyItem;
  assert.match(violet.img as string, /^https:\/\/upload\.wikimedia\.org\//);
  assert.deepEqual(violet.imgCredit, { author: "Bar Fan", license: "CC BY-SA 3.0", url: "https://commons.wikimedia.org/wiki/File:The_Violet_Hour%2C_Wicker_Park.jpg" });
  const other = data.items.find((i) => i.name !== "The Violet Hour") as SupplyItem;
  assert.deepEqual([other.img, other.imgCredit], [null, null]);

  const slow = await run(() => new Promise(() => {}), 30);
  assert.equal(slow.response.status, 200);
  assert.ok(slow.ms < 2000);
  assert.ok(slow.data.items.length > 0);
  assert.ok(slow.data.items.every((i) => i.img === null && i.imgCredit === null));
  assert.equal(slow.data.sources.foursquare, "ok", "a photo timeout is not a source failure");
});
