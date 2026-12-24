import * as THREE from "three";

/**
 * Water that can be pushed. A small grid holds, for every patch of the screen,
 * how fast the water moves (xy) and how far it has been carried from rest (zw).
 * Each frame the grid drifts along itself and is made to swirl instead of
 * squash. The scene reads it to drag light and silt along with a hand.
 *
 * Speeds and distances are in screen heights.
 */

const vertex = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const head = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uState, uPress;
  uniform vec2 uCell, uFrom, uTo, uPush;
  uniform float uAspect, uDt, uSize;
`;
const fragments = {
  // Move everything along the current, then let it calm down.
  drift: /* glsl */ `
    void main() {
      vec2 v = texture2D(uState, vUv).xy;
      vec4 s = texture2D(uState, vUv - v * uDt / vec2(uAspect, 1.0));
      s.zw += s.xy * uDt;
      s.xy *= exp(-1.1 * uDt);
      s.zw *= exp(-0.75 * uDt);
      gl_FragColor = clamp(s, -4.0, 4.0);
    }`,
  // A stroke from one point to another.
  push: /* glsl */ `
    void main() {
      vec2 k = vec2(uAspect, 1.0), p = (vUv - uFrom) * k, d = (uTo - uFrom) * k;
      p -= d * clamp(dot(p, d) / max(dot(d, d), 1e-8), 0.0, 1.0);
      vec4 s = texture2D(uState, vUv);
      s.xy = mix(s.xy, uPush, exp(-dot(p, p) / (uSize * uSize)) * min(1.0, length(uPush) * 4.0));
      gl_FragColor = s;
    }`,
  spread: /* glsl */ `
    void main() {
      float r = texture2D(uState, vUv + vec2(uCell.x, 0.0)).x, l = texture2D(uState, vUv - vec2(uCell.x, 0.0)).x;
      float t = texture2D(uState, vUv + vec2(0.0, uCell.y)).y, b = texture2D(uState, vUv - vec2(0.0, uCell.y)).y;
      gl_FragColor = vec4(texture2D(uPress, vUv).x * 0.8, 0.5 * (r - l + t - b), 0.0, 1.0);
    }`,
  press: /* glsl */ `
    void main() {
      vec2 c = texture2D(uPress, vUv).xy;
      float n = texture2D(uPress, vUv + vec2(uCell.x, 0.0)).x + texture2D(uPress, vUv - vec2(uCell.x, 0.0)).x
        + texture2D(uPress, vUv + vec2(0.0, uCell.y)).x + texture2D(uPress, vUv - vec2(0.0, uCell.y)).x;
      gl_FragColor = vec4((n - c.y) * 0.25, c.y, 0.0, 1.0);
    }`,
  settle: /* glsl */ `
    void main() {
      vec4 s = texture2D(uState, vUv);
      s.x -= 0.5 * (texture2D(uPress, vUv + vec2(uCell.x, 0.0)).x - texture2D(uPress, vUv - vec2(uCell.x, 0.0)).x);
      s.y -= 0.5 * (texture2D(uPress, vUv + vec2(0.0, uCell.y)).x - texture2D(uPress, vUv - vec2(0.0, uCell.y)).x);
      gl_FragColor = s;
    }`,
};

export type Flow = {
  readonly texture: THREE.Texture;
  size: (aspect: number) => void;
  /** Points run 0 to 1 from the bottom left; `vx, vy` in screen heights a second. */
  push: (x0: number, y0: number, x1: number, y1: number, vx: number, vy: number, size: number) => void;
  step: (dt: number) => void;
  dispose: () => void;
};

/** Null where the device cannot draw into the kind of picture this needs. */
export function createFlow(renderer: THREE.WebGLRenderer, rows: number, rounds: number): Flow | null {
  if (!renderer.extensions.has("EXT_color_buffer_float") && !renderer.extensions.has("EXT_color_buffer_half_float")) return null;
  const sheet = () => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
  let state = [sheet(), sheet()], pressure = [sheet(), sheet()];
  const uniforms = {
    uState: { value: null as THREE.Texture | null }, uPress: { value: null as THREE.Texture | null },
    uCell: { value: new THREE.Vector2() }, uFrom: { value: new THREE.Vector2() }, uTo: { value: new THREE.Vector2() }, uPush: { value: new THREE.Vector2() },
    uAspect: { value: 1 }, uDt: { value: 0 }, uSize: { value: 0.1 },
  };
  type Pass = keyof typeof fragments;
  const make = (name: Pass) => new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: head + fragments[name], depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const pass: Record<Pass, THREE.ShaderMaterial> = { drift: make("drift"), push: make("push"), spread: make("spread"), press: make("press"), settle: make("settle") };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pass.drift);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad), camera = new THREE.Camera();
  const run = (name: Pass, pair: THREE.WebGLRenderTarget[]) => {
    uniforms.uState.value = state[0].texture;
    uniforms.uPress.value = pressure[0].texture;
    quad.material = pass[name];
    renderer.setRenderTarget(pair[1]);
    renderer.render(scene, camera);
    pair.reverse();
  };
  return {
    get texture() { return state[0].texture; },
    size(aspect) {
      const wide = Math.max(8, Math.round(rows * aspect));
      uniforms.uAspect.value = aspect;
      if (state[0].width === wide) return;
      uniforms.uCell.value.set(1 / wide, 1 / rows);
      for (const t of [...state, ...pressure]) {
        t.setSize(wide, rows);
        renderer.setRenderTarget(t);
        renderer.clear();
      }
      renderer.setRenderTarget(null);
    },
    push(x0, y0, x1, y1, vx, vy, size) {
      uniforms.uFrom.value.set(x0, y0);
      uniforms.uTo.value.set(x1, y1);
      uniforms.uPush.value.set(vx, vy);
      uniforms.uSize.value = size;
      run("push", state);
    },
    step(dt) {
      uniforms.uDt.value = dt;
      run("drift", state);
      run("spread", pressure);
      for (let i = 0; i < rounds; i++) run("press", pressure);
      run("settle", state);
      renderer.setRenderTarget(null);
    },
    dispose() {
      for (const t of [...state, ...pressure]) t.dispose();
      for (const m of Object.values(pass)) m.dispose();
      quad.geometry.dispose();
      state = []; pressure = [];
    },
  };
}
