import assert from "node:assert/strict";
import test from "node:test";
import { leadSubjectName, validateIntake } from "../lib/acquisition/intake";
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
