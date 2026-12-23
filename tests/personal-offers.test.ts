import assert from "node:assert/strict";
import test from "node:test";
import { leadSubjectName, validateIntake } from "../lib/acquisition/intake";
import { NextRequest } from "next/server";
import type Stripe from "stripe";
import { createOfferCheckout, verifyOfferPayment } from "../lib/acquisition/service-checkout";
import { handleServiceOnboarding } from "../lib/acquisition/service-onboarding";
import { offers } from "../lib/acquisition/services-config";
import { processStripeEvent } from "../lib/payments";
import { paymentFixture } from "./fixtures/payments";
import { buildFounderSalesPacket } from "../lib/acquisition/founder-packet";
import { personalOffers } from "../lib/acquisition/personal-offers";

function form(offer: string) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ variant: "start", name: "Test", email: "test@example.com", biggestProblem: "A chore board for my family", audience: "founder", src: "for-you", offer, budgetRange: "Not sure yet", timeline: "Soon" })) data.set(key, value);
  return data;
}

test("each personal offer reaches the inbox labelled with what was asked for", () => {
  for (const [key, offer] of Object.entries(personalOffers)) {
    const { input, errors } = validateIntake(form(key));
    assert.equal(errors, undefined);
    assert.equal(input?.serviceInterest, `Personal: ${offer.short}`);
    assert.equal(input?.source, "for-you");
    assert.equal(leadSubjectName(input!), `Test, ${offer.short}`);
  }
});

test("an unknown offer stays an ordinary idea", () => {
  assert.equal(validateIntake(form("constructor")).input?.serviceInterest, "Start form: idea");
});

test("the suggested reply talks to a person, not a company", () => {
  for (const key of Object.keys(personalOffers)) {
    const data = form(key);
    data.set("name", "Maya Reed");
    data.set("email", "maya@reedfamily.net");
    const { input } = validateIntake(data);
    const packet = buildFounderSalesPacket(input!);
    assert.match(packet.founderReplyDraft, /^Hi Maya,/);
    assert.doesNotMatch(JSON.stringify(packet), /Not given|business outcome|customer or operating/);
  }
});

test("a lesson: $75 checkout, one paid alert, no website job, then times", async () => {
  assert.equal(`$${offers.personal_lesson.amount / 100}`, personalOffers.lesson.price);
  const f = paymentFixture();
  const payment = await createOfferCheckout("personal_lesson", { source: "for-you", email: "" }, "https://example.com", f.q, f.client);
  const created = f.state.sessionInput!;
  assert.equal(created.mode, "payment");
  assert.equal(created.line_items![0].price_data!.unit_amount, 7500);
  assert.match(created.success_url!, /\/for-you\/lesson\/paid\?session_id=/);
  assert.match(created.cancel_url!, /\/for-you\?/);
  const session = { id: payment.stripeCheckoutSessionId, metadata: created.metadata, mode: "payment", amount_total: 7500, currency: "usd", payment_status: "paid", customer_details: { name: "Maya Reed", email: "maya@reedfamily.net" } } as unknown as Stripe.Checkout.Session;

  const q = { query: async (sql: string, values?: unknown[]) => sql.startsWith("select notes") ? { rows: [{ notes: "" }] } : f.q.query(sql, values) };
  const notices: unknown[] = [];
  const event = { id: "evt_lesson", type: "checkout.session.completed", data: { object: session } } as unknown as Stripe.Event;
  const notify = async (notice: { offer?: string }) => { notices.push(notice.offer); return { ok: true as const, providerId: "mock" }; };
  await processStripeEvent(event, q, notify, undefined);
  await processStripeEvent(event, q, notify, undefined);
  assert.deepEqual(notices, ["personal_lesson"]);
  assert.equal(f.state.queries.some(({ sql }) => /team_jobs|team_job_messages/.test(sql)), false);

  const client = { checkout: { sessions: { retrieve: async () => session } } } as unknown as Stripe;
  const verified = await verifyOfferPayment("personal_lesson", session.id, f.q, client);
  assert.ok(verified);
  const cheap = { checkout: { sessions: { retrieve: async () => ({ ...session, amount_total: 100 }) } } } as unknown as Stripe;
  assert.equal(await verifyOfferPayment("personal_lesson", session.id, f.q, cheap), null);

  let saves = 0; const mails: string[] = [];
  const deps = {
    verify: async () => verified, email: async () => { throw Error("business email used"); },
    save: async () => ({ created: ++saves === 1 }),
    lessonEmail: async (input: { name: string; timeline: string }) => { mails.push(`${input.name}: ${input.timeline}`); return { ok: true as const, providerId: "mock" }; },
  };
  const request = new NextRequest("https://example.com/api/intake", { method: "POST" });
  const details = new FormData();
  details.set("session_id", session.id); details.set("details", "A chore chart");
  assert.equal((await handleServiceOnboarding(request, details, "personal_lesson", deps)).status, 422);
  details.set("times", "Sat 10am Eastern");
  assert.equal((await handleServiceOnboarding(request, details, "personal_lesson", deps)).status, 200);
  assert.equal((await handleServiceOnboarding(request, details, "personal_lesson", deps)).status, 200);
  assert.deepEqual(mails, ["Maya Reed: Sat 10am Eastern"]);
  assert.equal((await handleServiceOnboarding(request, details, "personal_lesson", { ...deps, verify: async () => null })).status, 422);
});
