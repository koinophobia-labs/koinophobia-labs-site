import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createBook, type Book } from "./book3d";
import { createFlow } from "./flow";
import { createKoi, readKoi } from "./koi3d";
import { createPhone, type Phone } from "./phone3d";

/**
 * The one 3D scene behind the homepage and every tab, drawn on a fixed canvas behind ordinary HTML.
 *
 * The page is the source of truth. Every object looks up the element it stands
 * in for (`data-hold="phone" | "book" | "covers"`) and is placed over it each
 * frame, so scrolling, links, keyboard and layout all stay the browser's job.
 * Which screenshot or page is showing is read from `data-shot` / `data-leaf`,
 * and which side of a book faces you from `data-side`.
 */

const CAMERA_Z = 12;
const FOV = 30;
const NARROW = "(max-width: 900px)";

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (v: number) => { const b = clamp(v); return b * b * (3 - 2 * b); };
const near = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

const waterFragment = /* glsl */ `
  uniform float uTime, uDepth, uAspect, uDrift;
  uniform vec2 uGlowAt;
  uniform vec3 uGlow, uTap;
  uniform sampler2D uFlow;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // Light focused by a moving surface: thin bright lines where two wave fields agree.
  float web(vec2 p) {
    p += 0.7 * vec2(noise(p * 0.9 + uTime * 0.13), noise(p * 0.9 + 7.0 - uTime * 0.11));
    float a = abs(noise(p * 1.7 + uTime * 0.09) - 0.5), b = abs(noise(p * 2.3 - uTime * 0.12 + 3.0) - 0.5);
    return pow(1.0 - clamp(a + b, 0.0, 1.0), 14.0);
  }
  void main() {
    // Look at the water where it came from, so light is carried by the current.
    vec4 flow = texture2D(uFlow, vUv);
    vec2 away = (vUv - uTap.xy) * vec2(uAspect, 1.0);
    float far = length(away), ring = exp(-pow((far - uTap.z * 0.42) * 16.0, 2.0)) * exp(-uTap.z * 2.2) * step(0.001, uTap.z);
    vec2 moved = flow.zw + away / max(far, 0.001) * ring * 0.12;
    vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y) - moved;
    float shallow = 1.0 - smoothstep(0.0, 0.34, uDepth);
    vec3 c = mix(vec3(0.006, 0.010, 0.016), vec3(0.014, 0.026, 0.038), vUv.y * (0.45 + 0.55 * shallow));
    // Shafts fall from one place above the page and thin out on the way down.
    vec2 from = p - vec2(-0.25, 1.5);
    float angle = atan(from.x, -from.y);
    float shaft = noise(vec2(angle * 9.0 + uTime * 0.05, 1.0)) * noise(vec2(angle * 21.0 - uTime * 0.08, 4.0));
    shaft *= smoothstep(-0.25, 1.05, vUv.y) * exp(-abs(angle) * 1.5);
    c += vec3(0.20, 0.33, 0.42) * shaft * (0.10 + 0.42 * shallow);
    // The underside of the surface, seen only near the top.
    vec2 plane = vec2(p.x / (1.25 - vUv.y), 1.0 / (1.25 - vUv.y));
    c += vec3(0.30, 0.44, 0.54) * web(plane * 1.3) * smoothstep(0.42, 1.0, vUv.y) * shallow * 0.34;
    // Slow silt, moving with the scroll.
    c += vec3(0.010, 0.016, 0.022) * noise(vec2(p.x * 1.6, p.y * 1.6 - uDrift * 0.35) + uTime * 0.02);
    // Stirred water catches light: fine lines, brightest where it moved most.
    float stir = smoothstep(0.015, 0.26, length(moved) + length(flow.xy) * 0.12);
    float lines = web(p * 3.1) + 0.55 * web(p * 5.3 + 11.0);
    vec3 lit = (vec3(0.20, 0.36, 0.46) + uGlow * 0.30) * stir * (lines * 1.15 + 0.13);
    lit += vec3(0.16, 0.26, 0.32) * ring * (0.35 + lines);
    // Never so bright that words over it are hard to read.
    const vec3 most = vec3(0.18, 0.30, 0.40);
    c += most * (1.0 - exp(-lit / most));
    vec2 g = (vUv - uGlowAt) * vec2(uAspect, 1.0);
    c += uGlow * (0.17 * exp(-dot(g, g) * 5.0) + 0.05 * exp(-dot(g, g) * 1.4));
    c += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 200.0;
    gl_FragColor = vec4(max(c, 0.0), 1.0);
  }
`;

const siltVertex = /* glsl */ `
  uniform float uTime, uDrift, uPixels;
  uniform sampler2D uFlow;
  attribute float aSeed;
  varying float vA;
  void main() {
    vec3 p = position;
    p.x += 0.35 * sin(uTime * 0.13 + aSeed * 40.0);
    p.y = mod(p.y + uDrift + uTime * 0.05 * (0.4 + aSeed), 11.0) - 5.5;
    vec4 v = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * v;
    vec4 flow = texture2D(uFlow, clamp(gl_Position.xy / gl_Position.w * 0.5 + 0.5, 0.0, 1.0));
    gl_Position.xy += flow.zw * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) * 1.6 * gl_Position.w;
    gl_PointSize = uPixels * (0.012 + 0.03 * aSeed * aSeed) / -v.z;
    vA = (0.12 + 0.5 * aSeed * aSeed) * (0.65 + 0.35 * sin(uTime * 0.7 + aSeed * 90.0)) * (1.0 + 0.9 * min(1.0, length(flow.zw) * 4.0));
  }
`;
const siltFragment = /* glsl */ `
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    gl_FragColor = vec4(vec3(0.62, 0.78, 0.88) * vA * (1.0 - smoothstep(0.05, 0.5, d)), 1.0);
  }
`;

type Station = { x: number; y: number; z: number; rx: number; rz: number; lift: number; pace: number; size: number; glow: number };

export type World = { stop: () => void };
/** The koi's body and skin, fetched by the page while this code is still arriving. */
export type KoiFiles = [ArrayBuffer, HTMLImageElement];

export async function startWorld(root: HTMLElement, canvas: HTMLCanvasElement, onLost: () => void, files: Promise<KoiFiles>): Promise<World> {
  const narrowQuery = window.matchMedia(NARROW);
  let narrow = narrowQuery.matches;

  // Files first, so a failed download leaves nothing half-built behind.
  const loader = new THREE.TextureLoader();
  const [body, skin] = await files;
  const detail = new THREE.Texture(skin);
  detail.needsUpdate = true;
  let stopped = false;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.autoClear = false;
  const bin: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => { bin.push(x); return x; };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  const pmrem = keep(new THREE.PMREMGenerator(renderer));
  const room = new RoomEnvironment();
  scene.environment = keep(pmrem.fromScene(room, 0.04)).texture;
  room.dispose();
  scene.environmentIntensity = 0.42;
  const key = new THREE.DirectionalLight(0xe8f4ff, 2);
  key.position.set(-3, 5, 5);
  const rim = new THREE.PointLight(0xffffff, 0, 9, 1.6);
  scene.add(key, rim);

  // ---- Water -------------------------------------------------------------
  const water = {
    uTime: { value: 0 }, uDepth: { value: 0 }, uAspect: { value: 1 }, uDrift: { value: 0 },
    uGlowAt: { value: new THREE.Vector2(0.7, 0.5) }, uGlow: { value: new THREE.Color(0, 0, 0) },
    uTap: { value: new THREE.Vector3() }, uFlow: { value: null as THREE.Texture | null },
  };
  // Still water, for devices that cannot run the current.
  const calm = keep(new THREE.DataTexture(new Uint8Array(4), 1, 1));
  calm.needsUpdate = true;
  water.uFlow.value = calm;
  let flow = createFlow(renderer, narrow ? 96 : 144, narrow ? 8 : 14);
  const back = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(2, 2)),
    keep(new THREE.ShaderMaterial({
      uniforms: water, depthTest: false, depthWrite: false, fragmentShader: waterFragment,
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }",
    })),
  );
  back.frustumCulled = false;
  back.renderOrder = -10;
  scene.add(back);

  const count = narrow ? 180 : 420;
  const at = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    at[i * 3] = (Math.random() - 0.5) * 15;
    at[i * 3 + 1] = Math.random() * 11;
    at[i * 3 + 2] = -6 + Math.random() * 13;
    seed[i] = Math.random();
  }
  const siltG = keep(new THREE.BufferGeometry());
  siltG.setAttribute("position", new THREE.BufferAttribute(at, 3));
  siltG.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const silt = { uTime: water.uTime, uFlow: water.uFlow, uDrift: { value: 0 }, uPixels: { value: 1000 } };
  const motes = new THREE.Points(siltG, keep(new THREE.ShaderMaterial({
    uniforms: silt, vertexShader: siltVertex, fragmentShader: siltFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  motes.frustumCulled = false;
  scene.add(motes);

  // ---- Pictures ----------------------------------------------------------
  const pictures = new Map<string, Promise<THREE.Texture>>();
  const loaded = new Map<string, THREE.Texture>();
  const picture = (src: string) => {
    let wait = pictures.get(src);
    if (!wait) {
      wait = loader.loadAsync(src).then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        if (!stopped) { renderer.initTexture(t); loaded.set(src, t); } else t.dispose();
        return t;
      });
      // A missing picture leaves the ordinary <img> showing.
      wait.catch(() => { window.setTimeout(() => pictures.delete(src), 4000); });
      pictures.set(src, wait);
    }
    return wait;
  };

  // ---- Koi ---------------------------------------------------------------
  const koi = createKoi(readKoi(body), detail);
  koi.group.rotation.order = "YZX";
  scene.add(koi.group);
  const swim = {
    phase: -0.9, position: new THREE.Vector3(narrow ? 2.6 : 6.4, narrow ? 0.9 : -1.4, -3.4), velocity: new THREE.Vector3(-1.6, 0.25, 0.9),
    heading: new THREE.Vector3(-0.85, 0.12, 0.5).normalize(), yaw: Math.atan2(-0.5, -0.85), hush: 1, turn: 0, effort: 0.4,
  };
  const now: Station = { x: 0, y: 0, z: 0, rx: 1.5, rz: 2.4, lift: 0.6, pace: 0.36, size: 0.9, glow: 1.75 };

  // ---- Page anchors ------------------------------------------------------
  const holds = (kind: string) => [...root.querySelectorAll<HTMLElement>(`[data-hold="${kind}"]`)];
  const phoneHolds = holds("phone"), bookHold = holds("book")[0], coverHold = holds("covers")[0];
  const stops = [...root.querySelectorAll<HTMLElement>("[data-stop]")];
  const panels = ".dv__door, .lcard, .dv__terms, .pblock, .pcard, .fy-card, .b2b-card, .cs-card, .log-item, .portrait, .b2b-ladder article, .namaru-reader, .foot, form";
  const words = new Map<string, HTMLElement[]>();
  for (const el of stops) {
    // Words inside a panel are covered by the panel.
    const found = [...el.querySelectorAll<HTMLElement>(`h1, h2, h3, p, ${panels}`)].filter((w) => !w.parentElement?.closest(panels));
    words.set(el.dataset.stop!, [...(words.get(el.dataset.stop!) ?? []), ...found]);
  }
  const button = root.querySelector<HTMLElement>("[data-koi-circle]");
  /** An opening with a picture on the left and words on the right leaves no open water for the koi. */
  const paired = !!stops[0]?.querySelector('[data-hold="covers"], .portrait');
  const shots = phoneHolds.map((el) => (el.dataset.shots ?? "").split("|"));
  const accents = phoneHolds.map((el) => new THREE.Color(el.dataset.accent ?? "#7fd8ea"));

  type Seat = { phone: Phone; app: number; src: string; yaw: number; tilt: number };
  const seats: Seat[] = [];
  const seat = (i: number, first: THREE.Texture) => {
    if (!seats[i]) {
      const phone = createPhone(first);
      seats[i] = { phone, app: -1, src: "", yaw: 0, tilt: 0 };
      scene.add(phone.group);
    }
    return seats[i];
  };

  let book: Book | null = null;
  let bookWait = false;
  const pageList = (bookHold?.dataset.pages ?? "").split("|").filter(Boolean);
  const leafShown = { value: 0, open: 0, over: 0 };
  const covers: { book: Book; yaw: number }[] = [];
  let coverWait = false;

  // ---- Size --------------------------------------------------------------
  let width = 1, height = 1, tall = 1, ratio = 1;
  const measure = () => {
    narrow = narrowQuery.matches;
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    ratio = Math.max(0.85, Math.min(window.devicePixelRatio || 1, narrow ? 1.6 : 1.75) * quality);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    tall = 2 * CAMERA_Z * Math.tan((FOV * Math.PI) / 360);
    water.uAspect.value = width / height;
    flow?.size(width / height);
    silt.uPixels.value = (height * ratio) / Math.tan((FOV * Math.PI) / 360);
  };
  let quality = 1;
  const worldX = (px: number) => ((px - width / 2) / height) * tall;
  const worldY = (py: number) => (0.5 - py / height) * tall;
  const box = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, top: r.top, bottom: r.bottom };
  };

  // ---- Hands -------------------------------------------------------------
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const grip = { el: null as HTMLElement | null, id: 0, x: 0, y: 0, dx: 0, moved: false };
  type Turn = { spin: number; speed: number; nod: number };
  const turned: Record<string, Turn> = { phone: { spin: 0, speed: 0, nod: 0 }, covers: { spin: 0, speed: 0, nod: 0 } };
  /** Books rest on either cover; `home` is the half turn they are heading for. */
  const flip = { side: 0, home: 0 };
  const flipCovers = (s: Turn) => {
    if (!coverHold) return;
    const showing = () => Math.abs(Math.round(flip.home / Math.PI)) % 2;
    if ((grip.el === coverHold && grip.moved) || Math.abs(s.speed) >= 0.6) { flip.home = Math.round(s.spin / Math.PI) * Math.PI; return; }
    const side = Number(coverHold.dataset.side ?? 0);
    if (side !== flip.side) {
      flip.side = side;
      if (showing() !== side) flip.home += Math.PI;
    } else if (showing() !== side) coverHold.dispatchEvent(new CustomEvent("dive:side", { detail: showing() }));
  };
  /** Coast, then come to rest: a phone on its screen, the books on the nearest cover. */
  const settle = (dt: number) => {
    for (const [kind, s] of Object.entries(turned)) {
      if (kind === "covers") flipCovers(s);
      if (grip.el?.dataset.hold === kind) { s.speed *= Math.exp(-3.2 * dt); continue; }
      s.spin += s.speed * dt;
      s.speed *= Math.exp(-3.2 * dt);
      const home = kind === "covers" ? flip.home : Math.round(s.spin / (Math.PI * 2)) * Math.PI * 2;
      if (Math.abs(s.speed) < 0.6) s.spin += (home - s.spin) * near(kind === "covers" ? 4 : 2.4, dt);
      s.nod *= Math.exp(-2 * dt);
    }
  };
  // Every hand on the page moves the water under it, a scrolling thumb included.
  const hand = { x: 0, y: 0, fromX: 0, fromY: 0, at: -1e4, fresh: false };
  const stroke = (x: number, y: number) => {
    const at = performance.now(), u = x / width, v = 1 - y / height;
    // A cursor that left and came back starts a new stroke instead of slashing across.
    if (at - hand.at > 250) { hand.fromX = u; hand.fromY = v; }
    hand.x = u; hand.y = v; hand.at = at; hand.fresh = true;
  };
  const onTouch = (e: TouchEvent) => { const t = e.touches[0]; if (t) stroke(t.clientX, t.clientY); };
  const wake = new THREE.Vector3(), wakeWas = new THREE.Vector2(9, 9);
  const stirWater = (dt: number) => {
    if (water.uTap.value.z > 0) water.uTap.value.z = water.uTap.value.z > 3 ? 0 : water.uTap.value.z + dt;
    if (!flow) return;
    const aspect = width / height;
    const push = (x0: number, y0: number, x1: number, y1: number, gain: number, cap: number, size: number) => {
      let vx = ((x1 - x0) * aspect * gain) / dt, vy = ((y1 - y0) * gain) / dt;
      const speed = Math.hypot(vx, vy);
      if (speed < 0.02) return;
      if (speed > cap) { vx *= cap / speed; vy *= cap / speed; }
      flow!.push(x0, y0, x1, y1, vx, vy, size);
    };
    if (hand.fresh) {
      push(hand.fromX, hand.fromY, hand.x, hand.y, 0.75, 2.0, narrow ? 0.07 : 0.1);
      hand.fromX = hand.x; hand.fromY = hand.y; hand.fresh = false;
    }
    // The koi leaves a wake of its own.
    wake.copy(swim.position).project(camera);
    const x = wake.x * 0.5 + 0.5, y = wake.y * 0.5 + 0.5;
    if (wakeWas.x < 5 && Math.abs(wake.x) < 1.2 && Math.abs(wake.y) < 1.2) push(wakeWas.x, wakeWas.y, x, y, 0.8, 0.5, 0.05 + now.size * 0.05);
    wakeWas.set(x, y);
    flow.step(dt);
    water.uFlow.value = flow.texture;
  };
  const ray = new THREE.Raycaster(), spot = new THREE.Vector2();
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "touch") {
      stroke(e.clientX, e.clientY);
      pointer.x = (e.clientX / width) * 2 - 1;
      pointer.y = 1 - (e.clientY / height) * 2;
    }
    if (!grip.el || e.pointerId !== grip.id) return;
    const step = e.clientX - grip.x;
    grip.x = e.clientX;
    grip.dx += step;
    if (Math.abs(grip.dx) > 7) {
      grip.moved = true;
      grip.el.setPointerCapture?.(e.pointerId);
    }
    const s = turned[grip.el.dataset.hold ?? ""];
    if (s) {
      s.spin += step * 0.011;
      s.speed = clamp(step * 0.011 * 60, -14, 14);
      s.nod = clamp(s.nod + (e.clientY - grip.y) * 0.004, -0.5, 0.5);
    }
    grip.y = e.clientY;
  };
  const onDown = (e: PointerEvent) => {
    if (e.button === 0) water.uTap.value.set(e.clientX / width, 1 - e.clientY / height, 0.002);
    const el = (e.target as Element).closest?.<HTMLElement>("[data-hold]");
    if (!el || e.button !== 0) return;
    Object.assign(grip, { el, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, moved: false });
    const s = turned[el.dataset.hold ?? ""];
    if (s) s.speed = 0;
  };
  const onUp = (e: PointerEvent) => {
    if (!grip.el || e.pointerId !== grip.id) return;
    // Pulling a page to the left turns to the next one.
    const real = e.type === "pointerup";
    if (real && grip.el.dataset.hold === "book" && Math.abs(grip.dx) > 36) {
      grip.el.dispatchEvent(new CustomEvent("dive:turn", { detail: grip.dx < 0 ? 1 : -1 }));
    }
    if (real && !grip.moved && grip.el.dataset.hold === "phone") {
      spot.set((e.clientX / width) * 2 - 1, 1 - (e.clientY / height) * 2);
      ray.setFromCamera(spot, camera);
      for (const s of seats) {
        const hit = s?.phone.group.visible && ray.intersectObject(s.phone.screen, false)[0];
        if (hit && hit.uv) s.phone.touch(hit.uv);
      }
    }
    grip.el = null;
    grip.dx = 0;
  };
  const onClick = (e: MouseEvent) => {
    // Keyboard presses arrive as clicks with no count and are never the end of a drag.
    if (!grip.moved || e.detail === 0) return;
    grip.moved = false;
    if ((e.target as Element).closest?.("[data-hold]")) { e.preventDefault(); e.stopPropagation(); }
  };

  // ---- Objects -----------------------------------------------------------
  const show = (s: Seat, app: number) => {
    const src = shots[app][Number(phoneHolds[app].dataset.shot ?? 0)] ?? shots[app][0];
    if (s.app === app && s.src === src) return;
    const texture = loaded.get(src);
    if (!texture) { void picture(src); return; }
    s.phone.show(texture, s.app !== app);
    s.app = app;
    s.src = src;
  };
  // A flat phone hides only while a 3D one is there to replace it.
  const stand = (i: number, drawn: boolean) => {
    const el = phoneHolds[i];
    if ((el.dataset.ready === "true") === drawn) return;
    if (drawn) el.dataset.ready = "true"; else delete el.dataset.ready;
  };

  const glow = new THREE.Color(), glowWant = new THREE.Color();
  const phoneAt = new THREE.Vector3();

  const placePhones = (dt: number, time: number) => {
    if (!phoneHolds.length) return null;
    const rects = phoneHolds.map(box);
    const first = rects[0], last = rects[rects.length - 1];
    if (first.top > height * 1.6 || last.bottom < -height * 0.6) {
      for (const s of seats) if (s) s.phone.group.visible = false;
      return null;
    }
    if (narrow) {
      // Phones scroll with their own app, so words never cross them.
      let best = 0, bestGap = Infinity;
      rects.forEach((r, i) => { const gap = Math.abs(r.y - height / 2); if (gap < bestGap) { bestGap = gap; best = i; } });
      for (const s of seats) if (s) s.phone.group.visible = false;
      phoneHolds.forEach((_, i) => stand(i, loaded.has(shots[i][0])));
      for (const i of [best, best + (rects[best].y > height / 2 ? -1 : 1)]) {
        if (i < 0 || i >= rects.length) continue;
        const texture = loaded.get(shots[i][0]);
        void picture(shots[i][0]);
        if (!texture) continue;
        const r = rects[i], s = seat(i % 2, texture);
        show(s, i);
        if (s.app !== i || r.bottom < -80 || r.top > height + 80) continue;
        const through = (r.y - height / 2) / height;
        const g = s.phone.group;
        g.visible = true;
        g.scale.setScalar(((r.h * 0.92) / height) * tall / 3);
        g.position.set(worldX(r.x), worldY(r.y) + Math.sin(time * 0.8 + i) * 0.03, 0);
        g.rotation.set(0.05 + through * 0.25 + (i === best ? turned.phone.nod : 0), -0.32 + through * 1.5 + Math.sin(time * 0.5 + i) * 0.07 + (i === best ? turned.phone.spin : 0), 0.03);
        s.phone.tick(dt);
        if (i === best) phoneAt.copy(g.position);
      }
      if (bestGap < height * 0.35) for (const i of [best + 1, best + 2]) if (shots[i]) void picture(shots[i][0]);
      for (const src of shots[best]) if (bestGap < height * 0.4) void picture(src);
      return { app: best, on: ease(1.6 - bestGap / (height * 0.5)) };
    }

    // Wide screens: one phone keeps its place and turns its back to change app.
    const mid = height * 0.52;
    const run = clamp((mid - first.y) / Math.max(1, last.y - first.y)) * (rects.length - 1);
    const i = Math.min(rects.length - 1, Math.floor(run)), turn = ease((run - i - 0.3) / 0.4);
    const app = Math.min(rects.length - 1, turn > 0.5 ? i + 1 : i);
    for (const k of [app, i, i + 1, i + 2]) if (shots[k]) for (const src of shots[k]) void picture(src);
    const texture = loaded.get(shots[app][0]);
    if (!texture && !seats[0]) return null;
    const s = seat(0, texture ?? loaded.values().next().value!);
    if (seats[1]) seats[1].phone.group.visible = false;
    show(s, app);
    const y = first.y > mid ? first.y : last.y < mid ? last.y : mid;
    const g = s.phone.group;
    // One 3D phone stands in for every flat one, except where its picture has not come yet.
    phoneHolds.forEach((_, k) => stand(k, loaded.has(shots[k][0])));
    g.visible = s.app === app;
    g.scale.setScalar(tall * 0.7 / 3);
    g.position.set(worldX(first.x), worldY(y) + Math.sin(time * 0.8) * 0.04, 0);
    const enter = clamp((first.y - mid) / height, 0, 1) + clamp((last.y - mid) / height, -1, 0);
    g.rotation.set(
      0.06 - pointer.sy * 0.1 + turned.phone.nod + enter * 0.3,
      -0.34 + pointer.sx * 0.16 + Math.sin(time * 0.45) * 0.06 - (i + turn) * Math.PI * 2 + turned.phone.spin + enter * 1.6,
      0.035,
    );
    s.phone.tick(dt);
    phoneAt.copy(g.position);
    return { app, on: 1 - Math.abs(enter) };
  };

  const placeBook = (dt: number, time: number) => {
    if (!bookHold) return 0;
    const r = box(bookHold);
    if (r.top > height * 2 || r.bottom < -height * 0.4) { if (book) book.group.visible = false; return 0; }
    if (!bookWait) {
      bookWait = true;
      void Promise.all([bookHold.dataset.cover!, bookHold.dataset.back!, bookHold.dataset.spine!].map(picture)).then(([front, back, spine]) => {
        if (stopped) return;
        book = createBook({ front: front.clone(), back: back.clone(), spine: spine.clone(), edgeColor: 0xe9dfcf, endpaper: 0x3f0d13, pages: pageList.length, anisotropy: 8 });
        scene.add(book.group);
        bookHold.dataset.ready = "true";
      }, () => {});
    }
    if (!book) return 0;
    const leaves = Math.floor(pageList.length / 2);
    const want = clamp(Number(bookHold.dataset.leaf ?? 0), 0, leaves);
    for (let i = 0; i < Math.min(pageList.length, want * 2 + 4); i++) {
      if (book.hasPage(i)) continue;
      const texture = loaded.get(pageList[i]);
      if (texture) book.setPage(i, texture.clone());
      else void picture(pageList[i]);
    }
    const over = bookHold.dataset.side === "1";
    const drag = grip.el === bookHold && !over ? clamp((-grip.dx / Math.max(200, r.w)) * 0.9, -0.45, 0.45) : 0;
    const goal = clamp(want + drag, 0, leaves);
    // One leaf takes the same time however many are waiting to turn.
    leafShown.value += clamp(goal - leafShown.value, -dt * 1.9, dt * 1.9) * (Math.abs(goal - leafShown.value) < 0.12 ? near(9, dt) * 4 : 1);
    if (Math.abs(goal - leafShown.value) < 0.002) leafShown.value = goal;
    const arrive = ease((height * 0.98 - r.y) / (height * 0.42));
    leafShown.open += (arrive - leafShown.open) * near(7, dt);
    leafShown.over += ((over ? 1 : 0) - leafShown.over) * near(4.5, dt);
    const o = leafShown.open;
    book.pose(o, leafShown.value);
    const g = book.group;
    g.visible = r.top < height * 1.3;
    const fit = Math.min((r.w / 2.08 / height) * tall, ((r.h * 0.92) / 1.5 / height) * tall);
    g.scale.setScalar(fit * (0.86 + 0.14 * o));
    g.position.set(worldX(r.x) - fit * 0.5 * (1 - o), worldY(r.y) + Math.sin(time * 0.7) * 0.03, 0);
    // Pages lie back like a book on a table; the cover stands up, out of the glare.
    g.rotation.set((-0.26 + leafShown.over * 0.34) * o + 0.05 * (1 - o) - pointer.sy * 0.05, 0.6 * (1 - o) + pointer.sx * 0.08 + leafShown.over * Math.PI, -0.05 * (1 - o));
    return ease(1.5 - Math.abs(r.y - height / 2) / (height * 0.5));
  };

  const placeCovers = (dt: number, time: number) => {
    if (!coverHold) return;
    const r = box(coverHold);
    const seen = r.top < height * 1.15 && r.bottom > -height * 0.15;
    for (const c of covers) c.book.group.visible = seen;
    if (r.top > height * 2 || r.bottom < -height) return;
    if (!coverWait) {
      coverWait = true;
      const list = (coverHold.dataset.covers ?? "").split("|").map((c) => c.split(","));
      void Promise.all(list.map((faces) => Promise.all(faces.map(picture)))).then((books) => {
        if (stopped) return;
        for (const [front, back, spine] of books) {
          const b = createBook({ front: front.clone(), back: back.clone(), spine: spine.clone(), edgeColor: 0xe9e4da, pages: 0, thickness: 0.13, anisotropy: 8 });
          b.pose(0, 0);
          scene.add(b.group);
          covers.push({ book: b, yaw: 0 });
        }
        coverHold.dataset.ready = "true";
      }, () => {});
    }
    const span = Math.min(r.w, r.h * 1.25);
    covers.forEach((c, i) => {
      const side = covers.length > 1 ? i * 2 - 1 : 0, g = c.book.group;
      const fit = (((span * 0.46) / height) * tall);
      const come = ease((height * 1.1 - r.y) / (height * 0.6));
      const yaw = -side * 0.32 + (1 - come) * side * 1.8 + Math.sin(time * 0.5 + i * 2) * 0.1 + pointer.sx * 0.14 + turned.covers.spin;
      g.scale.setScalar(fit);
      // The book is bound on x = 0; turn it about the middle of its cover.
      g.rotation.set(-0.04 - pointer.sy * 0.06, yaw, -side * 0.03);
      g.position.set(
        worldX(r.x) + side * fit * 0.57 - Math.cos(yaw) * fit * 0.5,
        worldY(r.y) + Math.sin(time * 0.7 + i * 1.7) * 0.05 - i * 0.08 * fit,
        Math.sin(yaw) * fit * 0.5 - i * 0.2,
      );
    });
  };

  // ---- Where the koi wants to be -----------------------------------------
  const wide = () => (width / height) * tall;
  const station = (id: string): Station => {
    const w = wide(), small = narrow ? 0.62 : 1;
    switch (id) {
      case "surface":
        // Swim behind the picture, clear of the words.
        if (paired && !narrow) return { x: -w * 0.3, y: -tall * 0.06, z: -4.2, rx: w * 0.13, rz: 1, lift: 1.6, pace: 0.36, size: 0.72, glow: 1.9 };
        return narrow
          ? { x: 0.2, y: tall * 0.26, z: -0.5, rx: 0.7, rz: 2, lift: 0.4, pace: 0.4, size: 0.52, glow: 1.7 }
          : { x: w * 0.205, y: -0.1, z: 0.4, rx: 1.3, rz: 2.4, lift: 0.7, pace: 0.36, size: 1.02, glow: 1.75 };
      case "shipped":
        return { x: phoneAt.x, y: phoneAt.y, z: 0, rx: narrow ? 1.25 : 2.1, rz: narrow ? 1.7 : 2.3, lift: narrow ? 0.7 : 1.05, pace: 0.62, size: narrow ? 0.24 : 0.37, glow: 1.9 };
      case "manga":
        return { x: narrow ? 0 : -w * 0.1, y: tall * 0.1, z: -4.4, rx: w * 0.5, rz: 1.1, lift: 0.8, pace: 0.36, size: 0.6 * small, glow: 1.9 };
      case "lab":
        return { x: w * 0.22, y: 0.4, z: -3.2, rx: w * 0.28, rz: 2, lift: 0.9, pace: 0.36, size: 0.85 * small, glow: 1.8 };
      case "blake":
        return { x: -w * 0.05, y: tall * 0.24, z: -4, rx: w * 0.5, rz: 1.6, lift: 0.5, pace: 0.34, size: 0.75 * small, glow: 1.8 };
      case "work":
        return { x: w * 0.12, y: 0.2, z: -4.2, rx: w * 0.46, rz: 1.8, lift: 1, pace: 0.34, size: 0.8 * small, glow: 1.6 };
      default: {
        const b = button ? box(button) : null;
        return { x: b ? worldX(b.x) : 0, y: b ? clamp(worldY(b.y), -tall * 0.4, tall * 0.4) : 0, z: -0.6, rx: narrow ? 1.2 : 3.3, rz: 2.6, lift: 0.7, pace: 0.5, size: 0.74 * small, glow: 1.9 };
      }
    }
  };

  Object.assign(now, (measure(), station("surface")));
  if (paired && !narrow) swim.position.set(now.x, now.y, now.z);
  const target = new THREE.Vector3(), pull = new THREE.Vector3(), way = new THREE.Vector3();
  const moveKoi = (dt: number, time: number, id: string) => {
    const want = station(id), k = near(1.7, dt);
    for (const name of Object.keys(now) as (keyof Station)[]) now[name] += (want[name] - now[name]) * k;
    // Around the phone the path must stay locked to it, not trail behind.
    if (id === "shipped") { now.x += (want.x - now.x) * near(4, dt); now.y += (want.y - now.y) * near(6, dt); }
    swim.phase += dt * now.pace;
    const a = swim.phase;
    target.set(
      now.x + Math.cos(a) * now.rx + (id === "surface" ? pointer.sx * 0.35 : 0),
      now.y + Math.sin(a * 0.73 + 0.6) * now.lift * 0.5 - Math.sin(a) * now.lift * 0.5 + (id === "surface" ? pointer.sy * 0.25 : 0),
      now.z + Math.sin(a) * now.rz,
    );
    pull.copy(target).sub(swim.position);
    if (pull.length() > 5) pull.setLength(5);
    swim.velocity.addScaledVector(pull, 5 * dt).multiplyScalar(Math.exp(-4.4 * dt));
    swim.position.addScaledVector(swim.velocity, dt);
    // Coming from the phone, slip behind the books instead of through their pages.
    if (id === "manga" && swim.position.z > -2.2) {
      swim.position.z = Math.max(-2.2, swim.position.z - 9 * dt);
      swim.velocity.z = Math.min(swim.velocity.z, 0);
    }
    const speed = swim.velocity.length();
    if (speed > 0.05) {
      way.copy(swim.velocity).divideScalar(speed);
      way.y = clamp(way.y, -0.72, 0.72);
      swim.heading.lerp(way, near(2.6, dt)).normalize();
    }
    const yaw = Math.atan2(-swim.heading.z, swim.heading.x);
    let delta = yaw - swim.yaw;
    delta -= Math.round(delta / (Math.PI * 2)) * Math.PI * 2;
    swim.yaw += delta;
    swim.turn += (delta / Math.max(dt, 0.004) - swim.turn) * near(4, dt);
    swim.effort += (clamp(0.12 + (speed - 0.8) * 0.16) - swim.effort) * near(3, dt);
    const pitch = Math.asin(clamp(swim.heading.y, -1, 1));
    koi.group.position.copy(swim.position);
    koi.group.scale.setScalar(now.size);
    koi.group.rotation.set(clamp(-swim.turn * 0.2, -0.45, 0.45), swim.yaw, pitch);
    koi.move({
      time, effort: swim.effort,
      bend: clamp((swim.turn / Math.max(speed, 0.5)) * 4 * now.size * 0.9, -1.25, 1.25),
      arch: clamp(-pitch * 0.35, -0.3, 0.3),
    });
    // Swim darker behind words, so they always read first.
    let clear = 1;
    if (id !== "shipped" && swim.position.z < 1.5) {
      way.copy(swim.position).project(camera);
      const x = (way.x * 0.5 + 0.5) * width, y = (0.5 - way.y * 0.5) * height;
      const reach = ((1.1 * now.size) / tall) * height * (CAMERA_Z / (CAMERA_Z - swim.position.z));
      for (const el of words.get(id) ?? []) {
        const r = box(el);
        const gap = Math.max(Math.abs(x - r.x) - r.w / 2 - reach, Math.abs(y - r.y) - r.h / 2 - reach * 0.5);
        clear = Math.min(clear, clamp(gap / (reach * 0.5)));
      }
    }
    swim.hush += (clear - swim.hush) * near(3.5, dt);
    // The opening is a face coming out of the dark: carry more light while it is far off.
    const far = id === "surface" ? 1 + 0.9 * clamp((0.6 - swim.position.z) / 3.4) : 1;
    koi.uniforms.uGlow.value = far * now.glow * (0.3 + 0.7 * swim.hush);
  };

  // ---- Frame -------------------------------------------------------------
  let frame = 0, last = performance.now(), time = 0, slow = 0, frames = 0;
  let awake = 0, crawl = 0, before = 0, settled = false, light = false, sharpened = false;
  const dropFlow = () => { flow?.dispose(); flow = null; water.uFlow.value = calm; };
  const violet = new THREE.Color(0.34, 0.28, 0.62), tint = koi.uniforms.uTint.value as THREE.Color;
  const draw = (stamp: number) => {
    frame = requestAnimationFrame(draw);
    if (document.hidden) { slow = frames = 0; last = stamp; return; }
    const gap = (stamp - last) / 1000;
    last = stamp;
    const dt = clamp(gap, 0.001, 0.05);
    time += dt;
    // Drop resolution, not motion, on a device that cannot keep up.
    awake += gap;
    // The first seconds are busy with loading, so they are not judged.
    if (awake > 4) {
      slow += Math.min(gap, 0.5);
      if (++frames === 45 || slow > 3) {
        const each = slow / frames;
        slow = frames = 0;
        // Still nearly frozen, for about twelve seconds, with everything already light: the still page is better.
        crawl = light && each > 0.25 ? crawl + 1 : 0;
        if (crawl > 3) { onLost(); return; }
        if (each > 0.11 && !light) {
          // Very slow: go light all at once and keep the world, instead of giving it up.
          light = settled = true;
          quality = 0.55;
          dropFlow();
          measure();
        } else if (light && !sharpened && each < 0.02) {
          // It was only a busy moment.
          sharpened = true;
          quality = 0.82;
          measure();
        } else if (each > 0.026 && !settled) {
          before ||= each;
          if (quality > 0.6) quality *= 0.82;
          else if (flow) {
            // Still behind: give up the current before giving up the world.
            dropFlow();
          } else {
            settled = true;
            // Capped by the device (a phone saving power), not by pixels: take the sharpness back.
            if (each > before * 0.85) quality = 1;
          }
          measure();
        }
      }
    }
    pointer.sx += (pointer.x - pointer.sx) * near(3.5, dt);
    pointer.sy += (pointer.y - pointer.sy) * near(3.5, dt);

    let id = stops[0]?.dataset.stop ?? "surface";
    for (const el of stops) if (el.getBoundingClientRect().top < height * 0.62) id = el.dataset.stop!;
    const length = Math.max(1, document.documentElement.scrollHeight - height);
    const depth = clamp(window.scrollY / length), drift = (window.scrollY / height) * tall;

    settle(dt);
    const phone = placePhones(dt, time);
    const reading = placeBook(dt, time);
    placeCovers(dt, time);
    moveKoi(dt, time, id);

    const lit = phone ? phone.on : 0;
    if (phone) glowWant.copy(accents[phone.app]).multiplyScalar(lit);
    else glowWant.setRGB(0.5, 0.62, 0.72).multiplyScalar(reading * 0.35);
    glow.lerp(glowWant, near(4, dt));
    water.uGlow.value.copy(glow);
    if (phone) water.uGlowAt.value.set(phoneAt.x / wide() + 0.5, phoneAt.y / tall + 0.5);
    else if (reading && bookHold) { const r = box(bookHold); water.uGlowAt.value.set(r.x / width, 1 - r.y / height); }
    rim.color.copy(glow);
    rim.intensity = 60 * lit;
    rim.position.set(phoneAt.x + 1.9, phoneAt.y + 1.1, -1.7);
    tint.copy(violet).lerp(glow, 0.55 * lit);

    water.uTime.value = time;
    water.uDepth.value += (depth - water.uDepth.value) * near(5, dt);
    water.uDrift.value = drift;
    silt.uDrift.value = drift * 0.55;
    camera.position.set(pointer.sx * 0.22, pointer.sy * 0.14, CAMERA_Z);
    camera.lookAt(0, 0, 0);
    stirWater(dt);
    renderer.clear();
    renderer.render(scene, camera);
  };

  const lost = (e: Event) => { e.preventDefault(); onLost(); };
  measure();
  window.addEventListener("resize", measure);
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("touchmove", onTouch, { passive: true });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  root.addEventListener("pointerdown", onDown);
  root.addEventListener("click", onClick, true);
  canvas.addEventListener("webglcontextlost", lost);
  await renderer.compileAsync(scene, camera);
  last = performance.now();
  frame = requestAnimationFrame(draw);

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      root.removeEventListener("pointerdown", onDown);
      root.removeEventListener("click", onClick, true);
      canvas.removeEventListener("webglcontextlost", lost);
      for (const el of [...phoneHolds, bookHold, coverHold]) if (el) delete el.dataset.ready;
      for (const s of seats) s?.phone.dispose();
      for (const c of covers) c.book.dispose();
      book?.dispose();
      flow?.dispose();
      koi.dispose();
      for (const t of loaded.values()) t.dispose();
      for (const x of bin) x.dispose();
      renderer.dispose();
      // Browsers keep few 3D contexts: hand this one back once the page has really gone.
      setTimeout(() => { if (!canvas.isConnected) renderer.forceContextLoss(); });
    },
  };
}
