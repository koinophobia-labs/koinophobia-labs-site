import test from "node:test";
import assert from "node:assert/strict";
import { callBlockReason } from "../lib/team/call-domain";

const now = new Date("2026-12-01T18:00:00Z");

test("fresh A/B lead with a number can be called", () => {
  assert.equal(callBlockReason("(512) 555-0100", "A", "2026-12-01T10:00:00Z", now), null);
  assert.equal(callBlockReason("15125550100", "B", null, now), null);
});
test("stale finding says recheck, with its age, not 'no number'", () => {
  const r = callBlockReason("512-555-0100", "recheck", "2026-11-28T12:00:00Z", now)!;
  assert.match(r, /^Recheck needed before calling \(last checked 3 days ago\)/);
  assert.doesNotMatch(r, /number/i);
  assert.match(callBlockReason("512-555-0100", "recheck", "2026-11-30T12:00:00Z", now)!, /1 day ago/);
  assert.match(callBlockReason("512-555-0100", "recheck", null, now)!, /^Recheck needed before calling\. /);
});
test("weak finding is not a call lead", () => {
  assert.match(callBlockReason("512-555-0100", "hold", null, now)!, /^Not a call lead/);
});
test("missing or invalid number says so", () => {
  for (const p of ["", null, undefined, "555-0100"]) assert.match(callBlockReason(p, "A", null, now)!, /No business number on file/);
});
test("preview and reconnecting win", () => {
  assert.equal(callBlockReason("", "hold", null, now, { readonly: true }), "Preview · calls disabled");
  assert.match(callBlockReason("512-555-0100", "A", null, now, { stale: true })!, /^Reconnecting/);
});
