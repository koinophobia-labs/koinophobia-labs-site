import fs from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { require as tsxRequire } from "tsx/cjs/api";

const { shippedProducts } = tsxRequire("../lib/products.ts", import.meta.url);
// Home renders every shipped product; withLiveListings only refreshes metadata.

const outputDirectory = "artifacts/koi-visuals";
const destinations = [
  ["surface", "01-surface.png"],
  ["shipped", "02-shipped.png"],
  ["manga", "03-manga.png"],
  ["lab", "04-lab.png"],
  ["blake", "05-blake.png"],
  ["work", "06-work-with-me.png"],
  ["start", "07-final-koi-contact.png"],
];

fs.mkdirSync(outputDirectory, { recursive: true });

async function pageTarget() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const targets = await fetch("http://127.0.0.1:9222/json/list").then(
        (response) => response.json(),
      );
      const page = targets.find((target) => target.type === "page");
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome can take a moment to publish its debugging target.
    }
    await wait(250);
  }
  throw new Error("Chrome did not expose a page target on port 9222.");
}

const socket = new WebSocket(await pageTarget());
const pending = new Map();
let sequence = 0;

socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (!message.id || !pending.has(message.id)) return;
  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) reject(new Error(message.error.message));
  else resolve(message.result);
});

await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

function send(method, params = {}) {
  sequence += 1;
  return new Promise((resolve, reject) => {
    pending.set(sequence, { resolve, reject });
    socket.send(JSON.stringify({ id: sequence, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ??
        result.exceptionDetails.text ??
        "Page evaluation failed.",
    );
  }
  return result.result.value;
}

async function waitFor(expression, label, timeout = 20_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await wait(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function capture(filename) {
  const screenshot = await send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
  });
  fs.writeFileSync(
    `${outputDirectory}/${filename}`,
    Buffer.from(screenshot.data, "base64"),
  );
}

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1440,
  height: 1000,
  deviceScaleFactor: 1,
  mobile: false,
});
await send("Page.navigate", { url: "http://127.0.0.1:3000/" });
// A runner without WebGL gets the still page; both are the finished homepage.
await waitFor(`["3d", "still"].includes(document.querySelector(".dv")?.dataset.world)`, "the homepage to settle on 3D or still");
await wait(900);

const page = await evaluate(`(() => ({
  mode: document.querySelector(".dv").dataset.world,
  stops: [...document.querySelectorAll("main .dest")].map((section) => section.id),
  mapLinks: document.querySelectorAll(".dv__map a").length,
  apps: document.querySelectorAll(".dv__app").length + document.querySelectorAll(".cards .pcard").length,
  overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
}))()`);
const stops = destinations.map(([id]) => id);
if (JSON.stringify(page.stops) !== JSON.stringify(stops) || page.mapLinks !== stops.length ||
    page.apps !== shippedProducts.length || page.overflow) {
  throw new Error(`The homepage is incomplete: ${JSON.stringify(page)}`);
}

await evaluate(`document.documentElement.style.scrollBehavior = "auto"`);
for (const [id, filename] of destinations) {
  await evaluate(`window.scrollTo(0, document.getElementById(${JSON.stringify(id)}).getBoundingClientRect().top + window.scrollY)`);
  await waitFor(`document.querySelector('.dv__map [aria-current]')?.dataset.stopLink === ${JSON.stringify(id)}`, `the ${id} stop`);
  await wait(1200);
  await capture(filename);
}
console.log(`Captured ${destinations.length} stops in ${page.mode} mode.`);
socket.close();
