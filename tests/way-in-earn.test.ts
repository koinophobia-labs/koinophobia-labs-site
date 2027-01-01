import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import Pay from "../app/pay/[offer]/page";
import type { Queryable } from "../lib/payments";
import type { Partner } from "../lib/team/types";
import { PRACTICE, canCallNow, emailMessage, payLink, phoneDigits, practicePassed, resumeLine, split, textMessage } from "../lib/earn/rules";
import { addBusiness, apply, creditEarnSale, ownerAction, updateBusiness, websiteInput, type Member } from "../lib/earn/store";
import { parsePartnerAttribution, partnerOffers } from "../lib/acquisition/partner-offers";
import { OFFERS } from "../lib/earn/rules";

type Call = { sql: string; values: unknown[] };
// Answers by matching SQL text, and records every call. It does not check SQL itself.
function fake(answers: [RegExp, unknown[]][]) {
  const calls: Call[] = [];
  const q = { query: async (sql: string, values: unknown[] = []) => { calls.push({ sql, values }); return { rows: (answers.find(([m]) => m.test(sql))?.[1] ?? []) as never[] }; } } as Queryable;
  return { q, calls, wrote: (t: string) => calls.filter(c => new RegExp(`(insert into|update) ${t}\\b`).test(c.sql)) };
}
const me: Member = { id: "m1", code: "wi-abcdefgh", name: "Fictional Seller", email: "seller@example.test", status: "active", trained: true };
const biz = { name: "Fictional Cafe", website: "cafe.example.com", phone: "(312) 555-0142", email: "", zone: "America/Chicago", problem: "The menu link is broken" };

test("the split adds up to the sale and matches what Blake approved", () => {
  assert.deepEqual(split(29900, true, "blake.friend@koinophobialabs.com"), { member: 8970, coach: 2990, referrer: 2990, studio: 14950 });
  assert.deepEqual(split(75000, false, "Sam@KoinophobiaLabs.com "), { member: 22500, coach: 7500, referrer: 0, studio: 45000 });
  assert.deepEqual(split(29900, false, "seller@example.test"), { member: 5980, coach: 2990, referrer: 0, studio: 20930 });
  assert.equal(split(29900, false, "sam@koinophobialabs.com.example.test").member, 5980); // A lookalike address gets the public rate.
  for (const id of ["fix", "tune-up"] as const) assert.equal(OFFERS[id].cents, partnerOffers[id].amount);
});
test("calling hours follow the business, not the seller", () => {
  assert.equal(canCallNow("America/New_York", new Date("2026-12-26T13:00:00Z")), true);
  assert.equal(canCallNow("America/Chicago", new Date("2026-12-26T13:59:00Z")), false);
  assert.equal(canCallNow("America/New_York", new Date("2026-12-27T01:59:00Z")), true);
  assert.equal(canCallNow("America/New_York", new Date("2026-12-27T02:00:00Z")), false);
  assert.equal(canCallNow("America/New_York", new Date("2026-12-26T05:00:00Z")), false);
});
test("payment links survive the existing checkout's strict parser", () => {
  const url = new URL(payLink(me.code, "fix", "b-1"));
  assert.equal(url.pathname, "/pay/fix");
  assert.deepEqual(parsePartnerAttribution(url.searchParams), { partner: me.code, lead: "b-1" });
});
test("messages carry a way to stop, and the email a real address", () => {
  const b = { id: "b-1", name: "Cafe", problem: "The menu link is broken." };
  assert.match(textMessage("Sam", me.code, b), /broken\. Fixing it is a flat \$299,[\s\S]*STOP/);
  const mail = emailMessage("Sam", me.code, b, "1 Example St");
  assert.match(mail.body, /1 Example St/); assert.match(mail.body, /Reply "stop"/); assert.match(mail.body, /Independent seller/);
});
test("the pitch leaves the company out, and paying names it", async () => {
  const b = { id: "b-1", name: "Cafe", problem: "x" };
  assert.doesNotMatch(textMessage("Sam", me.code, b).replace(/https:\S+/g, ""), /Koinophobia/i);
  assert.match(emailMessage("Sam", me.code, b, "1 Example St").body, /run by Koinophobia Labs, 1 Example St/);
  const page = async (q: Record<string, string>) => renderToStaticMarkup(await Pay({ params: Promise.resolve({ offer: "fix" }), searchParams: Promise.resolve(q) }));
  const ours = await page({ partner: me.code }), jayvons = await page({ partner: "jayvon", deal: "d1" });
  assert.match(ours, /Way In · Secure payment/); assert.match(ours, /run by Koinophobia Labs/); assert.match(ours, /action="\/pay\/fix\/checkout\?partner=wi-abcdefgh"/);
  assert.match(jayvons, /Koinophobia Labs · Secure payment/); assert.doesNotMatch(jayvons, /Way In/);
});
test("the resume line counts only real sales", () => {
  const sale = { date: "", offer: "fix" as const, business: "x", cents: 29900 };
  assert.equal(resumeLine([{ ...sale, refunded: true }]), null);
  assert.match(resumeLine([{ ...sale, refunded: true }, { ...sale, refunded: false }])!, /1 website repair project worth \$299\.00/);
});
test("practice needs every right answer", () => {
  const right = PRACTICE.map(p => p.right);
  assert.equal(practicePassed(right), true); assert.equal(practicePassed([...right.slice(1), 9]), false); assert.equal(practicePassed("0"), false); assert.equal(practicePassed([]), false);
});
test("applying needs age and rules, and only accepts the known referrer", async () => {
  const input = { name: "A", email: "A@example.test", city: "C", why: "W", adult: true, terms: true };
  await assert.rejects(apply(fake([]).q, { ...input, adult: false }), /18/);
  const f = fake([]); await apply(f.q, { ...input, from: "someone-else" });
  assert.equal(f.calls[0].values[3], "a@example.test"); assert.equal(f.calls[0].values[6], null);
});
test("websites: real business sites only", () => {
  assert.equal(websiteInput("Cafe.example.com/"), "https://cafe.example.com");
  for (const bad of ["facebook.com/cafe", "https://www.instagram.com/cafe", "javascript:alert(1)", "localhost", "https://u:p@cafe.example.com", "maps.google.com/x"]) assert.throws(() => websiteInput(bad), Error, bad);
  assert.equal(phoneDigits("+1 (312) 555-0142"), "3125550142");
});
test("adding a business: limits, opt-outs, and the private desk's leads come first", async () => {
  const none: [RegExp, unknown[]] = [/count\(\*\)/, [{ n: 0 }]];
  const good = fake([none]); assert.ok((await addBusiness(good.q, me, biz)).id); assert.equal(good.wrote("earn_businesses").length, 1);
  const cases: [[RegExp, unknown[]][], RegExp][] = [
    [[[/count\(\*\)/, [{ n: 10 }]]], /for today/],
    [[none, [/team_opt_outs/, [{ key: "x" }]]], /asked not to be contacted/],
    [[none, [/contact_keys &&/, [{ member_id: "other" }]]], /already talking/],
    [[none, [/from team_leads/, [{ email: "", phone: "3125550142", website: "https://different.example.com" }]]], /already talking/],
    [[none, [/from team_leads/, [{ email: "", phone: "", website: "https://www.cafe.example.com/menu" }]]], /already talking/],
  ];
  for (const [answers, expected] of cases) { const f = fake(answers); await assert.rejects(addBusiness(f.q, me, biz), expected); assert.equal(f.wrote("earn_businesses").length, 0); }
  await assert.rejects(addBusiness(good.q, { ...me, trained: false }, biz), /practice/);
  await assert.rejects(addBusiness(good.q, { ...me, status: "paused" }, biz), /paused/);
});
test("outcomes: no self-reported sales, consent only when interested, stop is shared with the private desk", async () => {
  const row = { id: "b1", status: "new", phone: "3125550142", email: "", contact_keys: ["phone:3125550142", "host:cafe.example.com"] };
  const f = fake([[/select \* from earn_businesses/, [row]], [/role='owner'/, [{ id: "boss" }]]]);
  await assert.rejects(updateBusiness(f.q, me, { id: "b1", status: "sold" }), /what happened/);
  await updateBusiness(f.q, me, { id: "b1", status: "no_answer", mayText: true }); assert.deepEqual(f.wrote("earn_businesses").at(-1)!.values, ["b1", "no_answer", false, false]);
  await updateBusiness(f.q, me, { id: "b1", status: "interested", mayText: true, mayEmail: true }); assert.deepEqual(f.wrote("earn_businesses").at(-1)!.values, ["b1", "interested", true, false]);
  await updateBusiness(f.q, { ...me, status: "paused" }, { id: "b1", status: "do_not_contact" }); assert.deepEqual(f.wrote("team_opt_outs").map(c => c.values), row.contact_keys.map(k => [k, "boss"]));
  await assert.rejects(updateBusiness(fake([]).q, me, { id: "someone-elses", status: "interested" }), /not found/);
});
test("sales: credits a confirmed payment and ignores everything else", async () => {
  const paid = { amount: 29900, currency: "usd", status: "paid" }, meta = { partner: me.code, offer: "fix", lead: "b1" };
  const world = (pay: unknown = paid, referred: string | null = "messiah"): [RegExp, unknown[]][] => [[/to_regclass/, [{ present: "earn_sales" }]], [/from earn_members where code/, [{ id: "m1", email: me.email, referred_by: referred }]], [/from crm_payments/, [pay]], [/from earn_businesses/, [{ id: "b1" }]]];
  const run = async (answers: [RegExp, unknown[]][], m: Record<string, string>, buyer = "client@example.test") => { const f = fake(answers); await creditEarnSale(f.q, "p1", m, buyer); return f.wrote("earn_sales"); };
  assert.deepEqual((await run(world(), meta))[0].values, ["p1", "m1", "b1", "fix", 5980, 2990, 2990]);
  assert.equal((await run(world(paid, null), meta))[0].values[6], 0);
  assert.equal((await run(world(), meta, " Seller@Example.test ")).length, 0);
  assert.equal((await run(world({ ...paid, amount: 100 }), meta)).length, 0);
  assert.equal((await run(world({ ...paid, status: "refunded" }), meta)).length, 0);
  assert.equal((await run([], meta)).length, 0);
  for (const m of [{ partner: "jayvon", deal: "d1", offer: "fix" }, { ...meta, deal: "d1" }, { ...meta, offer: "care" }, { ...meta, partner: "messiah" }] as Record<string, string>[]) { const f = fake(world()); await creditEarnSale(f.q, "p1", m, "c@example.test"); assert.equal(f.calls.length, 0); }
});
test("a failed credit never cancels the client's payment", async () => {
  const sql: string[] = [], saved = console.error; console.error = () => {};
  const q = { query: async (t: string) => { sql.push(t); if (/earn_members/.test(t)) throw Error("db"); return { rows: [{ present: "earn_sales" }] as never[] }; } } as Queryable;
  try { await creditEarnSale(q, "p1", { partner: me.code, offer: "fix" }, "c@example.test"); } finally { console.error = saved; }
  assert.equal(sql.at(-1), "rollback to savepoint earn_credit");
});
test("only the owner approves or records pay, never above what's owed", async () => {
  const boss = { id: "boss", role: "owner", active: true } as Partner, world: [RegExp, unknown[]][] = [[/select \* from earn_members/, [{ id: "m1", status: "applied" }]], [/earn_payouts where/, [{ earned: 8970, paid: 0 }]]];
  for (const role of ["partner", "affiliate"] as const) await assert.rejects(ownerAction(fake(world).q, { ...boss, role }, { id: "m1", action: "approve" }), /Only Blake/);
  const f = fake(world); assert.match(String((await ownerAction(f.q, boss, { id: "m1", action: "approve" }) as { token: string }).token), /^[\w-]{43}$/);
  await assert.rejects(ownerAction(f.q, boss, { id: "m1", action: "payout", cents: 8971 }), /more than/);
  await ownerAction(f.q, boss, { id: "m1", action: "payout", cents: 8970 }); assert.equal(f.wrote("earn_payouts").length, 1);
});
