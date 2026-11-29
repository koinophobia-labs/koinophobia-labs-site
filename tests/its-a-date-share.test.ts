import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  b64urlDecode,
  b64urlEncode,
  buildPlanLink,
  buildReplyLink,
  decodePlanFragment,
  decodeReplyFragment,
  deflateStored,
  displayDate,
  displayTime,
  encodePayload,
  inflate,
  inflateRawJs,
  makeReply,
  paintingFor,
  type SharedPlan,
} from "../lib/its-a-date-share";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

export const samplePlan: SharedPlan = {
  v: 1,
  id: "3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b0c",
  t: "Saturday in Wicker Park",
  d: "2026-12-05T18:30:00-06:00",
  from: "Jordan",
  s: [
    { id: "s1", n: "Wine bar", k: "winebar", at: "18:30", a: "Wicker Park" },
    { id: "s2", n: "Noodles on Division", k: "noodles", at: "19:45", a: "Ukrainian Village" },
    { id: "s3", n: "Cinnamon rolls", k: "dessert", at: "21:15", a: "Wicker Park" },
  ],
};

const fragmentOf = (link: string) => link.slice(link.indexOf("#"));

test("a plan link round-trips through deflate-raw and base64url", async () => {
  const link = await buildPlanLink(samplePlan);
  assert.match(link, /^https:\/\/koinophobialabs\.com\/its-a-date\/p#[A-Za-z0-9_-]+$/);
  assert.ok(link.length <= 2048);
  const decoded = await decodePlanFragment(fragmentOf(link));
  assert.deepEqual(decoded, { ok: true, value: samplePlan });
});

test("the reply carries hearts and words per stop and round-trips", async () => {
  const reply = makeReply(samplePlan, "Sam", {
    s1: { h: true, w: "" },
    s2: { h: false, w: "" },
    s3: { h: true, w: "  we HAVE to  " },
  });
  assert.deepEqual(reply, { v: 1, id: samplePlan.id, from: "Sam", r: [{ s: "s1", h: true }, { s: "s3", h: true, w: "we HAVE to" }] });
  const link = await buildReplyLink(reply);
  assert.ok(link);
  assert.match(link, /^https:\/\/koinophobialabs\.com\/its-a-date\/r#[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeReplyFragment(fragmentOf(link)), { ok: true, value: reply });
});

test("the fallback inflater and stored-block deflater agree with the native streams", async () => {
  const json = new TextEncoder().encode(JSON.stringify(samplePlan));
  const native = b64urlDecode((await encodePayload(samplePlan)));
  assert.deepEqual(inflateRawJs(native), json);
  assert.deepEqual(inflateRawJs(deflateStored(json)), json);
  assert.deepEqual(await inflate(deflateStored(json)), json);
  const big = new TextEncoder().encode("ab".repeat(5000) + JSON.stringify(samplePlan).repeat(3));
  const stream = new CompressionStream("deflate-raw");
  const compressed = new Uint8Array(await new Response(new Blob([big]).stream().pipeThrough(stream)).arrayBuffer());
  assert.deepEqual(inflateRawJs(compressed, 1 << 20), big);
});

test("a zlib-wrapped payload is tolerated", async () => {
  const json = new TextEncoder().encode(JSON.stringify(samplePlan));
  const zlib = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const decoded = await decodePlanFragment(`#${b64urlEncode(zlib)}`);
  assert.deepEqual(decoded, { ok: true, value: samplePlan });
});

test("missing, oversized and malformed fragments fail gracefully", async () => {
  assert.deepEqual(await decodePlanFragment(""), { ok: false, reason: "missing" });
  assert.deepEqual(await decodePlanFragment("#"), { ok: false, reason: "missing" });
  assert.deepEqual(await decodePlanFragment(`#${"A".repeat(2049)}`), { ok: false, reason: "too-long" });
  for (const bad of ["#not base64!", "#AAAA", "#%3Cscript%3E", `#${b64urlEncode(new TextEncoder().encode("{}"))}`]) {
    assert.deepEqual(await decodePlanFragment(bad), { ok: false, reason: "malformed" }, bad);
  }
  // Valid encoding, wrong shape: no stops, wrong version, duplicate stop ids, non-string name.
  for (const value of [{ ...samplePlan, s: [] }, { ...samplePlan, v: 2 }, { ...samplePlan, s: [samplePlan.s[0], samplePlan.s[0]] }, { ...samplePlan, s: [{ id: "x", n: 5 }] }]) {
    assert.deepEqual(await decodePlanFragment(`#${await encodePayload(value)}`), { ok: false, reason: "malformed" });
  }
  // A decompression bomb is refused rather than expanded.
  const bomb = await encodePayload({ v: 1, pad: "x".repeat(200_000) });
  assert.ok(bomb.length < 2048);
  assert.deepEqual(await decodePlanFragment(`#${bomb}`), { ok: false, reason: "malformed" });
});

test("words are capped at 80 characters and stripped of controls", () => {
  const reply = makeReply(samplePlan, "", { s1: { h: false, w: `${"é".repeat(90)}‮` } });
  assert.equal(Array.from(reply.r[0].w!).length, 80);
  assert.doesNotMatch(reply.r[0].w!, /[‮]/);
});

test("display helpers", () => {
  assert.equal(displayTime("19:00"), "7 pm");
  assert.equal(displayTime("09:30"), "9:30 am");
  assert.equal(displayTime("00:15"), "12:15 am");
  assert.equal(displayTime("7pm"), "");
  assert.equal(displayDate("2026-12-05T18:30:00-06:00"), "Saturday, December 5");
  assert.equal(displayDate("2026-02-31"), "");
  assert.equal(paintingFor("winebar"), "/its-a-date/art/drinks.webp");
  assert.equal(paintingFor("dessert"), "/its-a-date/art/dessert.webp");
  assert.equal(paintingFor("spaceship"), "/its-a-date/art/mode-together.webp");
});

test("every painting the page can use exists as WebP under 150 KB", () => {
  for (const name of ["active", "class", "coffee", "culture", "dessert", "drinks", "food", "games", "home", "market", "outdoors", "seasonal", "mode-together"]) {
    const file = path.join(root, "public/its-a-date/art", `${name}.webp`);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.subarray(8, 12).toString("ascii"), "WEBP", name);
    assert.ok(bytes.length <= 150 * 1024, name);
  }
});

test("the pages keep the fragment away from servers and analytics, and stay out of search", async () => {
  for (const file of ["app/its-a-date/p/page.tsx", "app/its-a-date/p/SharedPlanView.tsx", "app/its-a-date/r/page.tsx", "lib/its-a-date-share.ts"]) {
    assert.doesNotMatch(read(file), /console\.|@vercel\/analytics|trackStudioEvent|data-analytics|fetch\(|sendBeacon|localStorage|sessionStorage|document\.cookie|dangerouslySetInnerHTML|innerHTML/, file);
  }
  assert.match(read("components/team/PrivateAwareAnalytics.tsx"), /path === "\/its-a-date\/p"/);
  assert.match(read("components/team/PrivateAwareAnalytics.tsx"), /path === "\/its-a-date\/r"/);
  for (const file of ["app/its-a-date/p/page.tsx", "app/its-a-date/r/page.tsx"]) {
    assert.match(read(file), /robots: \{ index: false, follow: false \}/, file);
  }
  const config = (await import("../next.config")).default;
  const headers = await config.headers!();
  for (const source of ["/its-a-date/p", "/its-a-date/r"]) {
    const rule = headers.find(h => h.source === source);
    assert.ok(rule?.headers.some(h => h.key === "X-Robots-Tag" && h.value.includes("noindex")), source);
  }
});

test("app links: the It's a Date entry is added and the other apps are unchanged", () => {
  const aasa = JSON.parse(read("public/.well-known/apple-app-site-association"));
  const [ptc, iad] = aasa.applinks.details;
  assert.deepEqual(ptc.paths, ["/ptc/join*"]);
  assert.deepEqual(iad.appIDs, ["3TY4W55YC5.com.koinophobialabs.itsadate"]);
  assert.deepEqual(iad.paths, ["/its-a-date/p*", "/its-a-date/r*"]);
  assert.deepEqual(iad.components.map((c: Record<string, string>) => c["/"]), ["/its-a-date/p*", "/its-a-date/r*"]);
});
