// It's a Date place summary (date-planner shared/PLACE-SUMMARY.md). Handwritten Foursquare and Google
// Places (New) fixtures in the documented response shapes and a mocked model; the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import {
  GOOGLE_DETAILS_FIELDS, GOOGLE_SEARCH_FIELDS, readReviewSummary,
} from "../lib/its-a-date-supply/google-places";
import {
  BULLET_COUNT, CURATED_SPOT_COUNT, CURATED_SPOTS, MAX_BULLET_WORDS, SUMMARY_CACHE_CONTROL, SUMMARY_NO_STORE, buildFacts, checkBullet, clause,
  factBullets, findCuratedSpot, finalizeBullets, handleSummaryRequest, parseSummaryQuery, wordCount,
  type BulletOutcome, type SummaryResponse,
} from "../lib/its-a-date-supply/summary";
import { SYSTEM_PROMPT, type BulletModel, type ModelInput } from "../lib/its-a-date-supply/summary-model";
import type { FetchLike } from "../lib/its-a-date-supply/types";
import type { VerifyOutcome } from "../lib/its-a-date-supply/verify";

const FIXTURES = path.join(__dirname, "fixtures", "its-a-date-summary");
const fixture = (file: string) => fs.readFileSync(path.join(FIXTURES, file), "utf8");
const ALL_KEYS = { FOURSQUARE_API_KEY: "fsq-test", GOOGLE_PLACES_API_KEY: "g-test", ANTHROPIC_API_KEY: "a-test" };
// Tre Dita, Chicago (lib/its-a-date-ideas/spots/chicago.json).
const TRE_DITA = { name: "Tre Dita", lat: "41.887264", lng: "-87.617133" };

const GOOD_BULLETS = [
  { text: "Tuscan pasta and steak inside the St. Regis", facts: ["why"] },
  { text: "Dressy and polished, a little buzz", facts: ["vibe"] },
  { text: "$$$$, so save it for a splurge", facts: ["price"] },
  { text: "Best at dinner, with the river outside", facts: ["best", "why"] },
  { text: "Italian sit-down with table service", facts: ["fsqCategories", "fsqService"] },
];

interface Opts {
  env?: Record<string, string | undefined>;
  model?: BulletModel;
  details?: string;
  search?: string;
  limiter?: RateLimiter;
  fail?: "google" | "fsq";
}

function harness(opts: Opts = {}) {
  const calls: { url: URL; method: string; headers: Record<string, string>; body?: string }[] = [];
  const logs: string[] = [];
  const modelCalls: ModelInput[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    calls.push({ url, method: init?.method ?? "GET", headers: init?.headers ?? {}, body: init?.body });
    if (url.hostname === "places-api.foursquare.com") {
      return opts.fail === "fsq" ? new Response("{}", { status: 500 }) : new Response(fixture("fsq-tre-dita.json"), { status: 200 });
    }
    if (url.hostname === "places.googleapis.com") {
      if (opts.fail === "google") return new Response("{}", { status: 503 });
      if (url.pathname.endsWith(":searchText")) return new Response(fixture(opts.search ?? "google-text-search.json"), { status: 200 });
      return new Response(fixture(opts.details ?? "google-details.json"), { status: 200 });
    }
    throw new Error(`unexpected host ${url.hostname}`);
  };
  const model: BulletModel = async (input, o) => {
    modelCalls.push(input);
    assert.equal(o.apiKey, "a-test");
    return opts.model ? opts.model(input, o) : GOOD_BULLETS;
  };
  const deps = {
    fetch,
    env: opts.env ?? ALL_KEYS,
    limiter: opts.limiter ?? new RateLimiter(),
    bullets: new SupplyCache<BulletOutcome>(),
    places: new SupplyCache<VerifyOutcome>(),
    placeIds: new SupplyCache<string | null>(),
    model,
    log: (line: string) => logs.push(line),
  };
  const ask = async (params: Record<string, string> = TRE_DITA) => {
    const url = `https://koinophobialabs.com/api/its-a-date/summary?${new URLSearchParams(params)}`;
    const response = await handleSummaryRequest(new Request(url, { headers: { "x-real-ip": "203.0.113.7" } }), deps);
    return { response, body: (await response.json()) as SummaryResponse };
  };
  return { ask, calls, logs, modelCalls };
}

const status = (body: SummaryResponse, id: string) => body.sources.find((s) => s.id === id)?.status;

function assertBulletRules(bullets: string[]) {
  for (const b of bullets) {
    assert.ok(wordCount(b) <= MAX_BULLET_WORDS, `too long: ${b}`);
    assert.ok(wordCount(b) >= 1);
    assert.doesNotMatch(b, /\n/);
  }
  assert.equal(new Set(bullets.map((b) => b.toLowerCase())).size, bullets.length, "duplicate bullet");
}

// ---------------------------------------------------------------------------------------------

test("curated spots: all 563 open spots are indexed and match by name and point", () => {
  assert.equal(CURATED_SPOT_COUNT, 563);
  assert.equal(findCuratedSpot({ name: "Tre Dita", lat: 41.8873, lng: -87.6171 })?.id, "chicago-tre-dita");
  assert.equal(findCuratedSpot({ name: "tre dita", lat: 41.8873, lng: -87.6171 })?.id, "chicago-tre-dita");
  // Far from its point: not the same place.
  assert.equal(findCuratedSpot({ name: "Tre Dita", lat: 41.95, lng: -87.6171 }), null);
  // Anelya has no point in the spot file: same city is enough, another city is not.
  assert.equal(findCuratedSpot({ name: "Anelya", lat: 41.94, lng: -87.7 })?.id, "chicago-anelya");
  assert.equal(findCuratedSpot({ name: "Anelya", lat: 33.75, lng: -84.39 }), null);
});

test("query: name, lat and lng required; kind is a short word; google is 0 or 1", () => {
  assert.equal(parseSummaryQuery(new URLSearchParams({ lat: "1", lng: "2" })).ok, false);
  assert.equal(parseSummaryQuery(new URLSearchParams({ ...TRE_DITA, kind: "<script>" })).ok, false);
  assert.equal(parseSummaryQuery(new URLSearchParams({ ...TRE_DITA, google: "yes" })).ok, false);
  const ok = parseSummaryQuery(new URLSearchParams({ ...TRE_DITA, kind: "Food", google: "0" }));
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.query.kind, "food");
    assert.equal(ok.query.google, false);
    assert.equal(ok.query.lat, 41.8873);
  }
});

test("full answer: 5 checked bullets, Google's summary unmodified with its attribution, no-store", async () => {
  const h = harness();
  const { response, body } = await h.ask();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), SUMMARY_NO_STORE);
  assert.equal(body.status, "ok");
  assert.equal(body.bullets.length, BULLET_COUNT);
  assert.deepEqual(body.bullets, GOOD_BULLETS.map((b) => b.text));
  assertBulletRules(body.bullets);
  assert.equal(body.attribution, "Powered by Foursquare");
  assert.deepEqual(body.sources, [
    { id: "curated", status: "ok" }, { id: "foursquare", status: "ok" }, { id: "model", status: "ok" }, { id: "google", status: "ok" },
  ]);
  const details = JSON.parse(fixture("google-details.json"));
  assert.ok(body.google);
  assert.equal(body.google.summary, details.reviewSummary.text.text);
  assert.equal(body.google.disclosure, "Summarized with Gemini");
  assert.equal(body.google.attribution.provider, "Google Maps");
  assert.equal(body.google.attribution.heading, "Review summary");
  assert.equal(body.google.attribution.seeReviews.url, details.reviewSummary.reviewsUri);
  assert.equal(body.google.attribution.report.url, details.reviewSummary.flagContentUri);
  assert.equal(body.google.attribution.about.url, "https://support.google.com/local-listings/answer/9851099");
});

test("Google calls: Text Search asks for the place ID only, Details for the review summary", async () => {
  const h = harness();
  await h.ask();
  const google = h.calls.filter((c) => c.url.hostname === "places.googleapis.com");
  assert.equal(google.length, 2);
  assert.equal(google[0].method, "POST");
  assert.equal(google[0].headers["x-goog-fieldmask"], GOOGLE_SEARCH_FIELDS);
  assert.equal(GOOGLE_SEARCH_FIELDS, "places.id");
  assert.equal(google[0].headers["x-goog-api-key"], "g-test");
  const search = JSON.parse(google[0].body ?? "{}");
  assert.equal(search.textQuery, "Tre Dita");
  assert.equal(search.locationBias.circle.radius, 150);
  assert.equal(google[1].method, "GET");
  assert.equal(google[1].url.pathname, "/v1/places/ChIJN1t_tDeuEmsRUsoyG83frY4");
  assert.equal(google[1].headers["x-goog-fieldmask"], GOOGLE_DETAILS_FIELDS);
  // The key travels in a header, never in a URL.
  assert.ok(google.every((c) => !c.url.search.includes("g-test")));
});

test("Google content never reaches the model, and only the place ID is reused", async () => {
  const h = harness();
  await h.ask();
  await h.ask();
  // Tre Dita's bullets use Foursquare facts, which may not be cached (#106), so the model runs each time.
  assert.equal(h.modelCalls.length, 2, "bullets built from Foursquare facts are not cached");
  const sent = JSON.stringify(h.modelCalls[0]);
  assert.doesNotMatch(sent, /People say|Gemini|google/i);
  assert.ok(h.modelCalls[0].facts.every((f) => f.source !== ("google" as string)));
  const google = h.calls.filter((c) => c.url.hostname === "places.googleapis.com");
  // Second request: no new Text Search (place ID cached) but a fresh Details call (summary not cached).
  assert.deepEqual(google.map((c) => c.method), ["POST", "GET", "GET"]);
});

test("google=0: bullets only, no Google calls, cached 30 days at the edge", async () => {
  const h = harness();
  const { response, body } = await h.ask({ ...TRE_DITA, google: "0" });
  assert.equal(body.google, null);
  assert.equal(status(body, "google"), "skipped");
  assert.equal(response.headers.get("cache-control"), SUMMARY_CACHE_CONTROL);
  assert.equal(h.calls.filter((c) => c.url.hostname === "places.googleapis.com").length, 0);
  assert.equal(body.bullets.length, 5);
});

test("no_key: no Anthropic key gives 200 with fact bullets and no model call, never cached", async () => {
  const h = harness({ env: { FOURSQUARE_API_KEY: "fsq-test" } });
  const { response, body } = await h.ask();
  assert.equal(response.status, 200);
  assert.equal(body.status, "no_key");
  assert.equal(status(body, "model"), "no_key");
  assert.equal(status(body, "google"), "no_key");
  assert.equal(body.google, null);
  assert.equal(h.modelCalls.length, 0);
  assert.equal(response.headers.get("cache-control"), SUMMARY_NO_STORE);
  assert.equal(body.bullets.length, 5);
  assertBulletRules(body.bullets);
  assert.equal(body.bullets[0], "Tuscan pasta and steak in the St. Regis");
});

test("no keys at all: still 200 with curated bullets only", async () => {
  const h = harness({ env: {} });
  const { response, body } = await h.ask({ ...TRE_DITA, google: "0" });
  assert.equal(response.status, 200);
  assert.equal(body.status, "no_key");
  assert.equal(status(body, "foursquare"), "no_key");
  assert.equal(h.calls.length, 0);
  assert.ok(body.bulletSources.every((s) => s === "curated"));
  assert.equal(body.attribution, null);
  assert.equal(body.bullets.length, 5);
  assert.equal(response.headers.get("cache-control"), SUMMARY_NO_STORE);
});

test("bad model bullets are dropped and refilled from the facts", async () => {
  const h = harness({
    model: async () => [
      { text: "Tuscan pasta and steak inside the St. Regis", facts: ["why"] },
      { text: "Mains run about $45 a plate, worth every single bite", facts: ["price"] }, // invented number
      { text: "This is a very long bullet that goes well past the twelve word limit set", facts: ["vibe"] },
      { text: "Award-winning wine list", facts: ["michelin"] }, // unknown fact id
      { text: "Rated highly on Google", facts: ["why"] }, // mentions Google
      { text: "Tuscan pasta and steak inside the St. Regis", facts: ["why"] }, // duplicate
    ],
  });
  const { body } = await h.ask({ ...TRE_DITA, google: "0" });
  assert.equal(body.bullets.length, 5);
  assertBulletRules(body.bullets);
  assert.equal(body.bullets[0], "Tuscan pasta and steak inside the St. Regis");
  assert.ok(!body.bullets.some((b) => /\$45|Award|Google/.test(b)));
  assert.equal(status(body, "model"), "ok");
});

test("model failure or refusal: fact bullets, short cache", async () => {
  const failing = harness({ model: async () => { throw new Error("overloaded"); } });
  const a = await failing.ask({ ...TRE_DITA, google: "0" });
  assert.equal(status(a.body, "model"), "error");
  assert.equal(a.body.bullets.length, 5);
  assert.equal(a.response.headers.get("cache-control"), "s-maxage=300, stale-while-revalidate");
  const refusing = harness({ model: async () => null });
  const b = await refusing.ask({ ...TRE_DITA, google: "0" });
  assert.equal(status(b.body, "model"), "fallback");
  assert.equal(b.body.bullets.length, 5);
});

test("Google: no summary, another place, or an outage all give google null and keep the bullets", async () => {
  const none = await harness({ details: "google-details-no-summary.json" }).ask();
  assert.equal(none.body.google, null);
  assert.equal(status(none.body, "google"), "no_summary");
  const other = await harness({ details: "google-details-other-place.json" }).ask();
  assert.equal(other.body.google, null);
  assert.equal(status(other.body, "google"), "no_match");
  const empty = await harness({ search: "google-text-search-empty.json" }).ask();
  assert.equal(status(empty.body, "google"), "no_match");
  const down = await harness({ fail: "google" }).ask();
  assert.equal(down.body.google, null);
  assert.equal(status(down.body, "google"), "error");
  assert.equal(down.body.bullets.length, 5);
});

test("readReviewSummary needs the summary, disclosure and both Google links", () => {
  const details = JSON.parse(fixture("google-details.json"));
  assert.ok(readReviewSummary(details));
  for (const drop of ["disclosureText", "flagContentUri", "reviewsUri"]) {
    const copy = structuredClone(details);
    delete copy.reviewSummary[drop];
    assert.equal(readReviewSummary(copy), null, drop);
  }
  const offsite = structuredClone(details);
  offsite.reviewSummary.reviewsUri = "https://evil.example/maps";
  assert.equal(readReviewSummary(offsite), null);
});

test("live place with no curated entry: Foursquare facts only, fewer than 5 rather than padding", async () => {
  const h = harness({ model: async () => null });
  const { body } = await h.ask({ name: "Tre Dita", lat: "40.7128", lng: "-74.0060", kind: "food", google: "0" });
  assert.equal(status(body, "curated"), "no_match");
  assert.ok(body.bullets.length >= 1 && body.bullets.length <= 5);
  assertBulletRules(body.bullets);
  assert.ok(body.bulletSources.every((s) => s !== "curated"));
});

test("unknown place with no facts: no bullets, no model call", async () => {
  const h = harness({ env: { ANTHROPIC_API_KEY: "a-test" } });
  const { body } = await h.ask({ name: "Nowhere Place", lat: "10", lng: "10", google: "0" });
  assert.deepEqual(body.bullets, []);
  assert.equal(status(body, "model"), "no_facts");
  assert.equal(h.modelCalls.length, 0);
});

test("logs never carry the name, coordinates or client address", async () => {
  const h = harness();
  await h.ask();
  await h.ask({ ...TRE_DITA, lat: "nope" });
  const all = h.logs.join("\n");
  assert.doesNotMatch(all, /Tre Dita|tre dita|41\.88|87\.61|203\.0\.113/i);
  assert.match(all, /"event":"served"/);
  assert.match(all, /"event":"bad_input"/);
});

test("rate limited like the supply routes", async () => {
  const h = harness({ limiter: new RateLimiter(1, 60_000) });
  assert.equal((await h.ask({ ...TRE_DITA, google: "0" })).response.status, 200);
  const limited = await h.ask({ ...TRE_DITA, google: "0" });
  assert.equal(limited.response.status, 429);
  assert.ok(Number(limited.response.headers.get("retry-after")) > 0);
});

test("bullet rules: every fact bullet for every curated spot is 12 words or fewer, 5 per spot", () => {
  let short = 0;
  for (const spot of CURATED_SPOTS) {
    const bullets = factBullets(spot, null, buildFacts(spot, null, null)).slice(0, BULLET_COUNT);
    assertBulletRules(bullets.map((b) => b.text));
    if (bullets.length < BULLET_COUNT) short += 1;
  }
  assert.equal(short, 0, "every curated spot has 5 fact bullets even with no keys");
  assert.equal(clause("One two three four five six seven eight nine ten eleven twelve thirteen"), null);
  assert.equal(clause("Short first part, then a much longer tail that runs on and on"), "Short first part");
});

test("checkBullet and finalizeBullets: traceable, capped at 5", () => {
  const facts = buildFacts(findCuratedSpot({ name: "Tre Dita", lat: 41.8873, lng: -87.6171 }), null, null);
  assert.ok(checkBullet({ text: "$$$$, a splurge", facts: ["price"] }, facts));
  assert.equal(checkBullet({ text: "$$$$, a splurge", facts: ["why"] }, facts), null, "$ not in the cited fact");
  assert.equal(checkBullet({ text: "Great pasta", facts: [] }, facts), null);
  const many = Array.from({ length: 8 }, (_, i) => ({ text: `Distinct bullet number ${["one", "two", "three", "four", "five", "six", "seven", "eight"][i]}`, facts: ["why"] }));
  assert.equal(finalizeBullets(many, [], facts).length, 5);
});

test("system prompt states the hard rules", () => {
  assert.match(SYSTEM_PROMPT, /12 words or fewer/);
  assert.match(SYSTEM_PROMPT, /Use only the given facts/);
  assert.match(SYSTEM_PROMPT, /first date/);
});
