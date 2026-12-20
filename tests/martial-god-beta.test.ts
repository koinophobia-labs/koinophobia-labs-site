import test from "node:test";
import assert from "node:assert/strict";
import { betaDedupeKey, betaLeadInput, validateBetaSignup, MARTIAL_GOD_BETA_SOURCE } from "../lib/martial-god-beta";

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

test("accepts an email and a platform, lowercasing the email", () => {
  const { signup, errors } = validateBetaSignup(form({ email: " Fan@Example.COM ", platform: "PlayStation" }));
  assert.equal(errors, undefined);
  assert.equal(signup?.email, "fan@example.com");
  assert.equal(signup?.platform, "PlayStation");
});

test("rejects a bad email and an unknown platform", () => {
  const { signup, errors } = validateBetaSignup(form({ email: "nope", platform: "Xbox" }));
  assert.equal(signup, undefined);
  assert.ok(errors?.email);
  assert.ok(errors?.platform);
});

test("rejects overlong optional fields", () => {
  const { errors } = validateBetaSignup(form({ email: "a@b.co", platform: "Either", name: "x".repeat(81), games: "y".repeat(301) }));
  assert.ok(errors?.name);
  assert.ok(errors?.games);
});

test("one sign-up per email, whatever the case", () => {
  assert.equal(betaDedupeKey("Fan@Example.com"), betaDedupeKey(" fan@example.com "));
});

test("maps to a CRM lead tagged with the beta source", () => {
  const lead = betaLeadInput({ name: "", email: "a@b.co", platform: "PC (Steam)", games: "Tekken" });
  assert.equal(lead.source, MARTIAL_GOD_BETA_SOURCE);
  assert.equal(lead.name, "Beta tester");
  assert.match(lead.biggestProblem, /PC \(Steam\)/);
  assert.match(lead.notes || "", /Tekken/);
});
