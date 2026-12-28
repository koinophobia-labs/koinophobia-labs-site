import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { Pool } from "pg";
import type Stripe from "stripe";
import { createOfferCheckout } from "../lib/acquisition/service-checkout";
import { addBusiness, finishPractice, ownerAction, sessionMember } from "../lib/earn/store";
import { PRACTICE } from "../lib/earn/rules";
import { processStripeEvent } from "../lib/payments";
import type { Partner } from "../lib/team/types";
import { answerIntro, closeMember, createIntro, inviteCounts, join, jobList, newCode, openIntro, overview, payIntro, verify, workAction, workDesk, workMember } from "../lib/work/store";

const hasPostgres = (() => { try { execFileSync("initdb", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("a sale from the app to a paid client and back, on real PostgreSQL", { skip: !hasPostgres }, async () => {
  const dir = mkdtempSync(path(tmpdir(), "way-in-work-pg-"));
  const net = createServer(); await new Promise<void>(r => net.listen(0, "127.0.0.1", r));
  const port = (net.address() as { port: number }).port; await new Promise<void>(r => net.close(() => r()));
  execFileSync("initdb", ["-D", dir, "-A", "trust", "-U", "postgres", "--no-locale", "-E", "UTF8"], { stdio: "ignore" });
  execFileSync("pg_ctl", ["-D", dir, "-l", path(dir, "postgres.log"), "-o", `-F -p ${port} -h 127.0.0.1`, "-w", "start"], { stdio: "ignore" });
  const db = new Pool({ host: "127.0.0.1", port, database: "postgres", user: "postgres" });
  try {
    for (const f of readdirSync("db").filter(f => /^\d+_.*\.sql$/.test(f) && !f.includes(".down.")).sort()) await db.query(readFileSync("db/" + f, "utf8"));
    await db.query(readFileSync("db/027_way_in_work.sql", "utf8")); // Safe to run twice.
    await db.query("insert into team_partners(id,name,email,role) values('boss','Fictional Owner','owner@example.test','owner'),('jay','Fictional Partner','jay@example.test','partner'),('other','Other Partner','other@example.test','partner')");
    const boss = { id: "boss", role: "owner", active: true } as Partner, jay = { id: "jay", role: "partner", active: true } as Partner, other = { id: "other", role: "partner", active: true } as Partner;

    // Joining and codes.
    const form = { name: "Sam Sample", email: "Sam@example.test", adult: true, terms: true, invite: " Messiah " };
    await assert.rejects(join(db, { ...form, adult: false }), /18 or older/);
    const first = (await join(db, form))!, again = (await join(db, form))!;
    if (first.code !== again.code) await assert.rejects(verify(db, first), /wrong or expired/); // Only the newest code works.
    await assert.rejects(verify(db, { email: "else@example.test", code: again.code }), /wrong or expired/);
    const { session } = await verify(db, again);
    await assert.rejects(verify(db, again), /wrong or expired/); // Once.
    assert.equal(await newCode(db, "nobody@example.test"), null);
    const sam = await workMember(db, session);
    await assert.rejects(workMember(db, "x".repeat(43)), /sign in/);
    // Joining here never opens the private selling desk.
    const seller = (await sessionMember(db, session))!; await finishPractice(db, seller, PRACTICE.map(p => p.right));
    await assert.rejects(addBusiness(db, (await sessionMember(db, session))!, {}), /by approval only/);

    // Links: a retry gives the same one, a full job gives none, ten a day.
    const id = randomUUID(), made = await createIntro(db, sam, { id, job: "website-fix" });
    assert.deepEqual(await createIntro(db, sam, { id, job: "website-fix" }), made);
    const code = made.link.split("/").pop()!; assert.match(made.link, /^https:\/\/koinophobialabs\.com\/way-in\/hello\//);
    await workAction(db, boss, { action: "full", id: "new-website", full: true });
    assert.equal((await jobList(db)).find(j => j.id === "new-website")!.full, true);
    await assert.rejects(createIntro(db, sam, { id: randomUUID(), job: "new-website" }), /full right now/);
    await workAction(db, boss, { action: "full", id: "new-website", full: false });
    await assert.rejects(workAction(db, jay, { action: "full", id: "new-website", full: true }), /Only Blake/);
    await assert.rejects(createIntro(db, sam, { id: randomUUID(), job: "nope" }), /Pick something/);

    // The customer fills in their own details.
    assert.equal((await openIntro(db, code))!.from, "Sam"); assert.equal(await openIntro(db, "nope"), null);
    const cust = { name: "Casey Client", email: "Casey@cafe.example", phone: "312-555-0142", website: "www.cafe.example/menu", need: "The order button is broken", contact: true };
    await assert.rejects(answerIntro(db, code, { ...cust, contact: false }), /Check the box/);
    await assert.rejects(answerIntro(db, code, { ...cust, email: "sam@example.test" }), /sell to yourself/);
    await assert.rejects(answerIntro(db, code, { ...cust, website: "" }), /Website/);
    assert.equal((await workDesk(db, boss)).intros.length, 0); // Nothing shows until they say yes.
    await answerIntro(db, code, cust); await assert.rejects(answerIntro(db, code, cust), /already sent/);
    let me = await overview(db, sam); assert.equal(me.intros[0].status, "yes"); assert.equal(me.intros[0].known, false);
    assert.doesNotMatch(JSON.stringify(me), /casey|cafe|312/i); // The app never gets the customer's details.

    // Blake sees it. Sam is closing it, so he can still pay right on the link.
    let row = (await workDesk(db, boss)).intros[0]; assert.equal(row.name, "Casey Client"); assert.equal(row.website, "https://www.cafe.example/menu"); assert.equal(row.canGive, true);
    assert.equal((await workDesk(db, jay)).intros.length, 0);
    await assert.rejects(workAction(db, jay, { action: "status", id, status: "talking" }), /not found/);
    await assert.rejects(workAction(db, boss, { action: "quote", id, offer: "fix" }), /Blake quotes/);
    await workAction(db, boss, { action: "status", id, status: "talking" });
    assert.deepEqual((await openIntro(db, code))!.offers.map(o => o.pay), ["fix", "tune-up"]);

    let n = 0;
    const PRICE = { fix: 29900, "tune-up": 75000, personal_lesson: 7500 };
    const start = async (offer: keyof typeof PRICE, source: string, attribution?: Record<string, string>) => {
      let metadata: Record<string, string> = {}; const sid = `cs_test_${++n}`;
      const stripe = { checkout: { sessions: { create: async (i: Stripe.Checkout.SessionCreateParams) => { metadata = i.metadata as Record<string, string>; return { id: sid, url: "https://checkout.example.test/" + sid }; } } } } as unknown as Stripe;
      const pay = await createOfferCheckout(offer, { source, email: "", attribution }, "https://koinophobialabs.com", db, stripe);
      const finish = async (buyer: string) => {
        const event = { id: "evt_" + sid, type: "checkout.session.completed", livemode: false, data: { object: { id: sid, object: "checkout.session", mode: "payment", payment_status: "paid", amount_total: PRICE[offer], currency: "usd", payment_intent: "pi_" + sid, metadata, customer_details: { email: buyer, name: "Casey Client" } } } } as unknown as Stripe.Event;
        await processStripeEvent(event, db, undefined, undefined); await processStripeEvent(event, db, undefined, undefined);
      };
      return { pay, intent: "pi_" + sid, finish };
    };
    // They open checkout twice and pay once, from another email. Only the paid one earns: 20%.
    type Started = Awaited<ReturnType<typeof start>>; const opened: Started[] = [];
    const onLink = (c: string, offer: string) => payIntro(db, c, offer, async o => { const s = await start(o, "way-in-sale"); opened.push(s); return s.pay; });
    await assert.rejects(onLink(code, "personal_lesson"), /can't be paid here/); await assert.rejects(onLink("nope", "fix"), /can't be paid here/);
    await onLink(code, "tune-up"); assert.match(await onLink(code, "fix"), /^https:\/\/checkout/);
    let me2 = await overview(db, sam); assert.equal(me2.earned, 0); assert.equal(me2.intros[0].status, "talking"); // Opening checkout isn't a sale.
    const sale = opened[1]; await sale.finish("someone.else@cafe.example");
    me2 = await overview(db, sam); assert.equal(me2.intros[0].status, "paid"); assert.equal(me2.earned, 5980); assert.equal(me2.owed, 5980);
    assert.equal(me2.resumeLine, "Closed 1 sale worth $299 in app and website work, as an independent contractor through Way In.");
    assert.equal((await openIntro(db, code))!.paid, true); await assert.rejects(onLink(code, "fix"), /can't be paid here/); // Once.
    // The money is Sam's now, so nobody can take the sale from him afterwards.
    await assert.rejects(workAction(db, boss, { action: "team-closed", id, closed: true }), /already paid/);
    await assert.rejects(workAction(db, boss, { action: "give", id, partner: "jay" }), /already paid/);
    // They come back and pay on a public page. Blake counts it with one tap, once.
    const extra = await start("tune-up", "partner-payment", {}); await extra.finish("casey@cafe.example");
    row = (await workDesk(db, boss)).intros[0]; assert.deepEqual(row.suggestions.map(s => s.amount), [75000]);
    await workAction(db, boss, { action: "link-payment", id, payment: extra.pay.id });
    await assert.rejects(workAction(db, boss, { action: "link-payment", id, payment: extra.pay.id }), /doesn't match/);
    assert.equal((await overview(db, sam)).earned, 20980);

    // Payout, then a refund takes the commission back.
    await assert.rejects(ownerAction(db, boss, { id: sam.id, action: "payout", cents: 20981 }), /more than/);
    await ownerAction(db, boss, { id: sam.id, action: "payout", cents: 20980 });
    await processStripeEvent({ id: "evt_refund", type: "charge.refunded", livemode: false, data: { object: { id: "ch_1", object: "charge", payment_intent: sale.intent, amount: 29900, amount_refunded: 29900 } } } as unknown as Stripe.Event, db, undefined, undefined);
    me = await overview(db, sam); assert.equal(me.earned, 15000); assert.equal(me.owedBack, 5980); assert.equal(me.owed, 0);

    // Jayvon closes the next one himself: he gets his 40%, the person who sent the link gets nothing.
    const gid = randomUUID(), given = (await createIntro(db, sam, { id: gid, job: "website-fix" })).link.split("/").pop()!;
    await answerIntro(db, given, { name: "Riley Client", email: "riley@shop.example", website: "shop.example", need: "Form is dead", contact: true });
    await workAction(db, boss, { action: "give", id: gid, partner: "jay" });
    await assert.rejects(workAction(db, boss, { action: "give", id: gid, partner: "other" }), /Already given/);
    await assert.rejects(workAction(db, boss, { action: "team-closed", id: gid, closed: false }), /Jayvon has/);
    assert.deepEqual((await openIntro(db, given))!.offers, []); await assert.rejects(onLink(given, "fix"), /can't be paid here/);
    const his = await workDesk(db, jay); assert.equal(his.intros.length, 1); assert.equal(his.people.length, 0); assert.equal(his.intros[0].crmLead, null);
    assert.equal((await workDesk(db, other)).intros.length, 0);
    await workAction(db, jay, { action: "status", id: gid, status: "talking" });
    await assert.rejects(workAction(db, jay, { action: "known", id: gid, known: true }), /Only Blake/);
    await assert.rejects(workAction(db, jay, { action: "team-closed", id: gid, closed: false }), /Only Blake/);
    const quote = await workAction(db, jay, { action: "quote", id: gid, offer: "fix" }) as { link: string };
    const ref = Object.fromEntries(new URL(quote.link).searchParams); assert.equal(ref.partner, "jay");
    await (await start("fix", "partner-payment", ref)).finish("riley@shop.example");
    me = await overview(db, sam); const theirs = me.intros.find(i => i.id === gid)!;
    assert.equal(theirs.status, "paid"); assert.equal(theirs.teamClosed, true); assert.equal(theirs.earned, 0); assert.equal(me.earned, 15000);
    assert.equal((await db.query("select stage from team_deals")).rows[0].stage, "Client paid");
    assert.equal((await db.query("select count(*)::int n from team_payment_attributions")).rows[0].n, 1);

    // The first person to bring them in counts. Someone already known earns nothing unless Blake says so.
    const ann = await workMember(db, (await verify(db, (await join(db, { ...form, name: "Ann Other", email: "ann@example.test", invite: "" }))!)).session);
    const second = randomUUID(), link2 = await createIntro(db, ann, { id: second, job: "app-build" });
    await assert.rejects(createIntro(db, ann, { id, job: "app-build" }), /Try that again/); // Someone else's id.
    await answerIntro(db, link2.link.split("/").pop()!, { name: "Casey", email: "casey@cafe.example", need: "An app", contact: true });
    assert.equal((await overview(db, ann)).intros[0].known, true);
    const third = randomUUID(), link3 = await createIntro(db, ann, { id: third, job: "app-build" });
    await answerIntro(db, link3.link.split("/").pop()!, { name: "New Person", email: "new@example.test", need: "An app", contact: true });
    // Blake had to sell this one himself, then sees Ann really did close it.
    await workAction(db, boss, { action: "team-closed", id: third, closed: true }); assert.equal((await overview(db, ann)).intros.find(i => i.id === third)!.teamClosed, true);
    await workAction(db, boss, { action: "team-closed", id: third, closed: false });
    // He invoices the build on that client's record. Writing the price doesn't take the sale from her.
    const lead = (await db.query("select crm_lead_id from earn_intros where id=$1", [third])).rows[0].crm_lead_id, prop = (await db.query("select proposal_id from crm_payments limit 1")).rows[0].proposal_id;
    await db.query("insert into crm_payments(id,proposal_id,lead_id,kind,amount,status,paid_at) values($1,$2,$3,'deposit',125000,'paid',now())", [randomUUID(), prop, lead]);
    assert.equal((await overview(db, ann)).earned, 25000);
    await workAction(db, boss, { action: "known", id: third, known: true }); assert.equal((await overview(db, ann)).earned, 0);
    await workAction(db, boss, { action: "known", id: third, known: false });

    // Saying no, expiry, pausing, daily limit.
    const no = await createIntro(db, ann, { id: randomUUID(), job: "personal" }); await answerIntro(db, no.link.split("/").pop()!, { no: true });
    assert.equal((await openIntro(db, no.link.split("/").pop()!))!.answered, true);
    const old = await createIntro(db, ann, { id: randomUUID(), job: "personal" }), oldCode = old.link.split("/").pop()!;
    await db.query("update earn_intros set created_at=now()-interval '61 days' where code=$1", [oldCode]); assert.equal(await openIntro(db, oldCode), null);
    await ownerAction(db, boss, { id: ann.id, action: "pause" });
    await assert.rejects(createIntro(db, { ...ann, status: "paused" }, { id: randomUUID(), job: "personal" }), /paused/);
    await workAction(db, boss, { action: "resume", id: ann.id });
    for (let k = 0; k < 8; k++) await createIntro(db, sam, { id: randomUUID(), job: "personal" });
    await assert.rejects(createIntro(db, sam, { id: randomUUID(), job: "personal" }), /10 for today/);
    assert.deepEqual(await inviteCounts(db, "messiah"), { joined: 1, yes: 2 });
    assert.equal((await workDesk(db, boss)).people.length, 2);

    // Deleting: owed money keeps the contact, settled accounts lose their name.
    assert.equal((await closeMember(db, ann)).owed, 25000);
    assert.equal((await db.query("select email from earn_members where id=$1", [ann.id])).rows[0].email, "ann@example.test");
    await closeMember(db, sam); await assert.rejects(workMember(db, session), /sign in/);
    assert.equal((await db.query("select name from earn_members where id=$1", [sam.id])).rows[0].name, "Deleted account");
    assert.equal((await db.query("select count(*)::int n from earn_intros where member_id=$1", [sam.id])).rows[0].n, 2); // The two they answered stay.
  } finally {
    await db.end(); execFileSync("pg_ctl", ["-D", dir, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
