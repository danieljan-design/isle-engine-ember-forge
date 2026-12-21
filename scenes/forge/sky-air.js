import * as THREE from 'three';
import { rampLinear } from '../../engine/palette.js';
import { Rng, clamp } from '../../engine/noise.js';
import { SKY_GLSL, shared } from '../homestead/sky-glsl.js';
import { mountainSquall, mountainFrontAir } from '../../engine/shaders.js';
import './sky-ramps.js';

// Everything that flies in the forge's air, in one pool and one draw call (after the Monastery's sky-snow.js):
//   - Ash fall (env 'snow'): soft grey ash flakes drifting down like snow, resting a moment where they land;
//   - Ember rain (env 'rain'): slow glowing embers drifting down and swaying, cooling from yellow to dark red;
//   - the Fire blizzard (env 'storm'): one-pixel streaks of burning ash and embers driven along the wind (soot dark,
//     embers glowing), crowding into the squalls and the gust fronts, fast embers, and sparks blown off the crests
//     and the roofs (spindrift);
//   - Steam (env 'fog'): wisps of vapour rising off the lava;
//   - the eruptions' fountains: sparks, glitter (the finale's fireworks), lava bombs on arcs with spark trails that
//     land, glow and cool over about 20 s (sky-erupt.js emits them; onLand reports each landing).
// Falling things spawn in the slab of air the camera sees (the count on screen stays the same at every zoom) and
// depth-test against the world. Everything moves from the simulation step (seeded), so captures repeat.

const VERT = /* glsl */ `
in float aSize;
in vec3 aColor;
in vec3 aShape; // shape id, alpha (stipple), lit (0 = keeps its colour at night, 1 = takes the light)
in float aGlow;
out vec3 vColor;
out float vGlow;
flat out float vShape;
flat out float vSize;
flat out float vAlpha;
flat out float vLit;
void main() {
  vColor = aColor;
  vGlow = aGlow;
  vShape = aShape.x;
  vAlpha = aShape.y;
  vLit = aShape.z;
  vSize = max(1.0, floor(aSize + 0.5));
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  gl_PointSize = vSize;
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uPass;
uniform vec2 uPixOrigin;
uniform vec2 uDir;
uniform vec3 uTint;
uniform sampler2D uPalette;
uniform float uSeason;
in vec3 vColor;
in float vGlow;
flat in float vShape;
flat in float vSize;
flat in float vAlpha;
flat in float vLit;
${SKY_GLSL}
void main() {
  if (uPass > 0.5) discard;
  float n = vSize;
  vec2 px = floor(gl_PointCoord * n);
  float c = floor(n * 0.5);
  int sh = int(vShape + 0.5);
  vec3 col = vColor;
  if (sh == 1) {
    if (px.x != c) discard; // vertical streak
  } else if (sh == 3) {
    if (px.y != c) discard; // horizontal pair
  } else if (sh == 4) {
    if (px.x != c && px.y != c) discard; // little plus (a glint, glitter)
  } else if (sh == 5) {
    // a one-pixel line through the middle along the wind on screen (the Fire blizzard's streaks, spindrift)
    vec2 d = px - vec2(c);
    if (abs(d.x * uDir.y - d.y * uDir.x) > 0.55) discard;
  } else if (sh == 6) {
    // a round dot
    vec2 d = px + 0.5 - vec2(n * 0.5);
    if (dot(d, d) > n * n * 0.25 + 0.3) discard;
  } else if (sh == 7) {
    // a lava bomb: a round dot with a dark crust round a glowing core (lit from the upper left)
    vec2 d = px + 0.5 - vec2(n * 0.5);
    float r2 = dot(d, d) / (n * n * 0.25);
    if (r2 > 1.0 + 0.3 / (n * n * 0.25)) discard;
    vec2 dl = d + vec2(n * 0.12, -n * 0.12);
    float core = step(dot(dl, dl) / (n * n * 0.25), 0.3);
    col = mix(col * vec3(0.32, 0.22, 0.2), col, core);
  }
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  if (vAlpha < 0.999 && skBayer(pix) >= vAlpha) discard;
  col *= mix(vec3(1.0), uTint, vLit);
  oColor = vec4(col, vGlow);
  oNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
`;

export const K = { ASH: 0, EMBER: 1, STREAK: 2, DRIFT: 3, STEAM: 4, REST: 5, SPARK: 6, BOMB: 7, TRAIL: 8, CRUST: 9, GLITTER: 10, FAST: 11, SHELL: 12, STAR: 13 };
export const SH = { square: 0, vstreak: 1, hpair: 3, plus: 4, dir: 5, dot: 6, bomb: 7 };
// a glow share just over a quarter keeps a flake's brightness through the composite's tone curve (the Monastery's)
const FLAKE_GLOW = 0.22;
const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'size', 'shape', 'alpha', 'lit', 'glow', 'r', 'g', 'b', 'ph', 'kind', 'aux'];

export class ForgeAir {
  constructor({ scene, G, capacity = 14000, seed = 91 }) {
    this.G = G;
    this.rng = new Rng(seed);
    this.cap = capacity;
    this.n = 0;
    const N = capacity;
    const f = () => new Float32Array(N);
    Object.assign(this, { x: f(), y: f(), z: f(), vx: f(), vy: f(), vz: f(), age: f(), life: f(), size: f(), shape: f(), alpha: f(), lit: f(), glow: f(), r: f(), g: f(), b: f(), ph: f(), kind: new Uint8Array(N), aux: f() });
    this.counts = new Int32Array(14);
    this.want = new Int32Array(14);
    this.acc = new Float32Array(14);

    const geo = new THREE.BufferGeometry();
    const dyn = (k) => new THREE.BufferAttribute(new Float32Array(N * k), k).setUsage(THREE.DynamicDrawUsage);
    this.aPos = dyn(3);
    this.aSize = dyn(1);
    this.aColor = dyn(3);
    this.aShape = dyn(3);
    this.aGlow = dyn(1);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aColor', this.aColor);
    geo.setAttribute('aShape', this.aShape);
    geo.setAttribute('aGlow', this.aGlow);
    geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...shared('uPass', 'uPixOrigin', 'uPalette', 'uSeason'), uDir: { value: new THREE.Vector2(1, 0) }, uTint: { value: new THREE.Vector3(1, 1, 1) } },
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.name = 'sky:air';
    scene.add(this.points);

    const lin = (name, n) => Array.from({ length: n }, (_, t) => rampLinear(name, t, 1));
    this.C = { ash: lin('fg.sky.ash', 5), ember: lin('fg.sky.ember', 6), soot: lin('fg.sky.soot', 4), spark: lin('fg.sky.spark', 4), steam: lin('fg.sky.steam', 4), bomb: lin('fg.sky.bomb', 6) };
    this.dir = new THREE.Vector2(1, 0);
    this.speed = 0;
    this._tmp = { x: 0, y: 0, z: 0, gy: 0 };
    this._c = [0, 0, 0];
    /** called when a lava bomb lands: (x, y, z, size, lava) */
    this.onLand = null;
    // where steam rises (lava points, from the plan), set by sky.js
    this.steamSrc = [];
  }

  emit(kind, x, y, z, vx, vy, vz, life, size, shape, c, lit = 1, alpha = 1, glow = 0, aux = 0) {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    this.kind[i] = kind;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life;
    this.size[i] = size; this.shape[i] = shape; this.alpha[i] = alpha; this.lit[i] = lit; this.glow[i] = glow;
    this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2];
    this.ph[i] = this.rng.float(0, 6.28);
    this.aux[i] = aux;
    this.counts[kind]++;
    return i;
  }

  kill(i) {
    this.counts[this.kind[i]]--;
    const j = --this.n;
    if (i === j) return;
    for (const k of FIELDS) this[k][i] = this[k][j];
  }

  clearKind(kind) {
    for (let i = 0; i < this.n; i++) if (this.kind[i] === kind) this.kill(i--);
  }

  /** a colour along a ramp list at u (0..1), linearly mixed (scratch array) */
  ramp(list, u) {
    const f = clamp(u) * (list.length - 1);
    const i = Math.min(list.length - 2, Math.floor(f));
    const t = f - i;
    const a = list[i], b = list[i + 1], c = this._c;
    c[0] = a[0] + (b[0] - a[0]) * t; c[1] = a[1] + (b[1] - a[1]) * t; c[2] = a[2] + (b[2] - a[2]) * t;
    return c;
  }

  /** a random point in the air the camera sees, h metres above the ground (the Monastery's pick) */
  pick(view, h0, h1, out, top = false, onScreen = false) {
    const { T, right, fg, HW, HH, sinE, cosE } = view;
    const r = this.rng;
    const h = top ? h1 : r.float(h0, h1);
    const sx = r.float(-HW - 2, HW + 2);
    const D0 = (-HH - cosE * h) / sinE - 2, D1 = (onScreen ? HH - cosE * h : HH) / sinE + 2;
    let D = r.float(D0, D1);
    let x = T.x + right.x * sx + fg.x * D, z = T.z + right.z * sx + fg.z * D;
    let gy = this.G.surfaceAt(x, z);
    if (gy < -40) gy = T.y;
    const sy = sinE * D + cosE * (gy + h - T.y);
    if (sy > HH + 1 || sy < -HH - cosE * h - 1) {
      D -= (cosE * (gy - T.y)) / sinE;
      x = T.x + right.x * sx + fg.x * D;
      z = T.z + right.z * sx + fg.z * D;
      gy = this.G.surfaceAt(x, z);
      if (gy < -40) gy = T.y;
    }
    out.x = x; out.y = gy + h; out.z = z; out.gy = gy;
    return true;
  }

  /** a point in the air at the screen spot (u, v) in 0..1, h metres over the ground (the Monastery's pickAt) */
  pickAt(view, h0, h1, u, v, out) {
    const { T, right, fg, HW, HH, sinE, cosE } = view;
    const h = this.rng.float(h0, h1);
    const sx = (u * 2 - 1) * (HW + 2);
    const sy = (v * 2 - 1) * (HH + 2);
    let gy = T.y, x = T.x, z = T.z;
    for (let k = 0; k < 2; k++) {
      const D = (sy - cosE * (gy + h - T.y)) / sinE;
      x = T.x + right.x * sx + fg.x * D;
      z = T.z + right.z * sx + fg.z * D;
      gy = this.G.surfaceAt(x, z);
      if (gy < -40) gy = T.y;
    }
    out.x = x; out.y = gy + h; out.z = z; out.gy = gy;
    return true;
  }

  nextR2() {
    const n = (this.r2n = ((this.r2n || 0) + 1) % 1048576);
    const r = this._r2 || (this._r2 = { u: 0, v: 0 });
    r.u = (0.5 + n * 0.7548776662466927) % 1;
    r.v = (0.5 + n * 0.5698402909980532) % 1;
    return r;
  }

  inScreen(view, x, y, z, m) {
    const { T, right, fg, HW, HH, sinE, cosE } = view;
    const dx = x - T.x, dz = z - T.z;
    const sx = dx * right.x + dz * right.z;
    const sy = sinE * (dx * fg.x + dz * fg.z) + cosE * (y - T.y);
    return Math.abs(sx) < HW + m && Math.abs(sy) < HH + m;
  }

  inView(view, x, y, z, m) {
    const { T, right, fg, HW, HH, sinE, cosE } = view;
    const dx = x - T.x, dz = z - T.z;
    const sx = dx * right.x + dz * right.z;
    const sy = sinE * (dx * fg.x + dz * fg.z) + cosE * (y - T.y);
    return Math.abs(sx) < HW + m && sy < HH + m && sy > -HH - m - 40;
  }

  screenV(view, vx, vy, vz, out) {
    out.x = (vx * view.right.x + vz * view.right.z) * view.ppu;
    out.y = (view.sinE * (vx * view.fg.x + vz * view.fg.z) + view.cosE * vy) * view.ppu;
    return out;
  }

  // ---- the eruptions' particles (sky-erupt.js) ----

  /** a spark of an eruption's fountain: fast up, slowing, falling, cooling from white-gold to red */
  spark(x, y, z, vx, vy, vz, life, big = false, glitter = 0) {
    const c = this.C.spark[big ? 3 : this.rng.int(1, 3)];
    return this.emit(K.SPARK, x, y, z, vx, vy, vz, life, big ? 2 : 1, SH.square, c, 0, 1, 1.1, glitter);
  }
  /**
   * (look round 1, S8) a firework shell for the finale: a glowing bomb lobbed from (x, y, z) that comes over and down to
   * (bx, by, bz) in `flight` s on a true arc, trailing sparks, and bursts there into `n` stars (gold to orange to red over about 1.8 s, 2 x 2 art
   * px, short trails), `r` m across its burst; onShell(x, y, z, k) reports each burst (the sky lights the plume)
   */
  shell(x, y, z, bx, by, bz, flight, n, r) {
    const i = this.emit(K.SHELL, x, y, z, (bx - x) / flight, (by - y) / flight + 9.8 * 0.5 * flight, (bz - z) / flight, flight + 0.5, 2, SH.square, this.C.spark[3], 0, 1, 1.4, n);
    if (i >= 0) this.ph[i] = r;
    return i;
  }
  /** a lava bomb: a glowing blob on an arc (size in m), trailing sparks; lands, glows and cools */
  bomb(x, y, z, vx, vy, vz, size) {
    return this.emit(K.BOMB, x, y, z, vx, vy, vz, 30, size, SH.bomb, this.C.bomb[5], 0, 1, 1.2, size);
  }

  /**
   * (look round 1, S1) the far view's gust bands, 0 (a gap) .. 1 (a band's core): three or four bands across the wind
   * over the frame's width, bent along their length, drifting downwind with the fronts (`drift`, m)
   */
  gustBand(x, z, wx, wz, view, drift) {
    const spacing = clamp((2 * view.HW) / 3.6, 26, 70);
    const al = x * wx + z * wz - drift;
    const ac = -x * wz + z * wx;
    const u = (al + 6 * Math.sin(ac * 0.045 + 0.7) + 3 * Math.sin(ac * 0.12 + 2.1)) / spacing;
    const f = u - Math.floor(u);
    // (a sharp head downwind, a tail upwind, a clear gap between)
    const t = f < 0.55 ? 0 : f < 0.9 ? (f - 0.55) / 0.35 : 1 - (f - 0.9) / 0.1;
    return t * t * (3 - 2 * t) * (0.7 + 0.3 * Math.sin(ac * 0.05 + 1.3));
  }

  /**
   * S = { view, wind (sky.wind), time, area, ash, ember, storm, steam, drift, squall, front, frontSpacing, night }
   */
  update(dt, S) {
    const { view, wind } = S;
    const r = this.rng;
    const G = this.G;
    const area = S.area;
    const zoomK = clamp(Math.pow(18 / view.ppu, 0.6), 1, 2.6);
    const wx = wind.dir.x, wz = wind.dir.z;
    const gust = wind.gust;
    const tmp = this._tmp;
    const want = this.want;
    const H = clamp((2.1 * view.HH) / view.cosE, 14, 140);
    const sMid = wind.strength(G.lo + 0.5 * (G.hi - G.lo));
    const storm = S.storm;

    want[K.ASH] = Math.round((S.ash * 3200 + storm * 500) * area);
    // (look round 4, R4-W2: Ember rain was all but invisible by day: 1.7 times as many then, and bigger, below)
    const dayK = 1 - (S.night || 0);
    want[K.EMBER] = Math.round((S.ember * 1500 * (1 + 0.7 * dayK) * (1 - 0.35 * dayK * (1 - clamp((view.ppu - 4) / 4))) + S.emberLite * 60) * area);
    // (fewer at night: dark soot streaks vanish into the night's murk and only rub out what they cross; the glowing
    // ones carry the storm there)
    const night = S.night || 0;
    // (look round 1, S1: far out, ppu 4 to 8, half as many, a fifth glowing instead of a third, gathered into three or
    // four gust bands with clear gaps between them, so the far frame reads as black, ash and ember streaks in gusts)
    const far = 1 - clamp((view.ppu - 4) / 4);
    // (look round 4, R4-W3: from the whole-land view there were no streaks to see: nearly as many far out as near,
    // longer, three in ten burning, and some between the gust bands too)
    want[K.STREAK] = Math.round(storm * 3600 * (1 - 0.4 * night) * (0.6 + 0.4 * clamp((view.ppu - 5) / 4)) * (1 - 0.2 * far) * area);
    want[K.FAST] = Math.round(storm * 420 * (1 - 0.3 * far) * area);
    want[K.STEAM] = Math.round(S.steam * 420 * area);

    const last = this._last || (this._last = { ash: S.ash, ember: S.ember, storm });
    if (last.storm - storm > 0.35) { this.clearKind(K.STREAK); this.clearKind(K.FAST); }
    if (last.ember - S.ember > 0.35) this.clearKind(K.EMBER);
    if (last.ash + last.storm - (S.ash + storm) > 0.35) this.clearKind(K.ASH);
    last.ash = S.ash; last.ember = S.ember; last.storm = storm;

    // ---- the Fire blizzard's streaks: one direction on screen for all of them (the wind's, plus their fall) ----
    const sv = this._sv || (this._sv = { x: 0, y: 0 });
    const bu = (8 + 7 * gust) * (0.7 + 0.5 * sMid) * 1.25;
    const bfall = 1.6 * zoomK;
    this.screenV(view, wx * bu, -bfall, wz * bu, sv);
    const sl = Math.hypot(sv.x, sv.y) || 1;
    this.dir.set(sv.x / sl, -sv.y / sl);
    this.speed = sl;
    const streakLen = clamp(sl * 0.06, 3.5 + 3.5 * far, 11);
    const streakMin = far > 0.5 ? 3 : far > 0.01 ? 2 : 1;
    const spc = S.frontSpacing || 120;
    let need = want[K.STREAK] - this.counts[K.STREAK];
    for (let k = 0, tries = 0; k < need && this.n < this.cap && tries < need * 5; tries++) {
      const q2 = this.nextR2();
      this.pickAt(view, 0.2, H * 0.7, q2.u, q2.v, tmp);
      let sq = mountainSquall(tmp.x, tmp.z, wx, wz, S.squall);
      sq = Math.max(0.5 * sq, mountainFrontAir(tmp.x, tmp.y, tmp.z, view.T.y + 2, view.fg.x * view.cosE, view.fg.z * view.cosE, view.sinE, wx, wz, S.front, spc));
      const band = far > 0.01 ? this.gustBand(tmp.x, tmp.z, wx, wz, view, S.front) : 0;
      if (r.next() > (0.22 + 0.78 * sq) * (1 - far) + (0.3 + 0.7 * band) * far) continue;
      k++;
      const j = r.float(0.8, 1.2) * (0.85 + 0.35 * sq);
      const u = r.next();
      const f = (u < 0.2 ? 0.25 : u < 0.55 ? 0.45 : u < 0.85 ? 0.7 : 1.0) * (0.75 + 0.35 * sq);
      // about two in five burn (glowing orange and red, more of them in a squall), the rest are soot (far out one in
      // five)
      const hot = r.next() < (0.34 + 0.18 * sq + 0.36 * night) * (1 - 0.12 * far);
      const c = hot ? this.C.ember[r.int(2, 4)] : this.C.soot[r.int(1, 3)];
      this.emit(K.STREAK, tmp.x, tmp.y, tmp.z, wx * bu * j, -bfall * j, wz * bu * j, r.float(0.35, 0.85), Math.max(streakMin, Math.round(streakLen * f)), SH.dir, c, hot ? 0 : 0.7, 1, hot ? r.float(0.08, 0.2) * (1 + far) : 0, f);
    }
    // ---- the Fire blizzard's fast embers: brighter 1 to 2 px sparks racing with the wind ----
    need = want[K.FAST] - this.counts[K.FAST];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      const q2 = this.nextR2();
      this.pickAt(view, 0.3, H * 0.6, q2.u, q2.v, tmp);
      const c = this.C.ember[r.int(3, 5)];
      this.emit(K.FAST, tmp.x, tmp.y, tmp.z, wx * bu * r.float(0.9, 1.3), -bfall * r.float(0.3, 0.9), wz * bu * r.float(0.9, 1.3), r.float(0.6, 1.4), r.chance(0.25) ? 2 : 1, SH.square, c, 0, 1, 0.7);
    }

    // ---- ash flakes (Ash fall; a share in the Fire blizzard) ----
    const afall = 1.0 * zoomK;
    need = want[K.ASH] - this.counts[K.ASH];
    for (let k = 0, tries = 0; k < need && this.n < this.cap && tries < need * 3; tries++) {
      this.pick(view, 0, H * 0.8, tmp, false, true);
      k++;
      const near = r.chance(0.42);
      // (half pale, half dark, so the fall reads on dark rock and on pale ash alike)
      const c = this.C.ash[r.chance(0.55) ? r.int(3, 4) : r.int(0, 1)];
      this.emit(K.ASH, tmp.x, tmp.y, tmp.z, 0, -afall * (near ? 1.3 : r.float(0.7, 1.05)), 0, 60, near ? 2 : 1, SH.square, c, 0.85, 1, FLAKE_GLOW * 0.5, near ? 1 : 0);
    }

    // ---- embers (Ember rain; a few on a quiet night near the lava) ----
    need = want[K.EMBER] - this.counts[K.EMBER];
    for (let k = 0; k < need && this.n < this.cap; k++) {
      this.pick(view, 0.5, H * 0.8, tmp, false, true);
      const big = r.chance(0.32);
      // (R4-W2) by day the big ones fall as short bright streaks (1 x 3 art px), the small ones 2 px under ppu 14
      const dayBig = big && dayK > 0.5 && S.ember > 0.3;
      this.emit(K.EMBER, tmp.x, tmp.y, tmp.z, 0, -0.55 * zoomK * r.float(0.7, 1.2) * (dayBig ? 1.6 : 1), 0, r.float(5, 11), dayBig ? 3 : big || (dayK > 0.5 && view.ppu < 14 && S.ember > 0.3) ? 2 : 1, dayBig ? SH.vstreak : SH.square, this.C.ember[4], 0, 1, big ? 1.1 : 0.8, big ? 1 : 0);
    }

    // ---- steam wisps rising off the lava (Steam) ----
    need = want[K.STEAM] - this.counts[K.STEAM];
    const src = this.steamSrc;
    if (src.length) {
      for (let k = 0, tries = 0; k < need && this.n < this.cap && tries < need * 4; tries++) {
        const p = src[r.int(0, src.length - 1)];
        if (!this.inScreen(view, p.x, p.y + 2, p.z, 4)) continue;
        k++;
        const c = this.C.steam[r.int(0, 3)];
        this.emit(K.STEAM, p.x + r.float(-1.2, 1.2), p.y + r.float(0, 0.6), p.z + r.float(-1.2, 1.2), 0, r.float(0.6, 1.3), 0, r.float(3, 6), r.chance(0.4) ? 3 : 2, SH.square, c, 0.9, 1, 0.15);
      }
    }

    // ---- spark spindrift off the crests and roofs (the Fire blizzard) ----
    const crests = S.crests || G.crests;
    if (S.drift > 0.01 && crests.length) {
      this.acc[K.DRIFT] += S.drift * 320 * clamp(area, 0.5, 2) * dt;
      let tries = 0;
      while (this.acc[K.DRIFT] >= 1 && this.n < this.cap && tries++ < 200) {
        const p = crests[r.int(0, crests.length - 1)];
        if (!this.inScreen(view, p.x, p.y, p.z, 2)) continue;
        this.acc[K.DRIFT] -= 1;
        const s = wind.strength(p.y);
        if (r.next() > clamp((s - 0.3) * 1.6)) continue;
        const u = (3 + 8 * s) * r.float(0.5, 1.0);
        const hot = r.chance(0.6);
        const c = hot ? this.C.ember[r.int(3, 5)] : this.C.soot[r.int(2, 3)];
        const streak = view.ppu > 7 && r.chance(0.55);
        // (a small glow share: where they crowd off a crest their summed glow would ring into blotches, as the
        // Monastery's spindrift did)
        this.emit(K.DRIFT, p.x + r.float(-2.5, 2.5), p.y + r.float(0.05, 0.4), p.z + r.float(-2.5, 2.5), wx * u, r.float(0.6, 2.0) * (0.6 + s), wz * u, r.float(0.6, 1.6), streak ? r.int(2, 4) : 1, streak ? SH.dir : SH.square, c, hot ? 0 : 0.7, 1, hot ? 0.3 : 0);
      }
      this.acc[K.DRIFT] = Math.min(this.acc[K.DRIFT], 12);
    }

    // ---- integrate ----
    const time = S.time;
    const gw = 0.75 + 0.25 * Math.sin(time * 0.7) * Math.sin(time * 0.31 + 1.3);
    for (let i = 0; i < this.n; i++) {
      const kd = this.kind[i];
      this.age[i] += dt;
      const a = this.age[i];
      if (a > this.life[i]) {
        this.kill(i--);
        continue;
      }
      if ((kd === K.ASH || kd === K.EMBER || kd === K.STREAK || kd === K.FAST || kd === K.STEAM) && this.counts[kd] > want[kd] + 2 && r.next() < dt * 1.5) {
        this.kill(i--);
        continue;
      }
      let x = this.x[i], y = this.y[i], z = this.z[i];
      if (kd === K.ASH) {
        const ph = this.ph[i];
        const s = wind.strength(y);
        const u = (0.6 + 3.2 * s) * 0.7 * gw * (1 + 2.6 * storm);
        x += (wx * u + Math.sin(a * 1.3 + ph) * 0.45) * dt;
        z += (wz * u + Math.cos(a * 1.1 + ph * 1.7) * 0.45) * dt;
        y += this.vy[i] * dt;
        const gy = G.surfaceAt(x, z);
        if (y <= gy + 0.02) {
          if (gy > -40 && !G.water(x, z) && this.n < this.cap) {
            const cc = this._c;
            cc[0] = this.r[i] * 0.85; cc[1] = this.g[i] * 0.85; cc[2] = this.b[i] * 0.85;
            this.emit(K.REST, x, gy + 0.03, z, 0, 0, 0, r.float(0.8, 1.8), 1, SH.square, cc, this.lit[i]);
          }
          this.kill(i--);
          continue;
        }
        if (!this.inView(view, x, y, z, 8)) { this.kill(i--); continue; }
      } else if (kd === K.EMBER) {
        // drifts down and sways, cooling: yellow, orange, red, then dark (its glow going with it)
        const ph = this.ph[i];
        const s = wind.strength(y);
        const u = (0.3 + 1.4 * s) * 0.6 * gw;
        x += (wx * u + Math.sin(a * 0.9 + ph) * 0.35) * dt;
        z += (wz * u + Math.cos(a * 0.8 + ph * 1.3) * 0.35) * dt;
        y += (this.vy[i] + Math.sin(a * 1.7 + ph) * 0.12) * dt;
        const life = this.life[i];
        const cool = a / life;
        const c = this.ramp(this.C.ember, 1 - cool * 0.85);
        this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2];
        this.glow[i] = (this.aux[i] > 0.5 ? 1.15 : 0.85) * (1 - cool * cool);
        this.alpha[i] = Math.min(1, a / 0.6, (life - a) / 0.8);
        const gy = G.surfaceAt(x, z);
        if (y <= gy + 0.03) {
          if (gy > -40 && !G.water(x, z) && this.n < this.cap) this.emit(K.REST, x, gy + 0.03, z, 0, 0, 0, r.float(0.5, 1.1), 1, SH.square, this.C.ember[2], 0, 1, 0.5);
          this.kill(i--);
          continue;
        }
        if (!this.inView(view, x, y, z, 8)) { this.kill(i--); continue; }
      } else if (kd === K.STREAK) {
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        this.alpha[i] = Math.min(1, a / 0.1, (this.life[i] - a) / 0.14);
        this.size[i] = Math.max(streakMin, Math.round(streakLen * this.aux[i]));
        if (y <= G.surfaceAt(x, z)) { this.kill(i--); continue; }
      } else if (kd === K.FAST) {
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        this.alpha[i] = Math.min(1, a / 0.15, (this.life[i] - a) / 0.25);
        this.glow[i] = 0.6 + 0.2 * Math.sin(a * 23 + this.ph[i]);
        if (y <= G.surfaceAt(x, z)) { this.kill(i--); continue; }
      } else if (kd === K.DRIFT) {
        this.vy[i] -= 2.6 * dt;
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        this.alpha[i] = Math.min(1, (this.life[i] - a) / 0.5);
        if (y < G.surfaceAt(x, z) - 0.15) { this.kill(i--); continue; }
      } else if (kd === K.STEAM) {
        // rises, slows, drifts with the wind and thins out
        const ph = this.ph[i];
        const s = wind.strength(y);
        x += (wx * (0.4 + 1.5 * s) + Math.sin(a * 1.1 + ph) * 0.3) * dt;
        z += (wz * (0.4 + 1.5 * s) + Math.cos(a * 0.9 + ph) * 0.3) * dt;
        y += this.vy[i] * dt * (1 - 0.5 * a / this.life[i]);
        this.alpha[i] = Math.min(1, a / 0.8) * clamp(1.1 - a / this.life[i]) * 0.85;
      } else if (kd === K.SPARK) {
        // an eruption's spark: gravity and a little drag, cooling; glitter (aux > 0) bursts at its apex
        this.vy[i] -= 9.8 * 0.55 * dt;
        const dr = 1 - 0.35 * dt;
        this.vx[i] *= dr; this.vz[i] *= dr;
        x += (this.vx[i] + wx * 0.6) * dt; y += this.vy[i] * dt; z += (this.vz[i] + wz * 0.6) * dt;
        const life = this.life[i];
        const cool = a / life;
        const c = this.ramp(this.C.ember, 1 - cool * 0.7);
        this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2];
        this.glow[i] = 1.2 * (1 - cool);
        this.alpha[i] = Math.min(1, (life - a) / 0.5);
        if (this.aux[i] > 0 && this.vy[i] < 0 && this.n < this.cap - 8) {
          // the finale's fireworks: the spark bursts into glitter
          const n = 5 + Math.floor(this.aux[i] * 4);
          for (let q = 0; q < n; q++) {
            const th = (q / n) * 6.283 + r.float(-0.3, 0.3), el = r.float(-0.6, 0.9), sp = r.float(2.5, 5.5);
            this.emit(K.GLITTER, x, y, z, Math.cos(th) * Math.cos(el) * sp, Math.sin(el) * sp, Math.sin(th) * Math.cos(el) * sp, r.float(1.2, 2.4), 3, SH.plus, this.C.spark[r.int(2, 3)], 0, 1, 1.3);
          }
          this.kill(i--);
          continue;
        }
        if (y < G.surfaceAt(x, z) - 0.2) { this.kill(i--); continue; }
      } else if (kd === K.SHELL) {
        // (S8) a firework shell rising to its burst point, trailing sparks; at the end of its flight it bursts
        this.vy[i] -= 9.8 * dt;
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        if (this.n < this.cap - 4 && r.next() < dt * 40) {
          this.emit(K.TRAIL, x, y, z, r.float(-0.3, 0.3), r.float(-1.2, -0.2), r.float(-0.3, 0.3), r.float(0.3, 0.6), 1, SH.square, this.C.spark[r.int(1, 3)], 0, 1, 1.0);
        }
        if (a >= this.life[i] - 0.5) {
          const n = Math.round(this.aux[i]);
          const R = this.ph[i];
          // the stars: a sphere of directions (golden spiral, jittered), each at a speed that carries it out to about
          // R / 2 against the drag, so the burst stands R across; a few slower ones fill its heart
          for (let q = 0; q < n && this.n < this.cap - 2; q++) {
            const u = (q + 0.5) / n;
            const el = Math.asin(1 - 2 * u) + r.float(-0.08, 0.08);
            const th = q * 2.39996 + r.float(-0.1, 0.1);
            const sp = (R * 0.5) * 2.2 * (r.chance(0.15) ? r.float(0.35, 0.7) : r.float(0.88, 1.08));
            const ce = Math.cos(el);
            this.emit(K.STAR, x, y, z, Math.cos(th) * ce * sp, Math.sin(el) * sp, Math.sin(th) * ce * sp, r.float(1.6, 2.1), 2, SH.square, this.C.ember[5], 0, 1, 1.4, 0);
          }
          if (this.onShell) this.onShell(x, y, z, n / 200);
          this.kill(i--);
          continue;
        }
      } else if (kd === K.STAR) {
        // (S8) a firework star: flies out, slows (drag), droops, cools gold to orange to red, a short trail behind
        this.vy[i] -= 9.8 * 0.18 * dt;
        const dr = Math.exp(-2.2 * dt);
        this.vx[i] *= dr; this.vy[i] *= dr; this.vz[i] *= dr;
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        const cool = a / this.life[i];
        const c = this.ramp(this.C.ember, 1 - cool * 0.82);
        this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2];
        this.glow[i] = 1.5 * (1 - cool * cool);
        this.alpha[i] = Math.min(1, (this.life[i] - a) / 0.35);
        this.size[i] = cool < 0.7 ? 2 : 1;
        if (this.n < this.cap - 2 && cool < 0.75 && r.next() < dt * 7) {
          const cc = this.ramp(this.C.ember, 0.6 - cool * 0.5);
          this.emit(K.TRAIL, x, y, z, this.vx[i] * 0.15, this.vy[i] * 0.15 - 0.4, this.vz[i] * 0.15, r.float(0.25, 0.45), 1, SH.square, [cc[0], cc[1], cc[2]], 0, 1, 0.8);
        }
      } else if (kd === K.GLITTER) {
        this.vy[i] -= 9.8 * 0.25 * dt;
        const dr = 1 - 1.2 * dt;
        this.vx[i] *= dr; this.vy[i] *= dr; this.vz[i] *= dr;
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        const tw = Math.sin(a * 17 + this.ph[i] * 5);
        this.shape[i] = tw > 0.3 ? SH.plus : SH.square;
        this.size[i] = tw > 0.3 ? 3 : 1;
        this.glow[i] = 1.3 * (1 - a / this.life[i]);
        this.alpha[i] = Math.min(1, (this.life[i] - a) / 0.6);
      } else if (kd === K.BOMB) {
        // a lava bomb on its arc: gravity, a trail of sparks; it lands, reports it, and becomes a cooling crust
        this.vy[i] -= 9.8 * dt;
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        // (look round 4: from far out a bomb is three art pixels with a thicker trail, so its arc reads)
        this.size[i] = Math.max(view.ppu < 6 ? 3 : 2, Math.round(this.aux[i] * view.ppu));
        if (this.n < this.cap && r.next() < dt * (view.ppu < 6 ? 44 : 26)) {
          const c = this.C.spark[r.int(0, 2)];
          this.emit(K.TRAIL, x + r.float(-0.15, 0.15), y, z + r.float(-0.15, 0.15), r.float(-0.4, 0.4), r.float(-0.2, 0.6), r.float(-0.4, 0.4), r.float(0.3, 0.8), 1, SH.square, c, 0, 1, 1.0);
        }
        const gy = G.surfaceAt(x, z);
        if (y <= gy + 0.1 && this.vy[i] < 0) {
          const lava = G.water(x, z);
          if (this.onLand) this.onLand(x, gy, z, this.aux[i], lava);
          if (gy > -40 && !lava && this.n < this.cap) this.emit(K.CRUST, x, gy + 0.12, z, 0, 0, 0, 20, this.size[i], SH.bomb, this.C.bomb[5], 0, 1, 1.0, this.aux[i]);
          // a splash of sparks where it lands
          for (let q = 0; q < 6 && this.n < this.cap; q++) this.emit(K.TRAIL, x, gy + 0.1, z, r.float(-2, 2), r.float(1, 3.5), r.float(-2, 2), r.float(0.3, 0.7), 1, SH.square, this.C.spark[r.int(0, 2)], 0, 1, 1.1);
          this.kill(i--);
          continue;
        }
        if (y < -60) { this.kill(i--); continue; }
      } else if (kd === K.TRAIL) {
        this.vy[i] -= 4 * dt;
        x += this.vx[i] * dt; y += this.vy[i] * dt; z += this.vz[i] * dt;
        const cool = a / this.life[i];
        const c = this.ramp(this.C.ember, 1 - cool * 0.8);
        this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2];
        this.glow[i] = 1.0 * (1 - cool);
      } else if (kd === K.CRUST) {
        // a landed bomb glows and cools over about 20 s: white-gold, orange, red, then a dark crust that fades out
        const cool = a / this.life[i];
        const c = this.ramp(this.C.bomb, 1 - cool);
        this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2];
        this.glow[i] = 1.1 * Math.max(0, 1 - cool * 1.4);
        this.size[i] = Math.max(2, Math.round(this.aux[i] * view.ppu * (1 - 0.15 * cool)));
        this.alpha[i] = Math.min(1, (this.life[i] - a) / 3);
      } else if (kd === K.REST) {
        this.alpha[i] = Math.min(1, (this.life[i] - a) / 0.8);
        this.glow[i] *= 1 - dt * 1.5;
      }
      this.x[i] = x; this.y[i] = y; this.z[i] = z;
    }
    this.flush();
  }

  flush() {
    const n = this.n;
    const P = this.aPos.array, Sz = this.aSize.array, C = this.aColor.array, Sh = this.aShape.array, Gl = this.aGlow.array;
    for (let i = 0; i < n; i++) {
      P[i * 3] = this.x[i]; P[i * 3 + 1] = this.y[i]; P[i * 3 + 2] = this.z[i];
      Sz[i] = this.size[i];
      C[i * 3] = this.r[i]; C[i * 3 + 1] = this.g[i]; C[i * 3 + 2] = this.b[i];
      Sh[i * 3] = this.shape[i]; Sh[i * 3 + 1] = this.alpha[i]; Sh[i * 3 + 2] = this.lit[i];
      Gl[i] = this.glow[i];
    }
    for (const a of [this.aPos, this.aSize, this.aColor, this.aShape, this.aGlow]) {
      a.needsUpdate = true;
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, n * a.itemSize));
    }
    this.points.geometry.setDrawRange(0, n);
    this.material.uniforms.uDir.value.copy(this.dir);
  }
}
