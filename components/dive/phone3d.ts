import * as THREE from "three";

/** A modern phone, built from code. The screen is always a real screenshot. */

const HEIGHT = 3;
const WIDTH = 1.436;
const DEPTH = 0.158;
const CORNER = 0.262;
const BEZEL = 0.047;

function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  // Slightly squarer than a circle, the way phone corners really are.
  const k = r * 0.38;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.bezierCurveTo(x - k, -y, x, -y + k, x, -y + r);
  s.lineTo(x, y - r);
  s.bezierCurveTo(x, y - k, x - k, y, x - r, y);
  s.lineTo(-x + r, y);
  s.bezierCurveTo(-x + k, y, -x, y - k, -x, y - r);
  s.lineTo(-x, -y + r);
  s.bezierCurveTo(-x, -y + k, -x + k, -y, -x + r, -y);
  return s;
}

function plate(w: number, h: number, r: number) {
  const g = new THREE.ShapeGeometry(roundedRect(w, h, r), 20);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
}

function slab(w: number, h: number, r: number, depth: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - bevel * 2, h - bevel * 2, r - bevel), {
    depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 20,
  });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  return g;
}

const screenVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vUv = uv;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vN = normalMatrix * normal; vV = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;
const screenFragment = /* glsl */ `
  uniform sampler2D uFrom;
  uniform sampler2D uTo;
  uniform float uSlide;   // 0 shows uFrom, 1 shows uTo
  uniform float uPower;
  uniform vec2 uTouch;
  uniform float uTouched;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float e = uSlide * uSlide * (3.0 - 2.0 * uSlide);
    // The old screen eases back while the new one slides over it, like the real thing.
    vec2 a = vec2(vUv.x + e * 0.3, vUv.y), b = vec2(vUv.x + e - 1.0, vUv.y);
    vec3 from = texture2D(uFrom, a).rgb * (1.0 - 0.45 * e);
    vec3 to = texture2D(uTo, b).rgb;
    float edge = step(1.0 - e, vUv.x) * step(0.0001, e);
    vec3 c = mix(from * (1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.12, 1.0 - e - vUv.x)) * step(0.0001, e)), to, edge);
    vec2 d = (vUv - uTouch) * vec2(0.46, 1.0);
    float ring = length(d);
    c += 0.22 * uTouched * (1.0 - smoothstep(0.02, 0.045, ring));
    float island = length(max(abs((vUv - vec2(0.5, 0.9685)) * vec2(1.336, 2.906)) - vec2(0.155, 0.0), 0.0));
    c = mix(vec3(0.0), c, smoothstep(0.043, 0.047, island));
    float facing = max(dot(normalize(vN), normalize(vV)), 0.0);
    c *= uPower * mix(0.72, 1.0, smoothstep(0.0, 0.55, facing));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

export type Phone = {
  group: THREE.Group;
  /** The part a tap should hit. */
  screen: THREE.Mesh;
  /** Slide to a new screenshot. Returns at once; call tick every frame. */
  show: (texture: THREE.Texture, instantly?: boolean) => void;
  touch: (uv: THREE.Vector2) => void;
  tick: (dt: number) => void;
  dispose: () => void;
};

export function createPhone(first: THREE.Texture): Phone {
  const group = new THREE.Group();
  const made: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => { made.push(x); return x; };

  const metal = keep(new THREE.MeshPhysicalMaterial({ color: 0x3a3d44, metalness: 1, roughness: 0.27, clearcoat: 0.25, clearcoatRoughness: 0.4 }));
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x030304, metalness: 0.2, roughness: 0.35 }));
  const back = keep(new THREE.MeshPhysicalMaterial({ color: 0x11141b, metalness: 0.35, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.32 }));
  const lens = keep(new THREE.MeshPhysicalMaterial({ color: 0x020205, metalness: 0.1, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 }));
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(keep(g), m);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  add(slab(WIDTH, HEIGHT, CORNER, DEPTH, 0.03), metal);
  const front = DEPTH / 2;
  add(plate(WIDTH - 0.03, HEIGHT - 0.03, CORNER - 0.015), dark, 0, 0, front + 0.0012);
  add(plate(WIDTH - 0.05, HEIGHT - 0.05, CORNER - 0.025), back, 0, 0, -front - 0.0012).rotation.y = Math.PI;

  const uniforms = {
    uFrom: { value: first }, uTo: { value: first }, uSlide: { value: 0 }, uPower: { value: 1 },
    uTouch: { value: new THREE.Vector2(0.5, 0.5) }, uTouched: { value: 0 },
  };
  const screen = add(
    plate(WIDTH - BEZEL * 2, HEIGHT - BEZEL * 2, CORNER - BEZEL),
    keep(new THREE.ShaderMaterial({ uniforms, vertexShader: screenVertex, fragmentShader: screenFragment })),
    0, 0, front + 0.0026,
  );
  // Cover glass: invisible except for the room it reflects.
  const glass = add(
    plate(WIDTH - 0.03, HEIGHT - 0.03, CORNER - 0.015),
    keep(new THREE.MeshPhysicalMaterial({ color: 0x000000, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 1.1 })),
    0, 0, front + 0.0046,
  );
  glass.renderOrder = 2;

  // Buttons and antenna lines.
  const button = (x: number, y: number, h: number) => add(slab(0.022, h, 0.011, 0.05, 0.005), metal, x, y, 0);
  button(WIDTH / 2 + 0.003, 0.42, 0.36);
  button(-WIDTH / 2 - 0.003, 0.86, 0.12);
  button(-WIDTH / 2 - 0.003, 0.58, 0.23);
  button(-WIDTH / 2 - 0.003, 0.29, 0.23);
  for (const y of [HEIGHT / 2 - 0.34, -HEIGHT / 2 + 0.34]) {
    add(new THREE.BoxGeometry(WIDTH + 0.0012, 0.017, DEPTH * 0.86), dark, 0, y, 0);
  }

  // Port and speaker holes.
  const port = add(slab(0.155, 0.045, 0.022, 0.012, 0.002), dark, 0, -HEIGHT / 2 - 0.0002, 0);
  port.rotation.x = Math.PI / 2;
  const hole = keep(new THREE.CylinderGeometry(0.0135, 0.0135, 0.006, 14));
  for (const side of [-1, 1]) for (let i = 0; i < 5; i++) add(hole, dark, side * (0.2 + i * 0.052), -HEIGHT / 2, 0);

  // Camera plateau.
  const plateau = new THREE.Group();
  plateau.position.set(0.36, 1.13, -front);
  plateau.rotation.y = Math.PI;
  group.add(plateau);
  const on = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(keep(g), m);
    mesh.position.set(x, y, z);
    plateau.add(mesh);
    return mesh;
  };
  on(slab(0.62, 0.62, 0.17, 0.05, 0.014), back, 0, 0, 0.012);
  const ringG = new THREE.CylinderGeometry(0.128, 0.134, 0.045, 48), glassG = new THREE.CylinderGeometry(0.108, 0.108, 0.048, 48), eyeG = new THREE.CylinderGeometry(0.046, 0.046, 0.05, 32);
  const iris = keep(new THREE.MeshPhysicalMaterial({ color: 0x0c1a3a, metalness: 0.8, roughness: 0.12, clearcoat: 1 }));
  for (const [x, y] of [[-0.145, 0.145], [-0.145, -0.145], [0.145, 0]]) {
    for (const [g, m] of [[ringG, metal], [glassG, lens], [eyeG, iris]] as const) on(g, m, x, y, 0.05).rotation.x = Math.PI / 2;
  }
  const flash = keep(new THREE.MeshStandardMaterial({ color: 0xfff4dc, emissive: 0x3a3428, roughness: 0.5 }));
  on(new THREE.CylinderGeometry(0.036, 0.036, 0.012, 24), flash, 0.145, 0.205, 0.036).rotation.x = Math.PI / 2;

  let sliding = false;
  return {
    group, screen,
    show(texture, instantly) {
      if (instantly) {
        uniforms.uFrom.value = uniforms.uTo.value = texture;
        uniforms.uSlide.value = 0;
        sliding = false;
        return;
      }
      if (sliding) uniforms.uFrom.value = uniforms.uTo.value;
      uniforms.uTo.value = texture;
      uniforms.uSlide.value = 0;
      sliding = true;
    },
    touch(uv) {
      uniforms.uTouch.value.copy(uv);
      uniforms.uTouched.value = 1;
    },
    tick(dt) {
      uniforms.uTouched.value = Math.max(0, uniforms.uTouched.value - dt * 3.2);
      if (!sliding) return;
      uniforms.uSlide.value = Math.min(1, uniforms.uSlide.value + dt * 2.3);
      if (uniforms.uSlide.value >= 1) {
        uniforms.uFrom.value = uniforms.uTo.value;
        uniforms.uSlide.value = 0;
        sliding = false;
      }
    },
    dispose: () => made.forEach((x) => x.dispose()),
  };
}
