import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { BOOK_PAGES, PHONE_APPS, STOPS } from "../lib/dive";
import { NAMARU_PAGES } from "../lib/namaru";
import { shippedProducts } from "../lib/products";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const onDisk = (src: string) => fs.existsSync(path.join(root, "public", src));

test("the dive makes every stop, in order, as a real section", () => {
  const page = read("app/page.tsx");
  let last = -1;
  for (const { id } of STOPS) {
    const at = page.indexOf(`id="${id}" data-stop="${id}"`);
    assert.ok(at > last, `${id} is missing or out of order`);
    last = at;
  }
  assert.equal((page.match(/className="dest dest--/g) ?? []).length, STOPS.length);
  assert.match(page, /<Dive \/>/);
  assert.match(read("app/layout.tsx"), /import "\.\/dive\.css"/);
  assert.match(page, /from "@\/lib\/products"/);
  assert.doesNotMatch(page, /Quick Fix|Koi Cave/);
});

test("every way forward from the old homepage is still there", () => {
  const page = read("app/page.tsx");
  for (const href of [
    "/start", "/for-you", "/work-with-us?src=home", "/work-with-me", "/work-with-me#app-store-packages",
    "/shipped", "/lab", "/blake", "/log", "/privacy", "/manga", "#shipped", "#work", "#surface",
  ]) assert.ok(page.includes(`href="${href}"`), `the homepage no longer links to ${href}`);
  for (const path of ["NAMARU_PATH", "SHINKA_PATH", "MANGA_PATH"]) assert.ok(page.includes(`href={${path}}`), path);
  for (const label of ["home_work", "home_start", "namaru", "shinka", "email"]) assert.ok(page.includes(`data-analytics-label="${label}"`), label);
});

test("the phone shows shipped apps with real screens that exist", () => {
  for (const app of PHONE_APPS) {
    const product = shippedProducts.find((p) => p.slug === app.slug);
    assert.ok(product?.appStore, `${app.slug} is not a shipped App Store app`);
    assert.ok(app.shots.length > 0);
    for (const shot of app.shots) assert.ok(onDisk(shot), `missing public${shot}`);
  }
  // Every other shipped app still gets its card.
  assert.match(read("app/page.tsx"), /shipped\.filter\(\(p\) => !onPhone\.some/);
});

test("the 3D book only opens pages that are already free", () => {
  assert.equal(BOOK_PAGES % 2, 0, "a leaf has two sides");
  assert.ok(BOOK_PAGES <= NAMARU_PAGES.length);
  for (const { src } of NAMARU_PAGES.slice(0, BOOK_PAGES)) assert.ok(onDisk(src), `missing public${src}`);
});

test("the page is complete without the 3D world", () => {
  const dive = read("components/dive/Dive.tsx"), holds = read("components/dive/Holds.tsx"), css = read("app/dive.css");
  assert.match(dive, /prefers-reduced-motion: reduce/);
  assert.match(dive, /saveData/);
  assert.match(dive, /effectiveType/);
  assert.match(dive, /await import\("\.\/world"\)/, "three.js must not be in the first load");
  assert.equal((holds.match(/className="dv__flat /g) ?? []).length, 3, "phone, book and covers each need an ordinary picture");
  // A picture hides only once its own 3D object is ready to replace it.
  assert.match(css, /\[data-world="3d"\] \.dv__hold\[data-ready="true"\] \.dv__flat/);
  assert.match(read("components/dive/world.ts"), /webglcontextlost/);
  assert.match(read("components/dive/world.ts"), /document\.hidden/);
  for (const file of ["/dive/koi.bin", "/dive/koi-detail.webp", "/dive/koi-detail-small.webp", "/koi/poster-surface.webp"]) assert.ok(onDisk(file), file);
});

test("the layout loads three font families and the site stylesheets, nothing from the agency era", () => {
  const layout = read("app/layout.tsx");
  for (const family of ["Sora", "Newsreader", "JetBrains_Mono"]) assert.match(layout, new RegExp(family));
  for (const gone of ["Inter", "Archivo", "IBM_Plex_Mono"]) assert.doesNotMatch(layout, new RegExp(`\\b${gone}\\b`));
  for (const css of ["tokens.css", "site.css", "motion.css", "dive.css"]) assert.match(layout, new RegExp(css));
  for (const gone of ["commercial.css", "front-office.css", "dev-home.css", "home.css", "brand-intro.css", "koi-world.css"]) {
    assert.doesNotMatch(layout, new RegExp(`"\\./${gone}"`), `${gone} is still imported`);
  }
});

test("without 3D the book still shows every page, two at a time", () => {
  const holds = read("components/dive/Holds.tsx");
  // Leaf n shows page 2n on the right and 2n + 1 on the left, so none is skipped.
  assert.match(holds, /src: pages\[leaf \* 2 - 1\]/);
  assert.match(holds, /src: pages\[leaf \* 2\]/);
  assert.match(holds, /spread\.map/);
  // Left to right, like the printed paperbacks: the right side of the book goes forward.
  assert.match(holds, /r\.width \/ 2 \? -1 : 1/);
});

test("every book has its real back cover and spine", () => {
  const page = read("app/page.tsx");
  for (const file of ["/namaru/back.webp", "/namaru/spine.webp", "/shinka/back.webp", "/shinka/spine.webp", "/shinka/vol2-back.webp", "/shinka/vol2-spine.webp"]) {
    assert.ok(page.includes(file), `${file} is not on the page`);
    assert.ok(onDisk(file), `${file} is missing`);
  }
});

test("prices, the builder's tools and the still page survive the 3D design", () => {
  const page = read("app/page.tsx"), css = read("app/dive.css");
  assert.match(page, /\{product\.platforms\} · \{product\.chip\}/, "each app on the phone must say what it costs");
  assert.match(page, /using AI coding agents/);
  assert.match(css, /\.dv \.cards \{[^}]*grid-auto-flow: row/, "the other apps must stack, not hide off-screen");
});

test("scripts and workflows check the page that exists", () => {
  for (const file of ["scripts/capture-koi-world.mjs", "scripts/verify-koi-world.mjs", "scripts/qa-rebuild.mjs", "scripts/blake-release-qa.mjs", "scripts/audit-koi-contrast.mjs", ".github/workflows/koi-visual-smoke.yml"]) {
    assert.doesNotMatch(read(file), /\.kw__|koi-world\.css|koiReady|components\/koi/, file);
  }
});

test("every tab stands in the same water as the homepage", () => {
  for (const page of ["shipped", "manga", "work-with-me", "blake", "start", "lab", "log", "for-you", "work-with-us", "services", "audit", "case-studies", "shinka", "namaru-masakame", "privacy"]) {
    const source = read(`app/${page}/page.tsx`);
    assert.match(source, /className="site dv dv--tab/, page);
    assert.match(source, /<Dive \/>/, page);
  }
  // Tabs must not count as homepage journey stops in analytics.
  assert.match(read("components/dive/Dive.tsx"), /if \(!tab\) window\.dispatchEvent/);
  assert.match(read("app/shipped/page.tsx"), /<PhoneHold/);
  const manga = read("app/manga/page.tsx");
  assert.match(manga, /<BookHold/);
  assert.match(manga, /<CoverHold/);
});
