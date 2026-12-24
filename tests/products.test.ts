import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { appHomes } from "../lib/app-homes";
import { getProduct } from "../lib/dev/universe";
import { priceLine } from "../lib/app-prices";
import { dreamcatcherRelease } from "../lib/releases";
import {
  engagementShapes,
  labProducts,
  replyPromise,
  shippedProducts,
  siteProducts,
} from "../lib/products";

// The site layer over the evidence registry. These tests keep the studio
// site from presenting anything the registry does not back.

const root = path.resolve(import.meta.dirname, "..");
const exists = (rel: string) => fs.existsSync(path.join(root, rel));
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

test("every shipped product is public in the registry, links to the App Store, and uses only authentic screens", () => {
  assert.equal(shippedProducts.length, 9);
  for (const product of shippedProducts) {
    assert.equal(product.stage, "public", `${product.name} is shipped but not stage public`);
    assert.equal(product.reach, "public");
    assert.ok(product.appStore, `${product.name} has no App Store listing`);
    assert.match(product.appStore!.url, /^https:\/\/apps\.apple\.com\/us\/app\//);
    assert.match(product.appStore!.verifiedAt, /^\d{4}-\d{2}-\d{2}$/);
    for (const screen of product.screens) {
      assert.ok(exists(`public${screen.src}`), `missing public${screen.src}`);
      assert.ok(screen.alt.length > 10, `${screen.src} needs a real alt`);
    }
    if (product.href.startsWith("/")) {
      assert.ok(product.screens.length >= 1, `${product.name} shows no authentic screenshot`);
      assert.ok(product.page || Object.values(appHomes).some(app => `/${app.slug}` === product.href) || exists(`app${product.href}/page.tsx`), `${product.name} has no page copy`);
      assert.ok(exists(`app${product.href}/page.tsx`), `${product.href} has no route`);
    } else {
      assert.equal(product.href, product.appStore!.url, "listing-only cards open the verified store listing");
    }
  }
});

test("Dreamcatcher is shipped with its verified free App Store release; Teacher's Pet has its verified public release", () => {
  const dreamcatcher = shippedProducts.find(product => product.slug === "dreamcatcher");
  assert.ok(dreamcatcher);
  assert.equal(dreamcatcher.stage, "public");
  assert.equal(dreamcatcher.verifiedAt, "2026-12-23");
  assert.deepEqual(dreamcatcher.appStore, {
    url: "https://apps.apple.com/us/app/dreamcatcher-lucid-dreams/id6821750717",
    version: "2.4",
    verifiedAt: "2026-12-23",
    releasedAt: "2026-11-19",
    priceLine: priceLine("dreamcatcher"),
  });
  assert.equal(dreamcatcher.appStore.url, dreamcatcherRelease.url);
  assert.match(dreamcatcher.appStore.priceLine, /^Free to download/);
  assert.equal(getProduct("dreamcatcher")?.actions[0].href, dreamcatcherRelease.url);
  assert.ok(!labProducts.some(product => product.slug === "teachers-pet"));
  const teachersPet = shippedProducts.find(product => product.slug === "teachers-pet");
  assert.ok(teachersPet);
  assert.equal(teachersPet.stage, "public");
  assert.deepEqual(teachersPet.appStore, {
    url: "https://apps.apple.com/us/app/teachers-pet-personal-school/id6808981717",
    version: "1.2.1",
    verifiedAt: "2026-12-13",
    releasedAt: "2026-11-19",
    priceLine: priceLine("teachers-pet"),
  });
  assert.ok(teachersPet.evidence.some(item => item.source.includes("6808981717")));
});

test("every demo clip is cut from a QA-verified master and ships both renditions and a poster", () => {
  for (const product of siteProducts.filter((p) => p.demo)) {
    const demo = product.demo!;
    assert.match(demo.master, /QA PASS 2026-\d{2}-\d{2}/, `${product.name}: the demo must name its master and QA date`);
    for (const file of [demo.src, demo.srcSmall, demo.poster]) {
      assert.ok(exists(`public${file}`), `missing public${file}`);
    }
    assert.equal(demo.captions.length, 3);
    assert.ok(demo.seconds >= 12 && demo.seconds <= 25, `${product.name}: a key interaction is 12–25 seconds`);
  }
});

test("lab products are never presented as shipped", () => {
  assert.ok(labProducts.length >= 2);
  for (const product of labProducts) {
    assert.notEqual(product.stage, "public", `${product.name} is public but listed in the lab`);
    assert.equal(product.appStore, undefined, `${product.name} carries an App Store listing in the lab`);
    assert.ok(product.notYetShort.startsWith("Not yet"), `${product.name}: the card's honest line must start with "Not yet"`);
    if (product.href.startsWith("/")) {
      assert.ok(exists(`app${product.href}/page.tsx`), `${product.href} has no route`);
    } else {
      assert.match(product.href, /^https:\/\/testflight\.apple\.com\//);
    }
  }
});

test("the site never claims more than the registry", () => {
  for (const product of siteProducts) {
    const registry = getProduct(product.slug)!;
    assert.equal(product.status, registry.status);
    assert.equal(product.verifiedAt, registry.verifiedAt);
    assert.ok(product.blurb.length > 40);
    assert.doesNotMatch(product.blurb, /\b(revolutionary|cutting-edge|seamless|innovative|transformative|empower|leverage)\b/i, `${product.name}: banned vocabulary`);
  }
});

test("the commercial offer is three shapes with proof, and one reply promise", () => {
  assert.equal(engagementShapes.length, 3);
  for (const shape of engagementShapes) {
    assert.ok(shape.proof.length > 10, `${shape.title} names no shipped proof`);
    assert.ok(shape.timeline.length > 5);
  }
  assert.match(replyPromise, /business days?|week/);
  for (const file of ["app/page.tsx", "app/start/page.tsx"]) {
    assert.match(read(file), /replyPromise/, `${file} must read the reply promise from the registry, not hard-code it`);
  }
});

test("the homepage reads verified products and adds the approved B2B path", () => {
  const page = read("app/page.tsx");
  assert.match(page, /from "@\/lib\/products"/);
  assert.match(page, /withLiveListings\(shippedProducts\)/);
  assert.match(page, /onPhone\.map/);
  assert.match(page, /alsoShipped\.map/);
  assert.match(page, /labProducts\.map/);
  assert.match(page, /Revenue Leak Audit/);
  assert.match(page, /work-with-us\?src=home/);
  assert.doesNotMatch(page, /Quick Fix|Landing Page Rebuild/i);
  assert.doesNotMatch(page, /from "@\/lib\/commercial"/);
});
