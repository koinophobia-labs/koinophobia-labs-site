import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import CityIdeasPage, { generateMetadata, generateStaticParams } from "../app/its-a-date/ideas/[city]/page";
import IdeasIndexPage, { metadata as ideasMetadata } from "../app/its-a-date/ideas/page";
import ItsADatePage, { metadata as landingMetadata } from "../app/its-a-date/page";
import sitemap from "../app/sitemap";
import { ITS_A_DATE_APP_STORE_URL, itsADateCta, withUtm } from "../lib/its-a-date";
import { cities, groupFor, venueSite } from "../lib/its-a-date-ideas";

const root = path.resolve(import.meta.dirname, "..");
const spotFiles = fs.readdirSync(path.join(root, "lib/its-a-date-ideas/spots")).filter((file) => file.endsWith(".json"));

async function renderCity(slug: string) {
  const params = Promise.resolve({ city: slug });
  const [element, meta] = await Promise.all([CityIdeasPage({ params }), generateMetadata({ params })]);
  return { $: load(renderToStaticMarkup(element)), meta };
}

test("every city page renders from its spot file and has a unique title", async () => {
  const params = generateStaticParams().map((p) => p.city).sort();
  assert.equal(params.length, 10);
  assert.deepEqual(params, spotFiles.map((file) => file.replace(/\.json$/, "")).sort());

  const titles = new Set<string>();
  for (const slug of params) {
    const { $, meta } = await renderCity(slug);
    const city = cities.find((c) => c.slug === slug)!;
    const file = JSON.parse(fs.readFileSync(path.join(root, "lib/its-a-date-ideas/spots", `${slug}.json`), "utf8"));
    const title = (meta.title as { absolute: string }).absolute;
    assert.match(title, new RegExp(`^Date ideas in ${city.name}: \\d+0\\+ spots `), slug);
    assert.equal($("h1").text(), title, slug);
    titles.add(title);

    // Every open spot is listed once, with our own words, and the Black-owned label where flagged.
    const open = file.spots.filter((s: { status: string }) => s.status === "open");
    assert.equal($(".iad-spot").length, open.length, slug);
    assert.equal($(".iad-spot__badge").length, open.filter((s: { blackOwned: boolean }) => s.blackOwned).length, slug);
    for (const spot of open) assert.ok($.text().includes(spot.why), `${slug}: ${spot.id}`);

    // Indexable, with ItemList JSON-LD, and it ends with the It's a Date CTA.
    assert.deepEqual(meta.robots, { index: true, follow: true });
    const ld = JSON.parse($("script[type='application/ld+json']").html()!);
    assert.equal(ld["@type"], "ItemList");
    assert.equal(ld.itemListElement.length, open.length);
    assert.equal($("main > section").last().attr("class"), "iad-band");
    assert.match($(".iad-band a.iad-cta").attr("data-analytics-label")!, new RegExp(`its-a-date:ideas-${slug}:`));

    // No street addresses and no coordinates on the page.
    assert.doesNotMatch($.html(), /"latitude"|"streetAddress"|"lat":/);
  }
  assert.equal(titles.size, 10, "city titles must be unique");
});

test("venue links only go to the venue's own site, with UTM tags", async () => {
  assert.equal(venueSite("Kasama", ["https://www.theinfatuation.com/chicago/x", "https://www.kasamachicago.com/"]), "https://www.kasamachicago.com/");
  assert.equal(venueSite("Vue at Hotel Washington", ["https://washington.org/visit-dc/rooftop-bars"]), null);
  assert.equal(venueSite("CultureMap City Rink", ["https://fortworth.culturemap.com/news/x"]), null);
  assert.equal(venueSite("Brooklyn Bowl", ["https://www.brooklynbowl.com/brooklyn/events/detail/x"]), "https://www.brooklynbowl.com/");
  const { $ } = await renderCity("chicago");
  const links = $(".iad-spot__name a").map((_, a) => $(a).attr("href")).get();
  assert.ok(links.length > 10);
  for (const href of links) {
    const url = new URL(href);
    assert.doesNotMatch(url.hostname, /infatuation|timeout|resy|choosechicago/);
    assert.equal(url.searchParams.get("utm_source"), "koinophobialabs");
    assert.equal(url.searchParams.get("utm_campaign"), "ideas-chicago");
  }
});

test("spots group by vibe, with free and $ under free and cheap", () => {
  assert.equal(groupFor({ price: "free", vibe: { culture: 1 } }), "free");
  assert.equal(groupFor({ price: "$", vibe: { lively: 1 } }), "free");
  assert.equal(groupFor({ price: "$$", vibe: { music: 0.9, cozy: 0.4 } }), "lively");
  assert.equal(groupFor({ price: "$$$", vibe: { laughs: 0.9 } }), "play");
  for (const city of cities) assert.ok(city.groups.some((g) => g.group.id === "free"), city.slug);
});

test("the CTA joins the beta now and switches to the App Store when LIVE flips", () => {
  const beta = itsADateCta("landing", false, null);
  assert.equal(beta.label, "Join the beta");
  assert.match(beta.href, /^mailto:blake@koinophobialabs\.com\?subject=/);
  assert.match(decodeURIComponent(beta.href), /page=landing/);
  const tf = itsADateCta("ideas-chicago", false, "https://testflight.apple.com/join/ABCDEFGH");
  assert.equal(new URL(tf.href).searchParams.get("utm_campaign"), "ideas-chicago");
  assert.equal(tf.event, "testflight_click");
  const live = itsADateCta("ideas", true);
  assert.equal(live.event, "app_store_click");
  assert.ok(live.href.startsWith(ITS_A_DATE_APP_STORE_URL));
  assert.equal(new URL(live.href).searchParams.get("utm_source"), "koinophobialabs");
  assert.equal(withUtm("mailto:a@b.c", "x"), "mailto:a@b.c");
});

test("the landing page and the ideas index render, are indexable and are in the sitemap", () => {
  const landing = load(renderToStaticMarkup(ItsADatePage()));
  assert.equal(landing("h1").text(), "Your wingman for real dates.");
  assert.equal(landing("a.iad-cta").first().text(), "Get it on the App Store");
  assert.equal(landing(".iad-cities a").length, 10);
  assert.equal(landing(".iad-cities h2").text(), "Date ideas near you");
  // Calm and picture-led: one hero, three how-it-works tiles, city chips, one closing CTA; no demo slot.
  assert.deepEqual(landing(".iad-step__label").map((_, el) => landing(el).text()).get(), ["Pick your vibe", "Get a real plan", "Go."]);
  assert.equal(landing(".iad-scene").length, 1);
  assert.equal(landing(".iad-demo").length, 0);
  assert.equal(landing(".iad-band").length, 1);
  assert.ok(landing(".iad-scene .iad-land__line").text().split(/\s+/).length <= 8);
  assert.deepEqual(landingMetadata.robots, { index: true, follow: true });

  const index = load(renderToStaticMarkup(IdeasIndexPage()));
  assert.equal(index(".iad-citygrid a").length, 10);
  assert.deepEqual(ideasMetadata.robots, { index: true, follow: true });

  const urls = sitemap().map((entry) => entry.url);
  for (const p of ["/its-a-date", "/its-a-date/ideas", ...cities.map((c) => c.path)]) {
    assert.ok(urls.includes(`https://koinophobialabs.com${p}`), p);
  }
});

test("every painting the new pages use is WebP under 150 KB", () => {
  const used = new Set<string>();
  for (const file of ["app/its-a-date/page.tsx", "app/its-a-date/ideas/page.tsx", "app/its-a-date/ideas/[city]/page.tsx", "app/its-a-date/ideas/opengraph-image.tsx", "lib/its-a-date-ideas/index.ts", "lib/its-a-date-demo.ts"]) {
    for (const match of fs.readFileSync(path.join(root, file), "utf8").matchAll(/\/its-a-date\/art\/([a-z-]+\.webp)/g)) used.add(match[1]);
  }
  assert.ok(used.size >= 10);
  for (const name of used) {
    const bytes = fs.readFileSync(path.join(root, "public/its-a-date/art", name));
    assert.equal(bytes.subarray(8, 12).toString("ascii"), "WEBP", name);
    assert.ok(bytes.length <= 150 * 1024, name);
  }
});
