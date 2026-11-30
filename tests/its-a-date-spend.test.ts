// WO-0367: the monthly Foursquare spending cap ($20 by default). Costs, blocking at the cap, the UTC
// month rollover, the per-instance in-memory fallback (no database, or a database that fails), and
// that /leads, /supply and /verify make no Foursquare call once the cap is reached. A fake store
// stands in for Postgres; the network is never touched.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { RateLimiter, SupplyCache } from "../lib/its-a-date-supply/cache";
import { LEADS_FIELDS, LEADS_HOURS_FIELDS, handleLeadsRequest, type LeadsResponse } from "../lib/its-a-date-supply/leads";
import {
  DEFAULT_INSTANCE_SHARE, DEFAULT_MONTHLY_BUDGET_USD, FSQ_PREMIUM_MILLICENTS, FSQ_PRO_MILLICENTS, FoursquareSpend, PostgresSpendStore,
  instanceShare, monthOf, monthlyBudgetUsd, underBudget, type SpendStore,
} from "../lib/its-a-date-supply/spend";
import { handleSupplyRequest } from "../lib/its-a-date-supply/supply";
import type { FetchLike, SupplyResponse } from "../lib/its-a-date-supply/types";
import { handleVerifyRequest, type VerifyOutcome } from "../lib/its-a-date-supply/verify";

const NOV = Date.parse("2026-11-30T23:59:00Z");
const DEC = Date.parse("2026-12-01T00:01:00Z");
const KEY = "fsq-test-key";
const ip = { "x-real-ip": "203.0.113.67" };

/** An in-memory stand-in for the Postgres table: one total per month. */
class FakeStore implements SpendStore {
  totals = new Map<string, number>();
  failAfter = Infinity;
  ops = 0;
  constructor(seed: Record<string, number> = {}) { for (const [m, v] of Object.entries(seed)) this.totals.set(m, v); }
  private tick() { if (++this.ops > this.failAfter) throw new Error("connection terminated"); }
  async get(month: string) { this.tick(); return this.totals.get(month) ?? 0; }
  async add(month: string, millicents: number) { this.tick(); const next = (this.totals.get(month) ?? 0) + millicents; this.totals.set(month, next); return next; }
}

function meter(env: Record<string, string>, store: SpendStore | null, now = () => NOV) {
  const logs: string[] = [];
  const spend = new FoursquareSpend({ env, store, now, log: (line) => logs.push(line) });
  return { spend, logs, events: () => logs.map((l) => JSON.parse(l) as Record<string, unknown>) };
}

// ---------------------------------------------------------------------------------------------
// Budget and costs

test("spend: the budget is $20 unless FOURSQUARE_MONTHLY_BUDGET_USD says otherwise; 0 turns Foursquare off", async () => {
  assert.equal(DEFAULT_MONTHLY_BUDGET_USD, 20);
  assert.equal(monthlyBudgetUsd({}), 20);
  for (const bad of ["", "  ", "abc", "-5", "NaN", "Infinity"]) assert.equal(monthlyBudgetUsd({ FOURSQUARE_MONTHLY_BUDGET_USD: bad }), 20, bad);
  assert.equal(monthlyBudgetUsd({ FOURSQUARE_MONTHLY_BUDGET_USD: "35.5" }), 35.5);
  assert.equal(new FoursquareSpend({ env: {}, store: new FakeStore() }).budgetMillicents, 2_000_000, "$20 is 2,000,000 millicents");
  const off = meter({ FOURSQUARE_MONTHLY_BUDGET_USD: "0" }, new FakeStore());
  assert.equal(await off.spend.allow(FSQ_PRO_MILLICENTS), false, "0 means no Foursquare calls at all");
});

test("spend: a Pro call is 1.5 cents and a Premium call 1.875 cents, counted whether or not it succeeds", async () => {
  assert.equal(FSQ_PRO_MILLICENTS, 1500);
  assert.equal(FSQ_PREMIUM_MILLICENTS, 1875);
  const store = new FakeStore();
  const { spend } = meter({}, store);
  assert.deepEqual(await underBudget(spend, "pro", async () => "ok"), { value: "ok" });
  await assert.rejects(underBudget(spend, "premium", async () => { throw new Error("402"); }), /402/);
  assert.equal(store.totals.get("2026-11"), 1500 + 1875, "a failed call is still counted (Foursquare may bill it)");
  assert.deepEqual(spend.snapshot(), { month: "2026-11", spentCents: 3.375, budgetCents: 2000, shared: true });
});

test("spend: calls stop at the cap, a Premium call that would pass it is refused, and budget_reached is logged once", async () => {
  const store = new FakeStore({ "2026-11": 2_000_000 - 3000 });
  const { spend, events } = meter({}, store);
  assert.equal(await spend.allow(FSQ_PRO_MILLICENTS), true);
  await spend.record(FSQ_PRO_MILLICENTS, "pro");
  assert.equal(await spend.allow(FSQ_PREMIUM_MILLICENTS), false, "1,500 left can't cover a Premium call");
  assert.equal(await spend.allow(FSQ_PRO_MILLICENTS), true, "but it still covers a Pro call");
  await spend.record(FSQ_PRO_MILLICENTS, "pro");
  assert.equal(store.totals.get("2026-11"), 2_000_000, "exactly $20, never more");
  assert.equal(await spend.allow(FSQ_PRO_MILLICENTS), false);
  assert.equal(await spend.allow(FSQ_PRO_MILLICENTS), false);
  let called = false;
  assert.equal(await underBudget(spend, "pro", async () => { called = true; }), null);
  assert.equal(called, false, "nothing is called over the cap");
  const reached = events().filter((e) => e.event === "budget_reached");
  assert.equal(reached.length, 1, "logged once per instance per month");
  assert.deepEqual(reached[0], {
    scope: "its-a-date-foursquare", event: "budget_reached", month: "2026-11", spentCents: 2000, budgetCents: 2000, shared: true,
    calls: { pro: 2, premium: 0 },
  });
});

test("spend: a new UTC month starts from zero", async () => {
  let now = NOV;
  const store = new FakeStore({ "2026-11": 2_000_000 });
  const { spend, events } = meter({}, store, () => now);
  assert.equal(monthOf(NOV), "2026-11");
  assert.equal(monthOf(DEC), "2026-12");
  assert.equal(await spend.allow(FSQ_PRO_MILLICENTS), false);
  now = DEC;
  assert.equal(await spend.allow(FSQ_PRO_MILLICENTS), true, "December has its own budget");
  await spend.record(FSQ_PRO_MILLICENTS, "pro");
  assert.equal(store.totals.get("2026-12"), 1500);
  assert.equal(store.totals.get("2026-11"), 2_000_000);

  // The in-memory meter rolls over too, and budget_reached is logged again for the new month.
  let memNow = NOV;
  const mem = meter({ FOURSQUARE_MONTHLY_BUDGET_USD: "0.06", FOURSQUARE_SPEND_INSTANCE_SHARE: "1" }, null, () => memNow);
  for (let i = 0; i < 4; i++) { assert.equal(await mem.spend.allow(1500), true); await mem.spend.record(1500, "pro"); }
  assert.equal(await mem.spend.allow(1500), false);
  memNow = DEC;
  assert.equal(await mem.spend.allow(1500), true);
  for (let i = 0; i < 4; i++) await mem.spend.record(1500, "pro");
  assert.equal(await mem.spend.allow(1500), false);
  assert.deepEqual(mem.events().filter((e) => e.event === "budget_reached").map((e) => e.month), ["2026-11", "2026-12"]);
  assert.equal(events().filter((e) => e.event === "budget_reached").length, 1);
});

test("spend: without a database each instance gets the budget divided by FOURSQUARE_SPEND_INSTANCE_SHARE ($5 by default)", async () => {
  assert.equal(DEFAULT_INSTANCE_SHARE, 4);
  assert.equal(instanceShare({}), 4);
  for (const bad of ["0", "-1", "0.5", "x"]) assert.equal(instanceShare({ FOURSQUARE_SPEND_INSTANCE_SHARE: bad }), 4, bad);
  const { spend, events } = meter({}, null);
  assert.equal(spend.shared, false);
  let calls = 0;
  while (await spend.allow(FSQ_PRO_MILLICENTS)) { await spend.record(FSQ_PRO_MILLICENTS, "pro"); calls += 1; }
  assert.equal(calls, 333, "$5 / 1.5 cents = 333 Pro calls on this instance");
  assert.deepEqual(spend.snapshot(), { month: "2026-11", spentCents: 499.5, budgetCents: 500, shared: false });
  const reached = events().find((e) => e.event === "budget_reached")!;
  assert.equal(reached.budgetCents, 500);
  assert.equal(reached.shared, false);

  const two = meter({ FOURSQUARE_SPEND_INSTANCE_SHARE: "2" }, null);
  assert.equal(two.spend.snapshot().budgetCents, 1000, "a share of 2 is $10 per instance");
});

test("spend: when the database fails mid-month the instance falls back to its share of what is left, never unlimited", async () => {
  const store = new FakeStore({ "2026-11": 1_200_000 });
  const { spend, events } = meter({}, store);
  assert.equal(await spend.allow(FSQ_PRO_MILLICENTS), true);
  await spend.record(FSQ_PRO_MILLICENTS, "pro");
  store.failAfter = store.ops;
  // $20 - $12.015 = $7.985 left; a quarter of it is about $1.996 for this instance (133 Pro calls).
  let calls = 0;
  while (await spend.allow(FSQ_PRO_MILLICENTS)) { await spend.record(FSQ_PRO_MILLICENTS, "pro"); calls += 1; }
  assert.equal(calls, 133);
  assert.equal(spend.shared, false);
  const failed = events().filter((e) => e.event === "spend_store_failed");
  assert.equal(failed.length, 1, "logged once when it switches");
  assert.equal(failed[0].fallback, "memory");
  assert.ok(!JSON.stringify(events()).includes("connection terminated"), "no raw database error text in the logs");

  // A database that never answers from the start: the default $5 share.
  const broken = new FakeStore();
  broken.failAfter = 0;
  const cold = meter({}, broken);
  let coldCalls = 0;
  while (await cold.spend.allow(FSQ_PRO_MILLICENTS)) { await cold.spend.record(FSQ_PRO_MILLICENTS, "pro"); coldCalls += 1; }
  assert.equal(coldCalls, 333);
});

test("spend: the Postgres store creates its table once and adds atomically with on conflict", async () => {
  const queries: { text: string; values?: unknown[] }[] = [];
  let total = 0;
  const store = new PostgresSpendStore({
    query: async (text, values) => {
      queries.push({ text, values });
      if (text.startsWith("insert")) { total += Number(values![1]); return { rows: [{ millicents: String(total) }] }; }
      if (text.startsWith("select")) return { rows: total ? [{ millicents: String(total) }] : [] };
      return { rows: [] };
    },
  });
  assert.equal(await store.get("2026-11"), 0);
  assert.equal(await store.add("2026-11", 1500), 1500);
  assert.equal(await store.add("2026-11", 1875), 3375, "bigint comes back as a string and is read as a number");
  assert.equal(queries.filter((q) => q.text.includes("create table if not exists its_a_date_fsq_spend")).length, 1);
  const insert = queries.find((q) => q.text.startsWith("insert"))!;
  assert.match(insert.text, /on conflict \(month\) do update set millicents = its_a_date_fsq_spend\.millicents \+ excluded\.millicents/);
  assert.deepEqual(insert.values, ["2026-11", 1500]);
  const sql = fs.readFileSync(path.join(__dirname, "..", "db", "025_its_a_date_fsq_spend.sql"), "utf8");
  assert.match(sql, /create table if not exists its_a_date_fsq_spend/);
});

// ---------------------------------------------------------------------------------------------
// The three Foursquare paths skip Foursquare at the cap

const capped = () => meter({}, new FakeStore({ "2026-11": 2_000_000 }));

function countingFetch(body: string) {
  const calls: URL[] = [];
  const fetch: FetchLike = async (input) => {
    const url = new URL(input);
    calls.push(url);
    if (url.hostname.includes("foursquare")) return new Response(body, { status: 200 });
    return Response.json({});
  };
  return { fetch, calls, fsq: () => calls.filter((c) => c.hostname.includes("foursquare")) };
}

const HOURS_FIXTURE = fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-hours", "nyc-late-dinner.json"), "utf8");
const SUPPLY_FIXTURE = fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-supply", "foursquare-search.json"), "utf8");
const VERIFY_FIXTURE = fs.readFileSync(path.join(__dirname, "fixtures", "its-a-date-verify", "elliotts-oyster-house.json"), "utf8");
/** 10:55 pm ET, Sunday 2026-11-29. */
const NYC_2255 = Date.parse("2026-11-30T03:55:00Z");

test("leads: at the cap there is no Foursquare call and the answer is the usual failure", async () => {
  const { spend, events } = capped();
  const net = countingFetch(HOURS_FIXTURE);
  const logs: string[] = [];
  const response = await handleLeadsRequest(new Request("https://koinophobialabs.com/api/its-a-date/leads?lat=40.70&lng=-74.01&kind=dinner", { headers: ip }), {
    fetch: net.fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NYC_2255, cache: new SupplyCache<LeadsResponse>(() => NYC_2255),
    limiter: new RateLimiter(), log: (l) => logs.push(l), spend,
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as LeadsResponse;
  assert.equal(body.source, "error", "the same status the apps already handle when Foursquare fails");
  assert.deepEqual(body.items, []);
  assert.equal(net.fsq().length, 0);
  const served = logs.map((l) => JSON.parse(l)).find((l) => l.event === "served");
  assert.equal(served.budget, true);
  assert.deepEqual(served.spend, { month: "2026-11", spentCents: 2000, budgetCents: 2000, shared: true });
  assert.equal(events().filter((e) => e.event === "budget_reached").length, 1);
});

test("leads: when the month can't cover a Premium hours search, the Pro search runs instead", async () => {
  const store = new FakeStore({ "2026-11": 2_000_000 - 1600 });
  const { spend } = meter({}, store);
  const net = countingFetch(HOURS_FIXTURE);
  const logs: string[] = [];
  const response = await handleLeadsRequest(
    new Request("https://koinophobialabs.com/api/its-a-date/leads?lat=40.70&lng=-74.01&kind=dinner&daypart=late&start=23:00&tz=America%2FNew_York", { headers: ip }),
    {
      fetch: net.fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NYC_2255, cache: new SupplyCache<LeadsResponse>(() => NYC_2255),
      limiter: new RateLimiter(), log: (l) => logs.push(l), spend,
    },
  );
  const body = (await response.json()) as LeadsResponse;
  assert.equal(body.source, "ok");
  assert.deepEqual(net.fsq().map((c) => c.searchParams.get("fields")), [LEADS_FIELDS], "one Pro search, no Premium one");
  assert.ok(!net.fsq().some((c) => c.searchParams.get("fields") === LEADS_HOURS_FIELDS));
  assert.ok(logs.some((l) => JSON.parse(l).event === "premium_capped" && JSON.parse(l).cap === "monthly"));
  assert.ok(!logs.some((l) => JSON.parse(l).event === "premium_call"), "the daily Premium meter is not charged");
  assert.equal(store.totals.get("2026-11"), 2_000_000 - 100);
});

test("leads: under the cap a Premium hours search costs 1.875 cents", async () => {
  const store = new FakeStore();
  const { spend } = meter({}, store);
  const net = countingFetch(HOURS_FIXTURE);
  await handleLeadsRequest(
    new Request("https://koinophobialabs.com/api/its-a-date/leads?lat=40.70&lng=-74.01&kind=dinner&daypart=late&start=23:00&tz=America%2FNew_York", { headers: ip }),
    {
      fetch: net.fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NYC_2255, cache: new SupplyCache<LeadsResponse>(() => NYC_2255),
      limiter: new RateLimiter(), log: () => {}, spend,
    },
  );
  assert.deepEqual(net.fsq().map((c) => c.searchParams.get("fields")), [LEADS_HOURS_FIELDS]);
  assert.equal(store.totals.get("2026-11"), 1875);
});

test("supply: at the cap Foursquare is skipped and reports error while events still come back", async () => {
  const { spend } = capped();
  const net = countingFetch(SUPPLY_FIXTURE);
  const logs: string[] = [];
  const response = await handleSupplyRequest(
    new Request("https://koinophobialabs.com/api/its-a-date/supply?lat=41.88&lng=-87.63&from=2026-12-04&to=2026-12-06&kinds=food,drinks", { headers: ip }),
    { fetch: net.fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NOV, cache: new SupplyCache<SupplyResponse>(() => NOV), limiter: new RateLimiter(), log: (l) => logs.push(l), spend },
  );
  const body = (await response.json()) as SupplyResponse;
  assert.equal(body.sources.foursquare, "error");
  assert.ok(body.items.every((i) => i.src !== "foursquare"));
  assert.equal(net.fsq().length, 0);
  assert.equal(JSON.parse(logs.at(-1)!).foursquareBudget, true);

  // Under the cap: one Pro call per kind.
  const store = new FakeStore();
  const open = meter({}, store);
  const net2 = countingFetch(SUPPLY_FIXTURE);
  await handleSupplyRequest(
    new Request("https://koinophobialabs.com/api/its-a-date/supply?lat=41.88&lng=-87.63&from=2026-12-04&to=2026-12-06&kinds=food,drinks", { headers: ip }),
    { fetch: net2.fetch, env: { FOURSQUARE_API_KEY: KEY }, now: () => NOV, cache: new SupplyCache<SupplyResponse>(() => NOV), limiter: new RateLimiter(), log: () => {}, spend: open.spend },
  );
  assert.equal(net2.fsq().length, 2);
  assert.equal(store.totals.get("2026-11"), 3000);
});

test("verify: at the cap there is no Foursquare call and the answer is the usual failure", async () => {
  const { spend } = capped();
  const net = countingFetch(VERIFY_FIXTURE);
  const logs: string[] = [];
  const response = await handleVerifyRequest(
    new Request("https://koinophobialabs.com/api/its-a-date/verify?name=Elliotts%20Oyster%20House&lat=47.6062&lng=-122.3421", { headers: ip }),
    { fetch: net.fetch, env: { FOURSQUARE_API_KEY: KEY }, cache: new SupplyCache<VerifyOutcome>(), limiter: new RateLimiter(), log: (l) => logs.push(l), spend },
  );
  const body = (await response.json()) as { match: boolean; reason: string };
  assert.equal(body.match, false);
  assert.equal(body.reason, "error");
  assert.equal(net.fsq().length, 0);
  const served = JSON.parse(logs.at(-1)!);
  assert.equal(served.status, "error");
  assert.equal(served.budget, true);

  const store = new FakeStore();
  const open = meter({}, store);
  const net2 = countingFetch(VERIFY_FIXTURE);
  const ok = await handleVerifyRequest(
    new Request("https://koinophobialabs.com/api/its-a-date/verify?name=Elliotts%20Oyster%20House&lat=47.6062&lng=-122.3421", { headers: ip }),
    { fetch: net2.fetch, env: { FOURSQUARE_API_KEY: KEY }, cache: new SupplyCache<VerifyOutcome>(), limiter: new RateLimiter(), log: () => {}, spend: open.spend },
  );
  assert.equal(((await ok.json()) as { match: boolean }).match, true);
  assert.equal(store.totals.get("2026-11"), 1500);
});

test("spend: logs never carry the key", async () => {
  const SECRET = "FSQ3SECRETKEYabcdefghijklmnopqrstuvwxyz0123";
  const { spend, logs } = capped();
  const leadsLogs: string[] = [];
  await handleLeadsRequest(new Request("https://koinophobialabs.com/api/its-a-date/leads?lat=40.70&lng=-74.01&kind=drinks", { headers: ip }), {
    fetch: countingFetch("{}").fetch, env: { FOURSQUARE_API_KEY: SECRET }, now: () => NOV, cache: new SupplyCache<LeadsResponse>(), limiter: new RateLimiter(),
    log: (l) => leadsLogs.push(l), spend,
  });
  for (const line of [...logs, ...leadsLogs]) assert.ok(!line.includes(SECRET) && !line.includes("SECRETKEY"));
});
