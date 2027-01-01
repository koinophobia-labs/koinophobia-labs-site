import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import type Stripe from "stripe";
import { createOfferCheckout } from "../lib/acquisition/service-checkout";
import { processStripeEvent } from "../lib/payments";
import type { Partner } from "../lib/team/types";
import type { Job } from "../lib/team/jobs-domain";
import { jobMessage } from "../lib/team/jobs-mail";
import { PRACTICE } from "../lib/earn/rules";
import { addBusiness, apply, desk, finishPractice, ownerAction, ownerList, requestLink, sessionMember, signIn, updateBusiness } from "../lib/earn/store";

const hasPostgres = (() => { try { execFileSync("initdb", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("seller journey on real PostgreSQL: apply, sell, get paid, refund", { skip: !hasPostgres }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "way-in-earn-pg-"));
  const net = createServer(); await new Promise<void>(r => net.listen(0, "127.0.0.1", r));
  const port = (net.address() as { port: number }).port; await new Promise<void>(r => net.close(() => r()));
  execFileSync("initdb", ["-D", dir, "-A", "trust", "-U", "postgres", "--no-locale", "-E", "UTF8"], { stdio: "ignore" });
  execFileSync("pg_ctl", ["-D", dir, "-l", join(dir, "postgres.log"), "-o", `-F -p ${port} -h 127.0.0.1`, "-w", "start"], { stdio: "ignore" });
  const db = new Pool({ host: "127.0.0.1", port, database: "postgres", user: "postgres" });
  const count = async (table: string) => (await db.query(`select count(*)::int n from ${table}`)).rows[0].n;
  try {
    for (const f of readdirSync("db").filter(f => /^\d+_.*\.sql$/.test(f) && !f.includes(".down.")).sort()) await db.query(readFileSync("db/" + f, "utf8"));
    await db.query(readFileSync("db/026_way_in_earn.sql", "utf8")); // Safe to run twice.
    await db.query("insert into team_partners(id,name,email,role) values('boss','Fictional Owner','owner@example.test','owner')");
    const boss = { id: "boss", role: "owner", active: true } as Partner;

    const form = { name: "Fictional Seller", email: "Seller@koinophobialabs.com", city: "Chicago", why: "Test", adult: true, terms: true, from: "messiah" };
    await apply(db, form); await apply(db, form);
    assert.equal(await count("earn_members"), 1);
    assert.equal(await requestLink(db, form.email), null); // Not approved yet.
    const [applied] = await ownerList(db, boss); assert.equal(applied.status, "applied");
    const { token } = await ownerAction(db, boss, { id: applied.id, action: "approve" }) as { token: string };
    const session = await signIn(db, token);
    await assert.rejects(signIn(db, token), /invalid or expired/); // One use only.
    let me = (await sessionMember(db, session))!;
    await assert.rejects(addBusiness(db, me, {}), /practice/);
    await finishPractice(db, me, PRACTICE.map(p => p.right));
    me = (await sessionMember(db, session))!; assert.equal(me.trained, true);

    const shop = { name: "Fictional Cafe", website: "cafe.example.com", phone: "312-555-0142", email: "", zone: "America/Chicago", problem: "The menu link is broken" };
    const { id: shopId } = await addBusiness(db, me, shop);
    await assert.rejects(addBusiness(db, me, { ...shop, website: "www.cafe.example.com/menu", phone: "", email: "x@example.test" }), /already added/);
    await updateBusiness(db, me, { id: shopId, status: "interested", mayText: true });
    const { id: noId } = await addBusiness(db, me, { ...shop, name: "Fictional Gym", website: "gym.example.com", phone: "312-555-0177" });
    await updateBusiness(db, me, { id: noId, status: "do_not_contact" });
    await apply(db, { ...form, email: "other@example.test", from: "" });
    const second = (await ownerList(db, boss)).find(p => p.email === "other@example.test")!;
    const other = (await sessionMember(db, await signIn(db, (await ownerAction(db, boss, { id: second.id, action: "approve" }) as { token: string }).token)))!;
    await finishPractice(db, other, PRACTICE.map(p => p.right)); other.trained = true;
    await assert.rejects(addBusiness(db, other, { ...shop, website: "gym.example.com" }), /not to be contacted/);
    await assert.rejects(addBusiness(db, other, shop), /already talking/);
    await assert.rejects(updateBusiness(db, other, { id: shopId, status: "interested" }), /not found/);

    let n = 0;
    const buy = async (offer: "fix" | "tune-up", attribution: Record<string, string>, buyer: string) => {
      let metadata: Record<string, string> = {}; let input = {} as Stripe.Checkout.SessionCreateParams; const id = `cs_test_${++n}`;
      const stripe = { checkout: { sessions: { create: async (i: Stripe.Checkout.SessionCreateParams) => { input = i; metadata = i.metadata as Record<string, string>; return { id, url: "https://checkout.example.test/" + id }; } } } } as unknown as Stripe;
      const pay = await createOfferCheckout(offer, { source: "partner-payment", email: "", attribution }, "https://koinophobialabs.com", db, stripe);
      const event = { id: "evt_" + id, type: "checkout.session.completed", livemode: false, data: { object: { id, object: "checkout.session", mode: "payment", payment_status: "paid", amount_total: offer === "fix" ? 29900 : 75000, currency: "usd", payment_intent: "pi_" + id, metadata, customer_details: { email: buyer, name: "Fictional Buyer" } } } } as unknown as Stripe.Event;
      await processStripeEvent(event, db, undefined, undefined); await processStripeEvent(event, db, undefined, undefined); // Stripe can send twice.
      assert.equal((await db.query("select status from crm_payments where id=$1", [pay.id])).rows[0].status, "paid");
      const wayIn = attribution.partner.startsWith("wi-"), item = input.line_items![0].price_data!.product_data!;
      assert.equal(item.name.startsWith("Way In: "), wayIn); assert.equal(/Koinophobia Labs/.test(item.description ?? ""), wayIn);
      assert.equal(input.payment_intent_data!.statement_descriptor_suffix, wayIn ? "WAY IN" : undefined); assert.equal(Boolean(input.custom_text), wayIn);
      return "pi_" + id;
    };
    const intent = await buy("fix", { partner: me.code, lead: shopId }, "cafe@example.test");
    let d = await desk(db, me);
    assert.equal(d.earned, 8970); assert.equal(d.owed, 8970); assert.equal(d.sales[0].business, "Fictional Cafe"); assert.equal(d.businesses.find(b => b.id === shopId)!.status, "sold");
    const job = (await db.query("select * from team_jobs order by paid_at limit 1")).rows[0] as Job;
    assert.equal(job.business, "Fictional Cafe"); assert.equal(job.website, "https://cafe.example.com"); assert.equal(job.data.reported, shop.problem); assert.equal(job.data.via, "Way In");
    assert.match(jobMessage(job, "next").text, /^You bought this through Way In\. Way In is run by Koinophobia Labs/);
    await buy("tune-up", { partner: me.code }, "second@example.test"); assert.equal((await desk(db, me)).earned, 31470);
    await buy("fix", { partner: me.code }, "seller@koinophobialabs.com"); // Own purchase: paid, no credit.
    await buy("fix", { partner: "jayvon" }, "third@example.test"); // Someone else's code: paid, no credit.
    assert.equal(await count("earn_sales"), 2); assert.equal((await desk(db, other)).earned, 0);
    const jays = (await db.query("select j.* from team_jobs j join crm_leads l on l.internal_notes like '%jayvon%' join crm_payments p on p.id=j.payment_id and p.lead_id=l.id")).rows[0] as Job;
    assert.equal(jays.data.via, undefined); assert.match(jobMessage(jays, "next").text, /^Thank you/);

    await assert.rejects(ownerAction(db, boss, { id: me.id, action: "payout", cents: 31471 }), /more than/);
    await ownerAction(db, boss, { id: me.id, action: "payout", cents: 31470 }); assert.equal((await desk(db, me)).owed, 0);
    await processStripeEvent({ id: "evt_refund", type: "charge.refunded", livemode: false, data: { object: { id: "ch_1", object: "charge", payment_intent: intent, amount: 29900, amount_refunded: 29900 } } } as unknown as Stripe.Event, db, undefined, undefined);
    d = await desk(db, me);
    assert.equal(d.earned, 22500); assert.equal(d.owedBack, 8970); assert.equal(d.sales.filter(s => s.refunded).length, 1);
    const row = (await ownerList(db, boss)).find(p => p.id === me.id)!;
    assert.deepEqual([row.sales, row.coach, row.referrer], [1, 7500, 7500]);

    // If crediting breaks, the client's payment still goes through.
    await db.query("alter table earn_sales rename column member_cents to broken");
    const saved = console.error; console.error = () => {};
    try { await buy("fix", { partner: me.code }, "fourth@example.test"); } finally { console.error = saved; }
    await db.query("alter table earn_sales rename column broken to member_cents"); assert.equal(await count("earn_sales"), 2);

    await ownerAction(db, boss, { id: me.id, action: "remove" });
    assert.equal(await sessionMember(db, session), null);
  } finally {
    await db.end(); execFileSync("pg_ctl", ["-D", dir, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
