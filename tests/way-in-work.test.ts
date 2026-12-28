import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { checkoutOffers } from "../lib/acquisition/services-config";
import { partnerOffers } from "../lib/acquisition/partner-offers";
import { JOBS, introLink, introResumeLine, share } from "../lib/work/catalog";
test("every job says the person is paid, and prices match what the site sells", () => {
  assert.equal(new Set(JOBS.map(j => j.id)).size, 4);
  for (const j of JOBS) { assert.match(j.message, /I get paid if you hire him\. Want to see what it costs\?$/); assert.doesNotMatch(j.message, /Koinophobia|guarantee/i); assert.equal(j.spot.length, 3); }
  const from = Object.fromEntries(JOBS.map(j => [j.id, j.from]));
  assert.deepEqual(from, { "app-build": 250000, "website-fix": partnerOffers.fix.amount, "new-website": 250000, personal: 7500 });
  // Every price in the answers is a real price.
  const real = new Set(JOBS.flatMap(j => j.offers.map(o => o.price)));
  for (const j of JOBS) { assert.equal(Math.min(...j.offers.map(o => o.price)), j.from); for (const a of j.answers) for (const [, d] of a.a.matchAll(/\$(\d[\d,]*\d)/g)) assert.ok(real.has(Number(d.replace(",", "")) * 100)); }
  for (const o of JOBS.flatMap(j => j.offers).filter(o => o.pay)) assert.equal(o.price, checkoutOffers[o.pay!].amount); // What the page says is what Stripe charges.
  for (const j of JOBS) for (const [, dollars] of j.message.matchAll(/\$(\d[\d,]*\d)/g)) assert.equal(Number(dollars.replace(",", "")) * 100, j.from);
});
test("20%, rounded to the cent", () => { assert.equal(share(250000), 50000); assert.equal(share(29900), 5980); assert.equal(share(4995), 999); });
test("the resume line needs a real client", () => { assert.equal(introResumeLine(0, 0), null); assert.match(introResumeLine(2, 279900)!, /^Closed 2 sales worth \$2,799 /); });
test("links open the customer's page", () => assert.equal(introLink("abc"), "https://koinophobialabs.com/way-in/hello/abc"));
test("the customer's page sits outside the selling desk's switch", () => { assert.ok(existsSync("app/way-in/hello/[code]/page.tsx")); assert.doesNotMatch(readFileSync("app/way-in/hello/[code]/page.tsx", "utf8"), /earnEnabled/); });
