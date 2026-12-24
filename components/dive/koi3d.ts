import * as THREE from "three";

/**
 * The studio's koi. The body is a sculpt (public/dive/koi.bin, built from the
 * studio's own koi footage); everything that moves or shines is done here.
 *
 * Vertices are stored in fish space: x runs from the nose (0) to the tail tip,
 * y is to the side, z is up. Each frame a short spine is bent on the CPU and
 * the vertex shader hangs the fish on it, so any pose costs the same.
 */

const LENGTH = 4;
const SPINE = 32;
const SPINE_MAX = 1.5;
const PIVOT = 0.36;

const spineGLSL = /* glsl */ `
  #define SPINE ${SPINE}
  uniform vec4 uSpine[SPINE]; // xyz, yaw
  uniform float uPitch[SPINE];
  void frame(float s, out vec3 at, out vec3 back, out vec3 side, out vec3 up) {
    float f = clamp(s / ${SPINE_MAX.toFixed(2)}, 0.0, 0.9999) * float(SPINE - 1);
    int i = int(f); float t = fract(f);
    vec4 a = uSpine[i], b = uSpine[i + 1];
    at = mix(a.xyz, b.xyz, t);
    float yaw = mix(a.w, b.w, t), pitch = mix(uPitch[i], uPitch[i + 1], t);
    back = vec3(-cos(yaw) * cos(pitch), -sin(pitch), -sin(yaw) * cos(pitch));
    side = vec3(-sin(yaw), 0.0, cos(yaw));
    up = normalize(cross(side, -back));
  }
`;

const vertex = /* glsl */ `
  attribute vec2 aFin; // how fin-like, how far out from the trunk
  uniform float uTime;
  uniform float uEffort;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec3 vBackW;
  varying vec3 vRest;
  varying vec2 vFin;
  varying vec2 vUv2;
  ${spineGLSL}
  void main() {
    vec3 at, back, side, up;
    vec3 p = position;
    float out1 = aFin.y, hand = sign(p.y);
    float front = 1.0 - smoothstep(0.42, 0.56, p.x);
    // Paired fins scull: a slow stroke, with the edge trailing behind the root.
    float stroke = sin(uTime * (1.35 + front * 0.2) - out1 * 2.6 + hand * 0.5 + front * 1.4);
    p.y += hand * out1 * (0.34 - 0.3 * uEffort);
    p.z += out1 * (stroke * 0.42 - 0.12) + out1 * out1 * 0.3;
    p.x += out1 * (0.05 + 0.12 * uEffort + 0.03 * stroke);
    // The tail is longer and softer than the sculpt's.
    float tail = max(0.0, p.x - 1.04);
    p.x += tail * 0.45;
    p.y += tail * tail * 1.6 * sin(uTime * 2.3 - p.z * 2.4 - tail * 7.0) * (0.6 + uEffort);
    p.z *= 1.0 + tail * 0.55;
    // The back fin ripples from front to rear.
    p.y += aFin.x * max(0.0, p.z - 0.5) * 0.16 * sin(uTime * 2.1 - p.x * 9.0);
    frame(p.x, at, back, side, up);
    vec4 world = modelMatrix * vec4(at + side * p.y + up * p.z, 1.0);
    vWorld = world.xyz;
    mat3 turn = mat3(modelMatrix);
    vNormalW = normalize(turn * (back * normal.x + side * normal.y + up * normal.z));
    vBackW = normalize(turn * back);
    vRest = position; vFin = aFin; vUv2 = uv;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uDetail; // raised lines, bump x, bump y
  uniform float uTime;
  uniform vec3 uLight;
  uniform vec3 uSilver;
  uniform vec3 uTint;
  uniform float uGlow;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec3 vBackW;
  varying vec3 vRest;
  varying vec2 vFin;
  varying vec2 vUv2;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float lobe(float x, float sharpness) { return exp2(-sharpness * x * x); }
  // Two staggered rows of overlapping plates: distance to the free edge, place across it, seed.
  vec3 scales(vec2 p) {
    vec2 y = fract(p.y + vec2(0.5, 0.0)) - 0.5;
    vec2 tips = p.x - vec2(0.0, 0.5) + y * y * (1.65 + 1.4 * y * y);
    vec2 d = fract(-tips);
    int k = d.x < d.y ? 0 : 1;
    return vec3(d[k], y[k], hash(vec2(ceil(tips[k]), floor(2.0 * (p.y - y[k]) + 0.5))));
  }
  void main() {
    vec3 V = normalize(cameraPosition - vWorld), L = normalize(uLight), smoothN = normalize(vNormalW);
    vec3 detail = texture2D(uDetail, vUv2).rgb;
    // Turn the painted bumps into world space from how the surface sits on screen.
    vec3 q0 = dFdx(vWorld), q1 = dFdy(vWorld);
    vec2 st0 = dFdx(vUv2), st1 = dFdy(vUv2);
    vec3 a0 = cross(q1, smoothN), a1 = cross(smoothN, q0);
    vec3 T = a0 * st0.x + a1 * st1.x, B = a0 * st0.y + a1 * st1.y;
    float size = max(dot(T, T), dot(B, B)), scale = size > 0.0 ? inversesqrt(size) : 0.0;
    vec2 bump = (detail.yz * 2.0 - 1.0) * 1.5;
    vec3 N = normalize(smoothN + (T * bump.x - B * bump.y) * scale);

    float s = vRest.x, fin = smoothstep(0.35, 0.75, vFin.x);
    float raised = min(1.4, max(0.0, detail.r - 0.45) * 5.0);
    vec3 axis = normalize(vBackW);
    float around = atan(vRest.y * 1.25, vRest.z);
    vec2 plate = vec2(s * 27.0 - 0.7 * cos(around * 1.6), around * 3.7);
    vec2 foot = vec2(length(vec2(dFdx(plate.x), dFdy(plate.x))), length(vec2(dFdx(around), dFdy(around))) * 3.7);
    vec3 cell = scales(plate);
    float aa = clamp(foot.x * 0.6 + abs(cell.y) * foot.y * 1.7, 0.012, 0.32);
    float plated = (1.0 - fin) * smoothstep(0.3, 0.36, s + 0.03 * cos(around)) * (1.0 - smoothstep(0.98, 1.05, s))
                 * (1.0 - smoothstep(0.25, 0.6, max(foot.x, foot.y))) * (1.0 - smoothstep(2.3, 2.7, abs(around)));
    float hem = (1.0 - smoothstep(0.012, 0.07 + aa, cell.x)) * (0.09 / (0.08 + aa)) * plated * (0.35 + 0.65 * lobe(cell.y, 9.0));
    vec3 sideways = cross(smoothN, axis);
    N = normalize(N + plated * (axis * (0.03 + (cell.z - 0.5) * 0.12 + 0.12 * lobe(cell.x, 30.0)) + sideways * (cell.y * 0.34 + (cell.z - 0.5) * 0.1)));
    raised = mix(raised, raised * 0.45, plated) + hem * (0.35 + 0.9 * cell.z);
    vec3 H = normalize(L + V);
    // The light is a long strip lying on the water, so it runs down the back.
    vec3 strip = normalize(H - axis * dot(H, axis));
    vec3 across = normalize(N - axis * dot(axis, N) * 0.75);
    float facing = max(0.0, dot(strip, across));
    float nl = dot(N, L), nv = clamp(dot(N, V), 0.0, 1.0), graze = 1.0 - nv;
    float lit = smoothstep(-0.25, 0.8, dot(smoothN, L));
    float damp = noise(vec2(s * 34.0, vRest.y * 9.0 + vRest.z * 7.0));
    float fleck = noise(vec2(s * 150.0, vRest.y * 40.0 + vRest.z * 34.0));
    float wet = 0.5 + 0.6 * damp + 0.3 * fleck;
    wet *= 0.95 + 0.17 * sin(11.0 * s + 1.6 * damp - uTime * 0.82);

    // A second, much weaker window from above the viewer keeps the near side readable.
    vec3 F = normalize(V + vec3(0.0, 0.9, 0.0) - L * 0.25);
    float fill = pow(max(0.0, dot(N, F)), 3.0), soft = pow(max(0.0, dot(smoothN, F)), 1.5);
    float skin = pow(facing, 10.0) * 0.12 + pow(facing, 34.0) * 0.3 + pow(facing, 170.0) * 0.8;
    skin += fill * (0.035 + 0.05 * (1.0 - smoothstep(0.1, 0.34, s)));
    skin += 0.03 * lit * lit + 0.6 * pow(max(0.0, dot(N, H)), 170.0);
    skin *= wet;
    skin += pow(graze, 3.0) * lit * (0.6 + 0.9 * damp);
    skin += pow(graze, 5.0) * (0.05 + 0.14 * damp);
    // Scale rims hold the light on the bright side and vanish on the dark one.
    float rims = raised * (0.11 * soft + smoothstep(-0.45, 0.75, nl) * (0.05 + 0.5 * lit * lit + 0.5 * pow(facing, 6.0))) * (0.55 + 0.8 * fleck);
    skin += rims * 0.62;

    // Eye: black and wet, a thin ring of iris, the window reflected high in it.
    vec2 look = vec2((0.117 - s) * 4.0, vRest.z - 0.082) / 0.078;
    float r = length(look), eye = 1.0 - smoothstep(0.86, 1.0, r);
    float ring = smoothstep(0.5, 0.56, r) * (1.0 - smoothstep(0.66, 0.8, r));
    skin = mix(skin, 0.004 + ring * (0.05 + 0.12 * lit) + 0.75 * lobe(length(look - vec2(0.12, 0.34)), 60.0) + 0.1 * lobe(length(look + vec2(0.2, 0.4)), 14.0), eye);
    float through = 0.35 + 0.65 * abs(dot(smoothN, L));
    float edge = smoothstep(0.02, 0.5, vFin.y) + smoothstep(1.08, 1.28, s) + 0.5 * smoothstep(0.55, 0.95, vRest.z);
    float rays = raised * 1.3 + 0.35 * pow(max(0.0, dot(N, H)), 14.0);
    float web = through * (0.015 + 0.1 * min(1.0, edge)) * (0.6 + 0.8 * damp) + rays * (0.12 + 0.34 * edge) * through;
    web += pow(graze, 3.0) * (0.12 + 0.35 * lit);

    float light = mix(skin, web, fin);
    float blue = mix(rims * 0.45 + 0.012 * lit, 0.03 + 0.12 * web, fin);
    vec3 c = max(vec3(0.0), (uSilver * light + uTint * blue) * uGlow);
    gl_FragColor = vec4(c / (1.0 + c * 0.48), 1.0);
  }
`;

export type KoiMotion = {
  /** Seconds. */
  time: number;
  /** 0 gliding .. 1 bolting. */
  effort: number;
  /** Body curve in radians from nose to tail base; positive curls the tail to its own left. */
  bend: number;
  /** Same, up and down. */
  arch: number;
};

export type Koi = {
  group: THREE.Group;
  uniforms: Record<string, THREE.IUniform>;
  move: (motion: KoiMotion) => void;
  dispose: () => void;
};

/** Unpacks koi.bin: two counts, then the vertex attributes and the index, in the order read here. */
export function readKoi(data: ArrayBuffer) {
  const [verts, count] = new Uint32Array(data, 0, 2);
  const g = new THREE.BufferGeometry();
  const packed = new Int16Array(data, 8, verts * 4), bytes = new Uint8Array(data, 8, verts * 8);
  const position = new Float32Array(verts * 3), fin = new Uint8Array(verts * 2);
  for (let i = 0; i < verts; i++) {
    for (let k = 0; k < 3; k++) position[i * 3 + k] = (packed[i * 4 + k] / 32767) * 2;
    fin[i * 2] = bytes[i * 8 + 6];
    fin[i * 2 + 1] = bytes[i * 8 + 7];
  }
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("aFin", new THREE.BufferAttribute(fin, 2, true));
  g.setAttribute("normal", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(data, 8 + verts * 8, verts * 4), 4), 3, 0, true));
  g.setAttribute("uv", new THREE.BufferAttribute(new Uint16Array(data, 8 + verts * 12, verts * 2), 2, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, 8 + verts * 16, count), 1));
  return g;
}

export function createKoi(geometry: THREE.BufferGeometry, detail: THREE.Texture): Koi {
  detail.flipY = false;
  detail.colorSpace = THREE.NoColorSpace;
  detail.anisotropy = 8;
  const spine = Array.from({ length: SPINE }, () => new THREE.Vector4());
  const pitch = new Array<number>(SPINE).fill(0);
  const uniforms: Record<string, THREE.IUniform> = {
    uSpine: { value: spine },
    uPitch: { value: pitch },
    uDetail: { value: detail },
    uTime: { value: 0 },
    uEffort: { value: 0 },
    uGlow: { value: 1.35 },
    uLight: { value: new THREE.Vector3(-0.55, 0.62, -0.55) },
    uSilver: { value: new THREE.Color(0.74, 0.86, 1) },
    uTint: { value: new THREE.Color(0.34, 0.28, 0.62) },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment });
  const body = new THREE.Mesh(geometry, material);
  body.frustumCulled = false;
  const group = new THREE.Group();
  group.add(body);

  let phase = 0, last = 0;
  const step = (SPINE_MAX * LENGTH) / (SPINE - 1);
  const pivot = Math.round((PIVOT / SPINE_MAX) * (SPINE - 1));

  /** The nose points along +x with no bend; the group places and aims the fish. */
  const move = ({ time, effort, bend, arch }: KoiMotion) => {
    const dt = Math.min(0.1, Math.max(0, time - last));
    last = time;
    phase += dt * (1.7 + effort * 5.2);
    uniforms.uTime.value = time;
    uniforms.uEffort.value = effort;
    for (let i = 0; i < SPINE; i++) {
      const s = (i / (SPINE - 1)) * SPINE_MAX;
      const swing = (0.045 + 0.4 * Math.pow(Math.min(s, 1.3), 1.9)) * (0.55 + effort * 0.6);
      spine[i].w = Math.sin(phase - s * 4.6) * swing + bend * (s - PIVOT);
      pitch[i] = arch * (s - PIVOT);
    }
    const place = (i: number, from: number, sign: number) => {
      const yaw = (spine[i].w + spine[from].w) / 2, tilt = (pitch[i] + pitch[from]) / 2;
      spine[i].x = spine[from].x - Math.cos(yaw) * Math.cos(tilt) * step * sign;
      spine[i].y = spine[from].y - Math.sin(tilt) * step * sign;
      spine[i].z = spine[from].z - Math.sin(yaw) * Math.cos(tilt) * step * sign;
    };
    spine[pivot].x = spine[pivot].y = spine[pivot].z = 0;
    for (let i = pivot + 1; i < SPINE; i++) place(i, i - 1, 1);
    for (let i = pivot - 1; i >= 0; i--) place(i, i + 1, -1);
  };
  move({ time: 0, effort: 0.2, bend: 0, arch: 0 });

  return {
    group,
    uniforms,
    move,
    dispose: () => {
      geometry.dispose();
      material.dispose();
      detail.dispose();
    },
  };
}
