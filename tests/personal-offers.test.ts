import assert from "node:assert/strict";
import test from "node:test";
import { validateIntake } from "../lib/acquisition/intake";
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
  }
});

test("an unknown offer stays an ordinary idea", () => {
  assert.equal(validateIntake(form("constructor")).input?.serviceInterest, "Start form: idea");
});
