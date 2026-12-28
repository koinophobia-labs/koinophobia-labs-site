// One real Stripe TEST-mode sale and refund for a Way In seller, on a throwaway local database.
// Needs Postgres on PATH and a file holding a Stripe test key. Refuses live keys. Never prints the key.
// Usage: tsx scripts/way-in-earn-stripe-test.ts <key file>
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import Stripe from "stripe";
import { createOfferCheckout } from "../lib/acquisition/service-checkout";
import { apply, desk, sessionMember, ownerAction, ownerList, signIn } from "../lib/earn/store";
import { processStripeEvent } from "../lib/payments";
import type { Partner } from "../lib/team/types";

const fail = (message: string): never => { console.error("STOPPED: " + message); process.exit(1); };
const check = (ok: boolean, label: string) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) process.exitCode = 1; };
async function main() {
  const file = process.argv[2] ?? fail("give the path of the key file.");
  let key = ""; try { key = readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim(); } catch { fail("the key file isn't there."); }
  if (!/^(sk|rk)_test_\w+$/.test(key)) fail("that isn't a Stripe test key. It must start with sk_test_ or rk_test_.");
  const stripe = new Stripe(key), dir = mkdtempSync(join(tmpdir(), "way-in-stripe-"));
  const net = createServer(); await new Promise<void>(r => net.listen(0, "127.0.0.1", r));
  const port = (net.address() as { port: number }).port; await new Promise<void>(r => net.close(() => r()));
  execFileSync("initdb", ["-D", dir, "-A", "trust", "-U", "postgres", "--no-locale", "-E", "UTF8"], { stdio: "ignore" });
  execFileSync("pg_ctl", ["-D", dir, "-l", join(dir, "log"), "-o", `-F -p ${port} -h 127.0.0.1`, "-w", "start"], { stdio: "ignore" });
  const db = new Pool({ host: "127.0.0.1", port, database: "postgres", user: "postgres" });
  try {
    for (const f of readdirSync("db").filter(f => /^\d+_.*\.sql$/.test(f) && !f.includes(".down.")).sort()) await db.query(readFileSync("db/" + f, "utf8"));
    await db.query("insert into team_partners(id,name,email,role) values('boss','Test Owner','owner@example.com','owner')");
    const boss = { id: "boss", role: "owner", active: true } as Partner;
    await apply(db, { name: "Test Seller", email: "seller@example.com", city: "Chicago", why: "Test", adult: true, terms: true });
    const { token } = await ownerAction(db, boss, { id: (await ownerList(db, boss))[0].id, action: "approve" }) as { token: string };
    const me = (await sessionMember(db, await signIn(db, token)))!;
    const pay = await createOfferCheckout("fix", { source: "partner-payment", email: "", attribution: { partner: me.code } }, "https://koinophobialabs.com", db, stripe);
    console.log("CHECKOUT " + pay.checkoutUrl);
    const id = pay.stripeCheckoutSessionId!, until = Date.now() + 9 * 60000;
    let session = await stripe.checkout.sessions.retrieve(id);
    while (session.payment_status !== "paid" && Date.now() < until) { await new Promise(r => setTimeout(r, 3000)); session = await stripe.checkout.sessions.retrieve(id); }
    if (session.payment_status !== "paid") throw Error("nobody paid within 9 minutes");
    const event = (type: string, object: unknown) => ({ id: "local_" + type, type, livemode: false, data: { object } }) as unknown as Stripe.Event;
    await processStripeEvent(event("checkout.session.completed", session), db, undefined, undefined);
    check(!session.livemode && session.amount_total === 29900, "Stripe took a $299 test payment");
    check((await desk(db, me)).earned === 8970, "the seller earned $89.70");
    const intent = await stripe.paymentIntents.retrieve(session.payment_intent as string, { expand: ["latest_charge"] });
    console.log("STATEMENT " + (intent.latest_charge as Stripe.Charge).calculated_statement_descriptor);
    await stripe.refunds.create({ payment_intent: intent.id });
    const charge = await stripe.charges.retrieve((intent.latest_charge as Stripe.Charge).id);
    check(charge.refunded, "Stripe refunded it");
    await processStripeEvent(event("charge.refunded", charge), db, undefined, undefined);
    check((await desk(db, me)).earned === 0, "the refund cancelled the commission");
  } finally {
    await db.end(); execFileSync("pg_ctl", ["-D", dir, "-m", "fast", "-w", "stop"], { stdio: "ignore" }); rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch(e => { console.error("FAILED: " + (e instanceof Stripe.errors.StripeError ? e.type : e instanceof Error ? e.message : "unknown")); process.exitCode = 1; });
