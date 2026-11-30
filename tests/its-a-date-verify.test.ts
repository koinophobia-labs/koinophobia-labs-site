// It's a Date place verify (date-planner playtest/FIXES-BUILD-11.md A3). Handwritten Foursquare
// fixtures; the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import { FSQ } from "../lib/its-a-date-supply/date-worthy";
import type { FetchLike } from "../lib/its-a-date-supply/types";
import {
  SIT_DOWN_IDS, VERIFY_CACHE_CONTROL, VERIFY_MATCH_CACHE_CONTROL, VERIFY_FIELDS, VERIFY_UNSURE_IDS, classifyPlace, handleVerifyRequest, nameSimilarity,
  parseVerifyQuery, type VerifyOutcome, type VerifyResult,
} from "../lib/its-a-date-supply/verify";

const FIXTURES = path.join(__dirname, "fixtures", "its-a-date-verify");
const fixture = (file: string) => fs.readFileSync(path.join(FIXTURES, file), "utf8");
const KEY = "fsq-test-key";

function harness(file: string | null, opts: { env?: Record<string, string | undefined>; limiter?: RateLimiter } = {}) {
  const calls: URL[] = [];
  const headers: Record<string, string>[] = [];
  const logs: string[] = [];
  const fetch: FetchLike = async (input, init) => {
    calls.push(new URL(input));
    headers.push(init?.headers ?? {});
    if (file === null) return new Response("{}", { status: 500 });
    return new Response(fixture(file), { status: 200 });
  };
  const deps = {
    fetch,
    env: opts.env ?? { FOURSQUARE_API_KEY: KEY },
    cache: new SupplyCache<VerifyOutcome>(),
    limiter: opts.limiter ?? new RateLimiter(),
    log: (line: string) => logs.push(line),
  };
  const ask = async (name: string, lat = "47.60621234", lng = "-122.34210987") => {
    const url = `https://koinophobialabs.com/api/its-a-date/verify?${new URLSearchParams({ name, lat, lng })}`;
    const response = await handleVerifyRequest(new Request(url, { headers: { "x-real-ip": "203.0.113.7" } }), deps);
    return { response, body: (await response.json()) as VerifyResult };
  };
  return { ask, calls, headers, logs };
}

test("Torchy's Tacos (taco + chain), Chopstickers (dumplings) and Bowls and Noodles (ramen + chain) never lead", async () => {
  for (const [name, file] of [["Torchy's Tacos", "torchys-tacos.json"], ["Chopstickers", "chopstickers.json"], ["Bowls and Noodles", "bowls-and-noodles.json"]]) {
    const { body } = await harness(file).ask(name);
    assert.equal(body.match, true, name);
    assert.ok(body.dateWorthy === "unsure" || body.dateWorthy === "drop", `${name}: ${body.dateWorthy}`);
    assert.equal(body.tableService, "no", name);
  }
  const torchys = (await harness("torchys-tacos.json").ask("Torchy's Tacos")).body;
  assert.deepEqual(torchys, {
    v: 1, match: true, name: "Torchy's Tacos", categories: ["Taco Restaurant"], chain: true, chainName: "Torchy's Tacos",
    tableService: "no", dateWorthy: "unsure", reason: "unsure_not_lead",
  });
  const bowls = (await harness("bowls-and-noodles.json").ask("Bowls and Noodles")).body;
  assert.equal(bowls.name, "Bowls & Noodles", "& and 'and' normalise the same way");
  assert.equal(bowls.chain, true);
  // Chopstickers' search also returns Elliott's 140 m away: the name decides.
  assert.equal((await harness("chopstickers.json").ask("Chopstickers")).body.name, "Chopstickers");
});

test("Elliott's Oyster House (Seafood Restaurant) is keep with table service, even next to Torchy's", async () => {
  const { response, body } = await harness("elliotts-oyster-house.json").ask("Elliotts Oyster House");
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    v: 1, match: true, name: "Elliott's Oyster House", categories: ["Seafood Restaurant"], chain: false, chainName: null,
    tableService: "yes", dateWorthy: "keep", reason: "sit_down",
  });
  // WO-0366: a match carries Foursquare fields, which a self-service account may not cache.
  assert.equal(response.headers.get("cache-control"), VERIFY_MATCH_CACHE_CONTROL);
  assert.equal(VERIFY_MATCH_CACHE_CONTROL, "no-store");
  assert.equal(VERIFY_CACHE_CONTROL, "s-maxage=2592000, stale-while-revalidate", "no-match answers keep 30 days at the edge");
});

test("Starbucks is second tier", async () => {
  const { body } = await harness("starbucks.json").ask("Starbucks");
  assert.equal(body.dateWorthy, "second");
  assert.equal(body.reason, "second_tier_chain");
  assert.equal(body.chainName, "Starbucks");
});

test("Gibsons (a sit-down steakhouse chain, not on secondTierChains) is second, with table service", async () => {
  const { body } = await harness("gibsons.json").ask("Gibsons Bar & Steakhouse", "41.9004", "-87.6280");
  assert.deepEqual(body, {
    v: 1, match: true, name: "Gibsons Bar & Steakhouse", categories: ["Steakhouse"], chain: true, chainName: "Gibsons Restaurant Group",
    tableService: "yes", dateWorthy: "second", reason: "second_tier_chain",
  });
});

test("no match within 150 m (or no similar name) is match:false and unsure", async () => {
  const { response, body } = await harness("no-match.json").ask("Lantern Tavern");
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    v: 1, match: false, name: null, categories: [], chain: false, chainName: null, tableService: "unknown", dateWorthy: "unsure", reason: "no_match",
  });
});

test("the request: name, point at 4 decimals, 150 m, limit 5, Pro fields only, service key header", async () => {
  const h = harness("elliotts-oyster-house.json");
  await h.ask("Elliott's Oyster House");
  assert.equal(h.calls.length, 1);
  const call = h.calls[0];
  assert.equal(call.origin + call.pathname, "https://places-api.foursquare.com/places/search");
  assert.equal(call.searchParams.get("query"), "Elliott's Oyster House");
  assert.equal(call.searchParams.get("ll"), "47.6062,-122.3421");
  assert.equal(call.searchParams.get("radius"), "150");
  assert.equal(call.searchParams.get("limit"), "5");
  assert.equal(call.searchParams.get("fields"), VERIFY_FIELDS);
  for (const field of ["categories", "chains", "location", "distance"]) assert.ok(VERIFY_FIELDS.split(",").includes(field), field);
  for (const premium of ["rating", "price", "photos", "hours", "tips", "popularity", "tel", "website", "menu"]) {
    assert.ok(!VERIFY_FIELDS.split(",").includes(premium), premium);
  }
  assert.equal(h.headers[0].authorization, `Bearer ${KEY}`);
  assert.ok(h.headers[0]["x-places-api-version"]);
});

test("WO-0366: a match is never cached (Foursquare fields); a no-match is cached per (name, rounded point)", async () => {
  const h = harness("elliotts-oyster-house.json");
  await h.ask("Elliott's Oyster House", "47.60621", "-122.34211");
  await h.ask("ELLIOTT'S  oyster house", "47.606209", "-122.342109");
  assert.equal(h.calls.length, 2, "a match asks Foursquare every time");
  assert.match(h.logs[1], /"cache":"miss"/);
  const none = harness("no-match.json");
  await none.ask("Lantern Tavern", "47.60621", "-122.34211");
  const again = await none.ask("LANTERN  tavern", "47.606209", "-122.342109");
  assert.equal(none.calls.length, 1, "no match has no Foursquare fields, so it is cached");
  assert.match(none.logs[1], /"cache":"hit"/);
  assert.equal(again.response.headers.get("cache-control"), VERIFY_CACHE_CONTROL);
});

test("no key: 200 with match:false and reason no_key, and Foursquare is never called", async () => {
  const h = harness("starbucks.json", { env: {} });
  const { response, body } = await h.ask("Starbucks");
  assert.equal(response.status, 200);
  assert.equal(body.match, false);
  assert.equal(body.reason, "no_key");
  assert.equal(h.calls.length, 0);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("a Foursquare failure is unsure with a short cache", async () => {
  const { response, body } = await harness(null).ask("Starbucks");
  assert.equal(response.status, 200);
  assert.equal(body.match, false);
  assert.equal(body.reason, "error");
  assert.equal(body.dateWorthy, "unsure");
  assert.match(response.headers.get("cache-control") ?? "", /s-maxage=300/);
});

test("supply's per-IP rate limit; bad input is 400", async () => {
  const h = harness("starbucks.json", { limiter: new RateLimiter(2) });
  assert.equal((await h.ask("Starbucks")).response.status, 200);
  assert.equal((await h.ask("Starbucks")).response.status, 200);
  const limited = (await h.ask("Starbucks")).response;
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get("retry-after"));
  assert.equal((await harness("starbucks.json").ask("", "47.6", "-122.3")).response.status, 400);
  assert.equal((await harness("starbucks.json").ask("Starbucks", "abc", "-122.3")).response.status, 400);
  const parsed = parseVerifyQuery(new URLSearchParams({ name: "x".repeat(200), lat: "47.606249", lng: "-122.34" }));
  assert.ok(parsed.ok && parsed.query.name.length === 80 && parsed.query.lat === 47.6062);
});

test("logs never carry names, coordinates or the client address", async () => {
  const h = harness("elliotts-oyster-house.json");
  await h.ask("Elliott's Oyster House");
  await h.ask("");
  for (const line of h.logs) {
    assert.ok(!/elliott|oyster|47\.6|122\.3|203\.0/i.test(line), line);
  }
});

test("classification rules: hard chains drop, sit-down beats counter, unlisted chains are unconfirmed", () => {
  const place = (name: string, ids: string[], chains: string[] = []) =>
    classifyPlace({ name, categories: ids.map((id) => ({ fsq_category_id: id, name: id })), chains: chains.map((n) => ({ name: n })) });
  assert.equal(place("Chipotle Mexican Grill", [FSQ.burrito], ["Chipotle"]).dateWorthy, "drop");
  assert.equal(place("Jim's", [FSQ.fastFood]).reason, "fast_food");
  assert.equal(place("Wok To Go", [FSQ.noodle]).reason, "takeout_only");
  assert.equal(place("Corner Sandwiches", [FSQ.sandwichSpot]).dateWorthy, "drop", "Sandwich Spot is on the shared drop list");
  assert.equal(place("Mystery", []).reason, "no_category");
  // A pizzeria that is also an Italian restaurant has a sit-down signal.
  const pizza = place("Spacca Napoli", [FSQ.pizzeria, FSQ.italian]);
  assert.deepEqual([pizza.dateWorthy, pizza.tableService], ["keep", "yes"]);
  assert.equal(place("Pequod's Pizza", [FSQ.pizzeria]).dateWorthy, "unsure");
  assert.equal(place("Poke Bar", [FSQ.poke]).dateWorthy, "unsure");
  // A sit-down chain that isn't on secondTierChains is second tier: a real date, behind independents.
  const gibsons = place("Gibsons Bar & Steakhouse", [FSQ.steakhouse], ["Gibsons Restaurant Group"]);
  assert.deepEqual([gibsons.dateWorthy, gibsons.reason, gibsons.tableService], ["second", "second_tier_chain", "yes"]);
  const rpm = place("RPM Italian", [FSQ.italian], ["RPM Restaurants"]);
  assert.deepEqual([rpm.dateWorthy, rpm.reason], ["second", "second_tier_chain"]);
  // A chain with no sit-down category stays unconfirmed.
  const unlisted = place("Lou Malnati's", ["4bf58dd8d48988d1c1941735"], ["Lou Malnati's Pizzeria"]);
  assert.deepEqual([unlisted.dateWorthy, unlisted.reason, unlisted.tableService], ["unsure", "chain_unconfirmed", "unknown"]);
  assert.equal(place("Olive Garden Italian Kitchen", [FSQ.italian], ["Olive Garden"]).dateWorthy, "second");
  assert.equal(place("Buffalo Wild Wings", [FSQ.bar], ["Buffalo Wild Wings"]).dateWorthy, "second", "v4: second tier");
  const mexican = place("La Casa de Samuel", ["4bf58dd8d48988d1c1941735"]);
  assert.deepEqual([mexican.dateWorthy, mexican.tableService], ["keep", "unknown"]);
  for (const id of [FSQ.taco, FSQ.dumpling, FSQ.ramen, FSQ.noodle, FSQ.burgerJoint, FSQ.pizzeria, FSQ.poke]) {
    assert.ok(VERIFY_UNSURE_IDS.has(id) && !SIT_DOWN_IDS.has(id), id);
  }
  for (const id of [FSQ.steakhouse, FSQ.seafood, FSQ.italian, FSQ.wineBar, FSQ.cocktailBar]) assert.ok(SIT_DOWN_IDS.has(id), id);
  for (const id of [...SIT_DOWN_IDS, ...VERIFY_UNSURE_IDS]) assert.match(id, /^[0-9a-f]{24}$/);
});

test("name similarity", () => {
  assert.equal(nameSimilarity("Elliott's Oyster House", "Elliotts Oyster House"), 1);
  assert.equal(nameSimilarity("Starbucks", "Starbucks Pike Place"), 1);
  assert.ok(nameSimilarity("Lantern Tavern", "Pike Place Chowder") < 0.5);
});
