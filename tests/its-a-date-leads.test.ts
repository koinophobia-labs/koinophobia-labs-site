// It's a Date build 12, site section S (date-planner playtest/FIXES-BUILD-12.md S1-S5): adult and
// non-venue drops, stricter /verify names, the /leads pool, the tighter shelf food filter and
// full-name venue photos. Fixtures are live-shaped (see each file's _about); the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import { CommonsGate, findCommonsPhoto, fullNameWords, ruleFor, titleHasFullName, type PhotoQuery } from "../lib/its-a-date-supply/commons";
import { FSQ, hardDropReason, isBlockedChain, judgeFoursquarePlace } from "../lib/its-a-date-supply/date-worthy";
import { FSQ_V5_CATEGORY_IDS } from "../lib/its-a-date-supply/fsq-categories";
import { shelfTier } from "../lib/its-a-date-supply/foursquare";
import {
  LEADS_CACHE_CONTROL, LEADS_FIELDS, MAX_LEADS, handleLeadsRequest, parseLeadsQuery, type LeadsResponse,
} from "../lib/its-a-date-supply/leads";
import { handleSupplyRequest } from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyResponse } from "../lib/its-a-date-supply/types";
import { classifyPlace, handleVerifyRequest, pickMatch, type VerifyOutcome, type VerifyResult } from "../lib/its-a-date-supply/verify";

const FIXTURES = path.join(__dirname, "fixtures");
const read = (rel: string) => fs.readFileSync(path.join(FIXTURES, rel), "utf8");
const KEY = "fsq-test-key";
const ip = { "x-real-ip": "203.0.113.11" };

async function verify(name: string, file: string, lat: string, lng: string): Promise<VerifyResult> {
  const fetch: FetchLike = async () => new Response(read(`its-a-date-verify/${file}`), { status: 200 });
  const response = await handleVerifyRequest(
    new Request(`https://koinophobialabs.com/api/its-a-date/verify?${new URLSearchParams({ name, lat, lng })}`, { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, cache: new SupplyCache<VerifyOutcome>(), limiter: new RateLimiter(), log: () => {} },
  );
  assert.equal(response.status, 200);
  return (await response.json()) as VerifyResult;
}

const cat = (id: string, name: string) => ({ fsq_category_id: id, name });
const STRIP_CLUB = cat(FSQ_V5_CATEGORY_IDS["Strip Club"][0], "Strip Club");
const HOOKAH = cat(FSQ_V5_CATEGORY_IDS["Hookah Bar"][0], "Hookah Bar");
const STRUCTURE = cat(FSQ_V5_CATEGORY_IDS["Structure"][0], "Structure");
const COCKTAIL = cat(FSQ.cocktailBar, "Cocktail Bar");

// ---------------------------------------------------------------------------------------------
// S1: adult venues and non-venues

test("S1: Magic City (Strip Club, Cocktail Bar) is drop, reason adult, with no table-service claim", async () => {
  const body = await verify("Magic City", "magic-city.json", "33.7516", "-84.3963");
  assert.equal(body.match, true);
  assert.equal(body.name, "Magic City");
  assert.deepEqual(body.categories, ["Strip Club", "Cocktail Bar"]);
  assert.equal(body.dateWorthy, "drop");
  assert.equal(body.reason, "adult");
  assert.equal(body.tableService, "unknown");
});

test("S1: the Roanoke building is drop, reason not_a_venue", async () => {
  const body = await verify("Roanoke", "roanoke-building.json", "41.8796", "-87.6321");
  assert.equal(body.dateWorthy, "drop");
  assert.equal(body.reason, "not_a_venue");
  assert.equal(body.name, "Roanoke Building");
  assert.deepEqual(body.categories, ["Structure"]);
});

test("S1: adult and non-venue rules, by category id or name, and the hookah and building exceptions", () => {
  const p = (name: string, categories: object[]) => ({ name, categories, chains: [] });
  assert.equal(classifyPlace(p("Pink Pony", [STRIP_CLUB])).reason, "adult");
  assert.equal(classifyPlace(p("Somewhere", [{ name: "Strip Club" }])).reason, "adult", "the category name alone counts");
  assert.equal(classifyPlace(p("Pleasers Gentlemen's Club", [COCKTAIL])).reason, "adult", "adult name pattern");
  for (const n of ["Casino", "Adult Store", "Betting Shop", "Vape Store"]) {
    assert.equal(classifyPlace(p("X", [cat(FSQ_V5_CATEGORY_IDS[n][0], n)])).reason, "adult", n);
  }
  assert.equal(classifyPlace(p("Cloud 9 Hookah Lounge", [HOOKAH])).reason, "adult", "hookah-only");
  assert.notEqual(classifyPlace(p("Byblos", [HOOKAH, cat(FSQ.tapas, "Tapas Restaurant")])).dateWorthy, "drop", "hookah with real dining is judged as dining");
  const OFFICE_BUILDING = "63be6904847c3692a84b9b76"; // a child of Office
  assert.ok(FSQ_V5_CATEGORY_IDS.Office.includes(OFFICE_BUILDING), "children are included");
  for (const [n, id] of [["Office Building", OFFICE_BUILDING], ...["Government Building", "Residential Building", "Parking", "Bank", "Landmark Building"].map((x) => [x, FSQ_V5_CATEGORY_IDS[x][0]])]) {
    assert.equal(classifyPlace(p("Some Tower", [cat(id, n)])).reason, "not_a_venue", n);
  }
  assert.equal(hardDropReason("Republic Plaza", [{ id: FSQ_V5_CATEGORY_IDS.Office[0], name: "Office" }, { id: FSQ.american, name: "American Restaurant" }]), "not_a_venue",
    "the broad American category doesn't rescue a building");
  assert.equal(hardDropReason("The Signature Room", [{ id: STRUCTURE.fsq_category_id, name: "Structure" }, { id: FSQ.cocktailBar, name: "Cocktail Bar" }]), null,
    "a bar in a building is a bar");
  // The shelf's own filter (drinks and other kinds) drops them too.
  assert.deepEqual(judgeFoursquarePlace(p("Magic City", [STRIP_CLUB, COCKTAIL])), { keep: false, reason: "adult" });
  assert.deepEqual(judgeFoursquarePlace(p("Roanoke Building", [STRUCTURE])), { keep: false, reason: "not_a_venue" });
});

// ---------------------------------------------------------------------------------------------
// S2: stricter names

test("S2: a match needs every distinctive word or a similarity of 0.8", () => {
  const r = (name: string, distance = 20, categories: object[] = [cat(FSQ.newAmerican, "New American Restaurant")]) => ({ name, distance, categories, chains: [] });
  assert.equal(pickMatch("Kingfisher Lantern", [r("Lantern")]), null, "missing a distinctive word, similarity 0.67");
  assert.equal(pickMatch("Blue Door Kitchen", [r("Blue Door")])?.name, "Blue Door", "every distinctive word (kitchen is a type word)");
  assert.equal(pickMatch("Purple Pig", [r("The Purple Pig")])?.name, "The Purple Pig");
  assert.equal(pickMatch("Joe's Seafood Prime Steak", [r("Joe's Pizza")]), null, "one shared word is not the same place");
  assert.equal(pickMatch("Elliotts Oyster House", [r("Elliott's Oyster House")])?.name, "Elliott's Oyster House");
});

test("S2: a one-word name also needs a food or drinks category; the restaurant beats the building", async () => {
  const body = await verify("Roanoke", "roanoke-with-restaurant.json", "41.8796", "-87.6321");
  assert.equal(body.name, "The Roanoke");
  assert.notEqual(body.dateWorthy, "drop");
  const museum = { name: "Kumiko Gallery", distance: 10, categories: [cat(FSQ.artsAndEntertainment, "Arts and Entertainment")], chains: [] };
  assert.equal(pickMatch("Kumiko", [museum]), null, "a one-word name with no dining category and no hard drop is no match");
  const bar = { name: "Kumiko", distance: 10, categories: [COCKTAIL], chains: [] };
  assert.equal(pickMatch("Kumiko", [museum, bar])?.name, "Kumiko");
});

// ---------------------------------------------------------------------------------------------
// S4: the shelf's food filter

async function shelf(body: string, lat = "33.75", lng = "-84.39") {
  const fetch: FetchLike = async () => new Response(body, { status: 200 });
  const response = await handleSupplyRequest(
    new Request(`https://koinophobialabs.com/api/its-a-date/supply?lat=${lat}&lng=${lng}&from=2026-12-04&to=2026-12-06&kinds=food`, { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => 0, cache: new SupplyCache<SupplyResponse>(), limiter: new RateLimiter(), log: () => {} },
  );
  return (await response.json()) as SupplyResponse;
}

test("S4: Atlanta food shelf drops American Deli, Atlanta Underground Market, 2 Peachtree Cafe and Roti", async () => {
  const data = await shelf(read("its-a-date-supply/foursquare-atlanta-food-2026-11-29.json"));
  assert.deepEqual(data.items.map((i) => i.name), ["Paschal's Restaurant", "Ray's In the City", "Ruth's Chris Steak House"]);
  for (const gone of ["American Deli", "Atlanta Underground Market", "2 Peachtree Cafe", "Roti Modern Mediterranean"]) {
    assert.ok(!data.items.some((i) => i.name === gone), gone);
  }
});

test("S4: American Restaurant alone with a counter name is not sit-down; a real sit-down category still is", () => {
  const p = (name: string, ids: string[], chains: string[] = []) => ({ name, categories: ids.map((id) => ({ fsq_category_id: id })), chains: chains.map((n) => ({ name: n })) });
  for (const name of ["2 Peachtree Cafe", "Atlanta Underground Market", "Leo's Deli", "Bagel Barn", "Grill & Go", "Wings and Things", "Café Central"]) {
    const verdict = classifyPlace(p(name, [FSQ.american]));
    assert.equal(verdict.tableService, "no", name);
    assert.equal(verdict.dateWorthy, "unsure", name);
    assert.equal(shelfTier(p(name, [FSQ.american]), "food"), null, name);
  }
  assert.equal(shelfTier(p("Paschal's Restaurant", [FSQ.american]), "food"), 0);
  assert.equal(shelfTier(p("Café Lurcat", [FSQ.french]), "food"), 0, "a French café-named bistro keeps its sit-down category");
  assert.equal(shelfTier(p("Deli Market Bistro", [FSQ.bistro, FSQ.american]), "food"), 0);
  // Fast-casual chains (v5).
  for (const name of ["Roti", "Roti Modern Mediterranean", "American Deli", "Garbanzo Mediterranean Fresh", "Naf Naf Grill", "Piada Italian Street Food"]) {
    assert.ok(isBlockedChain(name), name);
  }
  assert.ok(!isBlockedChain("Roti Canai House"), "Roti matches only the whole name; Roti Modern Mediterranean is listed itself");
  assert.equal(shelfTier(p("Roti", [FSQ.american], ["Roti"]), "food"), null);
});

// ---------------------------------------------------------------------------------------------
// S3: GET /api/its-a-date/leads

function leadsHarness(file: string | null, env: Record<string, string | undefined> = { FOURSQUARE_API_KEY: KEY }) {
  const calls: URL[] = [];
  const logs: string[] = [];
  const fetch: FetchLike = async (input) => {
    calls.push(new URL(input));
    return file === null ? new Response("{}", { status: 500 }) : new Response(read(`its-a-date-leads/${file}`), { status: 200 });
  };
  const deps = { fetch, env, now: () => Date.parse("2026-12-05T01:00:00Z"), cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: (l: string) => logs.push(l) };
  const ask = async (qs: string) => {
    const response = await handleLeadsRequest(new Request(`https://koinophobialabs.com/api/its-a-date/leads?${qs}`, { headers: ip }), deps);
    return { response, body: (await response.json()) as LeadsResponse };
  };
  return { ask, calls, logs };
}

test("S3: Denver downtown dinner returns sit-down places only, independents first", async () => {
  const h = leadsHarness("denver-downtown-dinner.json");
  const { response, body } = await h.ask("lat=39.7487&lng=-104.9951&kind=dinner&daypart=evening");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), LEADS_CACHE_CONTROL);
  assert.equal(body.source, "ok");
  assert.equal(body.cell, "39.75,-105.00");
  assert.deepEqual(body.items.map((i) => i.name), [
    "Stellar Jay", "FIRE Restaurant", "Guard and Grace", "Rioja", "Tavernetta", "Mercantile Dining & Provision", "Earls Kitchen + Bar",
  ]);
  for (const lead of body.items) {
    assert.equal(lead.tableService, "yes", lead.name);
    assert.ok(lead.dateWorthy === "keep" || lead.dateWorthy === "second", lead.name);
    assert.ok(lead.categories.length, lead.name);
    assert.equal(lead.attr, "Powered by Foursquare");
    assert.match(lead.url, /^https:\/\/foursquare\.com\/v\//);
  }
  const earls = body.items.find((i) => i.name === "Earls Kitchen + Bar");
  assert.equal(earls?.dateWorthy, "second");
  assert.equal(earls?.chainName, "Earls");
  assert.equal(body.items[0].area, "Union Station");
  for (const gone of ["Illegal Pete's", "Milk Market", "16th Street Deli", "Roti Modern Mediterranean", "Republic Plaza", "Stellar Jay - The Jacquard"]) {
    assert.ok(!body.items.some((i) => i.name === gone), gone);
  }
  assert.ok(body.items.length <= MAX_LEADS);
});

test("S3: the request is a 2-decimal cell with the sit-down or bar categories and Pro fields; cached 6 h per cell", async () => {
  const h = leadsHarness("denver-downtown-dinner.json");
  await h.ask("lat=39.7487&lng=-104.9951&kind=dinner&daypart=evening");
  await h.ask("lat=39.7512&lng=-104.9978&kind=dinner&daypart=evening");
  // Evening adds one Premium hours search (FIXES-BUILD-16 A1) on the first miss only.
  const pro = h.calls.filter((c) => c.searchParams.get("fields") === LEADS_FIELDS);
  assert.equal(pro.length, 1, "same cell, kind and daypart: one Pro search");
  assert.equal(h.calls.length, 2, "and one Premium hours search");
  const call = h.calls[0];
  assert.equal(call.origin + call.pathname, "https://places-api.foursquare.com/places/search");
  assert.equal(call.searchParams.get("ll"), "39.75,-105.00");
  assert.equal(call.searchParams.get("limit"), "50");
  assert.equal(call.searchParams.get("fields"), LEADS_FIELDS);
  assert.ok(call.searchParams.get("fsq_category_ids")?.includes(FSQ.steakhouse));
  assert.equal(call.searchParams.get("query"), null, "evening dinner: categories only");
  for (const premium of ["rating", "price", "photos", "hours", "tips"]) assert.ok(!LEADS_FIELDS.split(",").includes(premium), premium);
  await h.ask("lat=39.75&lng=-104.99&kind=drinks");
  assert.ok(h.calls[2].searchParams.get("fsq_category_ids")?.includes(FSQ.cocktailBar));
  await h.ask("lat=39.75&lng=-104.99&kind=dinner&daypart=morning");
  assert.equal(h.calls[3].searchParams.get("query"), "brunch");
  assert.equal(h.calls.length, 4, "no daypart and morning never pay for hours");
  for (const line of h.logs) {
    assert.ok(!/39\.7|104\.9|Stellar/.test(line), "logs carry no coordinates or names");
  }
});

test("S3: drinks leads use the bar rules and drop adult venues", async () => {
  const body = JSON.stringify({ results: [
    { fsq_place_id: "a1", name: "Death & Co", categories: [COCKTAIL], chains: [], location: { neighborhood: ["Ballpark"] }, latitude: 39.7578, longitude: -104.9867 },
    { fsq_place_id: "a2", name: "Shotgun Willie's", categories: [STRIP_CLUB, cat(FSQ.bar, "Bar")], chains: [], location: {}, latitude: 39.7, longitude: -104.9 },
    { fsq_place_id: "a3", name: "Cloud 9 Hookah", categories: [HOOKAH], chains: [], location: {}, latitude: 39.7, longitude: -104.9 },
    { fsq_place_id: "a4", name: "Cruise Room", categories: [cat(FSQ.lounge, "Lounge")], chains: [], location: {}, latitude: 39.75, longitude: -105.0 },
  ] });
  const fetch: FetchLike = async () => new Response(body, { status: 200 });
  const response = await handleLeadsRequest(new Request("https://koinophobialabs.com/api/its-a-date/leads?lat=39.75&lng=-104.99&kind=drinks&daypart=late", { headers: ip }),
    { fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => 0, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(), log: () => {} });
  const data = (await response.json()) as LeadsResponse;
  assert.deepEqual(data.items.map((i) => i.name), ["Death & Co", "Cruise Room"]);
  assert.equal(data.items[0].tableService, "yes");
  assert.equal(data.items[0].area, "Ballpark");
});

test("S3: input checks, no key and provider failures", async () => {
  for (const qs of ["lat=x&lng=1&kind=dinner", "lat=1&lng=1", "lat=1&lng=1&kind=lunch", "lat=1&lng=1&kind=dinner&daypart=noon", "lat=95&lng=1&kind=dinner"]) {
    const { response } = await leadsHarness("denver-downtown-dinner.json").ask(qs);
    assert.equal(response.status, 400, qs);
  }
  assert.deepEqual(parseLeadsQuery(new URLSearchParams("lat=39.7487&lng=-104.9951&kind=DINNER")),
    { ok: true, query: { lat: 39.75, lng: -105, cell: "39.75,-105.00", kind: "dinner", daypart: null, start: null, tz: null } });
  const noKey = leadsHarness("denver-downtown-dinner.json", {});
  const a = await noKey.ask("lat=39.75&lng=-104.99&kind=dinner");
  assert.equal(a.response.status, 200);
  assert.equal(a.body.source, "no_key");
  assert.deepEqual(a.body.items, []);
  assert.equal(a.response.headers.get("cache-control"), "no-store");
  assert.equal(noKey.calls.length, 0);
  const failing = await leadsHarness(null).ask("lat=39.75&lng=-104.99&kind=dinner");
  assert.equal(failing.body.source, "error");
  assert.equal(failing.response.headers.get("cache-control"), "s-maxage=300, stale-while-revalidate");
});

// ---------------------------------------------------------------------------------------------
// S5: venue photos need the full name in the title

const PHOTOS = JSON.parse(read("its-a-date-photos/commons-stellar-jay-al-boccalino.json")).places as Record<string, { geosearch: unknown; imageinfo: { query: { pages: { pageid: number }[] } } }>;

function commonsFor(key: string): FetchLike {
  const spec = PHOTOS[key];
  return async (input) => {
    const url = new URL(input);
    if (url.searchParams.get("list") === "geosearch") return Response.json(spec.geosearch);
    const ids = new Set((url.searchParams.get("pageids") ?? "").split("|").map(Number));
    return Response.json({ batchcomplete: true, query: { pages: spec.imageinfo.query.pages.filter((p) => ids.has(p.pageid)) } });
  };
}

const photoFor = (key: string, query: PhotoQuery) => findCommonsPhoto(query, { fetch: commonsFor(key), gate: new CommonsGate(3, 5) });

test("S5: Stellar Jay and Al Boccalino come back with no photo", async () => {
  const stellar = await photoFor("stellar-jay", { lat: 39.7491, lng: -104.9982, name: "Stellar Jay", kind: "food", area: "Union Station" });
  assert.deepEqual({ img: stellar.img, imgCredit: stellar.imgCredit, status: stellar.status }, { img: null, imgCredit: null, status: "ok" });
  const boccalino = await photoFor("al-boccalino", { lat: 47.602, lng: -122.3355, name: "Al Boccalino", kind: "food", area: "Pioneer Square" });
  assert.deepEqual({ img: boccalino.img, imgCredit: boccalino.imgCredit, status: boccalino.status }, { img: null, imgCredit: null, status: "ok" });
  // As drinks, too.
  assert.equal((await photoFor("stellar-jay", { lat: 39.7491, lng: -104.9982, name: "Stellar Jay", kind: "drinks" })).img, null);
});

test("S5: a food or drinks file still matches with the full name in its title (Canon)", async () => {
  const canon = await photoFor("canon", { lat: 47.6133, lng: -122.3164, name: "Canon: Whiskey and Bitters Emporium", kind: "drinks" });
  assert.equal(canon.imgCredit?.url, "https://commons.wikimedia.org/wiki/Canon_whiskey_and_bitters_emporium_Seattle.jpg");
  assert.equal(ruleFor("food"), "fullName");
  assert.equal(ruleFor("games"), "strict");
  assert.equal(ruleFor("outdoors"), "landmark");
  assert.deepEqual(fullNameWords("The Violet Hour, Wicker Park"), ["violet", "hour"]);
  assert.deepEqual(fullNameWords("The Bar"), [], "nothing distinctive never matches");
  assert.ok(titleHasFullName("File:Girl and the Goat, Chicago.jpg", "Girl & the Goat"));
  assert.ok(!titleHasFullName("File:Stellar view of Jay Street.jpg", "Stellar Jay"), "the words must be one run");
  assert.ok(!titleHasFullName("File:Denver skyline from Stellar Jay.jpg", "Stellar Jay"), "a view from the venue is not the venue");
});
