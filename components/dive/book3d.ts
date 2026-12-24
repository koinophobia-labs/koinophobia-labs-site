import * as THREE from "three";

/**
 * A paperback that opens and turns. Lies in the xy plane facing +z, bound on x = 0.
 *
 *   open  0 closed, front cover up .. 1 lying open
 *   leaf  how many leaves have been turned; 2.4 means the third is mid-air
 *
 * Leaf n carries pages 2n (its front, seen on the right) and 2n + 1 (its back,
 * seen on the left once turned).
 *
 * `rtl` binds it on the right like printed manga: the whole book is mirrored and
 * every printed face is mirrored back, so the art still reads the right way round.
 */

const W = 1;
const H = 1.5;
const SEG = 28;
const PAPER = 0xf3efe6;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (v: number) => { const b = clamp(v); return b * b * (3 - 2 * b); };

export type BookOptions = {
  front: THREE.Texture;
  back?: THREE.Texture | null;
  spineColor: number;
  /** Colour inside the covers. */
  endpaper?: number;
  /** How many pages can be read here. */
  pages: number;
  thickness?: number;
  anisotropy?: number;
  /** Manga: opens from the other side. */
  rtl?: boolean;
};

export type Book = {
  group: THREE.Group;
  /** Meshes a pointer should hit. */
  targets: THREE.Object3D[];
  leaves: number;
  setPage: (index: number, texture: THREE.Texture) => void;
  hasPage: (index: number) => boolean;
  pose: (open: number, leaf: number) => void;
  dispose: () => void;
};

/** A sheet of SEG strips whose cross-section is rewritten every frame. */
function sheet(flip: boolean) {
  const g = new THREE.BufferGeometry();
  const p = new Float32Array((SEG + 1) * 2 * 3), uv = new Float32Array((SEG + 1) * 2 * 2), index: number[] = [];
  for (let i = 0; i <= SEG; i++) for (let j = 0; j < 2; j++) {
    const k = i * 2 + j;
    p[k * 3 + 1] = (j - 0.5) * H;
    uv[k * 2] = flip ? 1 - i / SEG : i / SEG;
    uv[k * 2 + 1] = j;
  }
  for (let i = 0; i < SEG; i++) {
    const a = i * 2;
    if (flip) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(p.length), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

function writeSheet(g: THREE.BufferGeometry, xs: Float32Array, zs: Float32Array, lift: number, sign: number) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i <= SEG; i++) {
    const a = Math.max(0, i - 1), b = Math.min(SEG, i + 1);
    const dx = xs[b] - xs[a], dz = zs[b] - zs[a], l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * sign, nz = (dx / l) * sign;
    for (let j = 0; j < 2; j++) {
      const k = i * 2 + j;
      p.setX(k, xs[i] + nx * lift);
      p.setZ(k, zs[i] + nz * lift);
      n.setXYZ(k, nx, 0, nz);
    }
  }
  p.needsUpdate = n.needsUpdate = true;
}

/** The paper block under a page: a solid whose top follows the page. */
function block() {
  const g = new THREE.BufferGeometry();
  const count = (SEG + 1) * 4 + 4;
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("aLayer", new THREE.BufferAttribute(new Float32Array(count), 1));
  const layer = g.attributes.aLayer, index: number[] = [];
  for (let i = 0; i <= SEG; i++) for (let j = 0; j < 4; j++) layer.setX(i * 4 + j, j % 2);
  for (let i = 0; i < SEG; i++) {
    const a = i * 4, b = a + 4;
    index.push(a, b, a + 1, a + 1, b, b + 1, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
  }
  const e = (SEG + 1) * 4;
  layer.setX(e, 0); layer.setX(e + 1, 1); layer.setX(e + 2, 0); layer.setX(e + 3, 1);
  index.push(e, e + 1, e + 2, e + 1, e + 3, e + 2);
  g.setIndex(index);
  return g;
}

function writeBlock(g: THREE.BufferGeometry, xs: Float32Array, zs: Float32Array, floor: number) {
  const p = g.attributes.position, y = H / 2 - 0.002;
  for (let i = 0; i <= SEG; i++) for (let j = 0; j < 4; j++) {
    p.setXYZ(i * 4 + j, xs[i], j < 2 ? y : -y, j % 2 ? zs[i] : Math.min(floor, zs[i]));
  }
  const e = (SEG + 1) * 4, x = xs[SEG], z = zs[SEG];
  p.setXYZ(e, x, y, floor); p.setXYZ(e + 1, x, y, z); p.setXYZ(e + 2, x, -y, floor); p.setXYZ(e + 3, x, -y, z);
  p.needsUpdate = true;
}

export function createBook(options: BookOptions): Book {
  const T = options.thickness ?? 0.13;
  const leaves = Math.ceil(options.pages / 2);
  const group = new THREE.Group();
  const made: { dispose: () => void }[] = [];
  const keep = <X extends { dispose: () => void }>(x: X) => { made.push(x); return x; };
  const pages: (THREE.Texture | undefined)[] = [];
  const print = (texture: THREE.Texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = options.anisotropy ?? 4;
    if (options.rtl) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.repeat.x = -1;
      texture.offset.x = 1;
    }
    return texture;
  };
  const body = new THREE.Group();
  if (options.rtl) body.scale.x = -1;
  group.add(body);

  const coverMaterial = (map: THREE.Texture | null, color = 0xffffff) =>
    keep(new THREE.MeshPhysicalMaterial({ map, color, roughness: 0.46, clearcoat: 0.55, clearcoatRoughness: 0.28 }));
  const inside = keep(new THREE.MeshStandardMaterial({ color: options.endpaper ?? 0x050608, roughness: 0.95, envMapIntensity: 0.25 }));
  const wrap = coverMaterial(null, options.spineColor);
  const board = keep(new THREE.BoxGeometry(W + 0.018, H + 0.022, 0.012));
  // Box faces: +x -x +y -y +z -z
  const frontCover = new THREE.Mesh(board, [wrap, wrap, wrap, wrap, coverMaterial(print(options.front)), inside]);
  const backCover = new THREE.Mesh(board, [wrap, wrap, wrap, wrap, inside, options.back ? coverMaterial(print(options.back)) : wrap]);
  const spine = new THREE.Mesh(keep(new THREE.BoxGeometry(T, H + 0.022, 0.012)), wrap);
  const frontHinge = new THREE.Group(), backHinge = new THREE.Group(), spineHinge = new THREE.Group();
  frontCover.position.x = backCover.position.x = (W + 0.018) / 2;
  spine.position.x = -T / 2;
  frontHinge.add(frontCover); backHinge.add(backCover); spineHinge.add(spine);
  body.add(frontHinge, backHinge, spineHinge);

  const page = (side: THREE.Side = THREE.FrontSide) =>
    keep(new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.78, side }));
  const rightPage = new THREE.Mesh(keep(sheet(false)), page());
  const leftPage = new THREE.Mesh(keep(sheet(true)), page());
  const leafFront = new THREE.Mesh(keep(sheet(false)), page());
  const leafBack = new THREE.Mesh(keep(sheet(true)), page());

  const edge = keep(new THREE.MeshStandardMaterial({ color: 0xe6e0d3, roughness: 0.95, side: THREE.DoubleSide, flatShading: true }));
  edge.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float aLayer;\nvarying float vLayer;\nvarying vec2 vRun;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLayer = aLayer; vRun = position.xy;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLayer;\nvarying vec2 vRun;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float lines = vLayer * 46.0;
        float fine = 0.5 + 0.5 * sin(lines * 6.2831 + sin(vRun.x * 9.0 + vRun.y * 5.0) * 0.7);
        diffuseColor.rgb *= mix(0.66 + 0.34 * fine, 0.83, smoothstep(0.25, 0.7, fwidth(lines)));`);
  };
  const rightBlock = new THREE.Mesh(keep(block()), edge), leftBlock = new THREE.Mesh(keep(block()), edge);
  for (const m of [rightPage, leftPage, leafFront, leafBack, rightBlock, leftBlock]) { m.frustumCulled = false; body.add(m); }

  const rx = new Float32Array(SEG + 1), rz = new Float32Array(SEG + 1), lx = new Float32Array(SEG + 1), lz = new Float32Array(SEG + 1);
  const fx = new Float32Array(SEG + 1), fz = new Float32Array(SEG + 1), ra = new Float32Array(SEG), la = new Float32Array(SEG);

  /** Walk one page width from the gutter, climbing to `top` and resting there. */
  const profile = (xs: Float32Array, zs: Float32Array, angles: Float32Array, sign: number, x0: number, gutter: number, top: number) => {
    const ds = W / SEG, reach = 0.05 + Math.abs(top - gutter) * 0.9;
    xs[0] = x0; zs[0] = gutter;
    let x = 0;
    for (let i = 1; i <= SEG; i++) {
      const slope = ((top - gutter) / reach) * Math.exp(-x / reach), c = 1 / Math.hypot(1, slope);
      const a = Math.atan(slope);
      angles[i - 1] = sign > 0 ? a : Math.PI - a;
      x += ds * c;
      xs[i] = x0 + sign * x;
      zs[i] = zs[i - 1] + ds * c * slope;
    }
  };

  const paint = (mesh: THREE.Mesh, index: number) => {
    const material = mesh.material as THREE.MeshStandardMaterial, map = pages[index] ?? null;
    if (material.map === map) return;
    if (!material.map !== !map) material.needsUpdate = true;
    material.map = map;
    material.color.set(map ? 0xffffff : PAPER);
  };

  const pose = (openIn: number, leafIn: number) => {
    const open = smooth(openIn), leaf = clamp(leafIn, 0, leaves);
    const q = open * Math.PI / 2;
    // The book rests on its back cover; opening swings the front one over the spine.
    backHinge.position.set(T / 2 * open, 0, 0);
    const bx = T / 2 * open;
    spineHinge.position.set(bx, 0, 0);
    spineHinge.rotation.y = Math.PI / 2 - q;
    frontHinge.position.set(bx - T * Math.sin(q), 0, T * Math.cos(q));
    frontHinge.rotation.y = -open * Math.PI;

    const current = Math.min(leaves, Math.floor(leaf)), t = leaf - current;
    const turned = leaf / Math.max(1, leaves);
    // Only part of the volume is readable here, so the unread side always stays thicker.
    const left = (0.012 + (T - 0.03) * 0.34 * turned) * open, right = T - 0.012 - left * 0.9;
    const gutter = THREE.MathUtils.lerp(right, 0.034, open * open);
    profile(rx, rz, ra, 1, 0, gutter, right);
    profile(lx, lz, la, -1, 0, THREE.MathUtils.lerp(gutter, 0.034, open), Math.max(left, 0.012));
    writeSheet(rightPage.geometry, rx, rz, 0.001, 1);
    writeBlock(rightBlock.geometry, rx, rz, 0.006);
    const seen = open > 0.985 && leaf > 0.001;
    leftBlock.visible = seen && current > 0;
    leftPage.visible = seen && current > 0;
    if (seen) {
      writeSheet(leftPage.geometry, lx, lz, 0.001, -1);
      writeBlock(leftBlock.geometry, lx, lz, 0.006);
    }

    const moving = t > 0.0005 && current < leaves;
    leafFront.visible = leafBack.visible = moving;
    if (moving) {
      const ds = W / SEG;
      fx[0] = 0; fz[0] = gutter;
      for (let i = 0; i < SEG; i++) {
        const s = (i + 0.5) / SEG;
        // The held outer edge leads, the middle of the sheet follows and bellies out.
        const lag = 0.3 * Math.sin(Math.PI * t) * (0.55 - s);
        const local = smooth(clamp(t - lag * 0.55));
        const a = THREE.MathUtils.lerp(ra[i], la[i], local) + Math.sin(Math.PI * t) * 0.42 * Math.sin(Math.PI * s * 0.9) * (0.5 - t);
        fx[i + 1] = fx[i] + Math.cos(a) * ds;
        fz[i + 1] = fz[i] + Math.sin(a) * ds;
      }
      // Never let the sheet pass through the paper under it.
      for (let i = 1; i <= SEG; i++) fz[i] = Math.max(fz[i], (fx[i] > 0 ? right : left) * (1 - Math.exp(-Math.abs(fx[i]) / 0.06)) + 0.004);
      writeSheet(leafFront.geometry, fx, fz, 0.0008, 1);
      writeSheet(leafBack.geometry, fx, fz, -0.0008, 1);
      // The back faces the other way.
      const n = leafBack.geometry.attributes.normal;
      for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), 0, -n.getZ(i));
    }
    const top = moving ? current + 1 : current;
    paint(rightPage, top * 2);
    paint(leafFront, current * 2);
    paint(leafBack, current * 2 + 1);
    paint(leftPage, current * 2 - 1);
  };
  pose(0, 0);

  return {
    group, leaves, pose,
    targets: [frontCover, backCover, rightPage, leftPage, leafFront, leafBack],
    hasPage: (index) => !!pages[index],
    setPage(index, texture) {
      pages[index] = print(texture);
    },
    dispose: () => { made.forEach((x) => x.dispose()); options.front.dispose(); options.back?.dispose(); pages.forEach((x) => x?.dispose()); },
  };
}
