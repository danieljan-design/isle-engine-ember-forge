import * as THREE from 'three';
import { Particles } from '../../engine/particles.js';
import { lin } from './forges-mat.js';

// The forges' fire, sparks, smoke and steam (scenes/forge/forges*.js): three immediate-mode particle draws for the
// whole module, redrawn every frame as pure functions of time, so a scrubbed relight or finale repeats exactly.
//   flames  pixel-art fires drawn in flame pixels on the screen's grid (the Crypt's fire, light.js): a round body,
//           a tongue that thins to a pixel and leans, a pale core, orange round it, red at the rim. They write the
//           heat mask (the shimmer).
//   sparks  embers rising off a fire, bursts off an anvil or a pumped hearth, glints (no heat: each would wobble)
//   smoke   chimney smoke, steam off the quench vat, dust (lit by the scene's light)
// Streams use slots: particle j of a stream is born at j / rate (jittered) and lives `life` seconds; its path is a
// hash of j, so any time t gives the same picture.

const DEG = Math.PI / 180;
export const h3 = (a, b, c) => {
  const n = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return n - Math.floor(n);
};

export const PAL = {
  core: lin('#fed7a5'),
  yellow: lin('#fab858'),
  orange: lin('#e88a3e'),
  red: lin('#b3441c'),
  deep: lin('#7a2410'),
  spark: lin('#ffd27a'),
  spark2: lin('#ff9a40'),
  spark3: lin('#e4561e'),
  white: lin('#fff4d6'),
  gold: lin('#ffe08a'),
  smoke0: lin('#2c2628'),
  smoke1: lin('#463d3c'),
  smoke2: lin('#5e5553'),
  smokeWarm: lin('#5a3424'),
  smokeHot: lin('#8a4626'), // the plume's foot lit from below by a flaring fire (R2-F3)
  steam0: lin('#b9b6b4'),
  steam1: lin('#d8d6d2'),
  dust0: lin('#4a3f38'),
  dust1: lin('#6b5d52'),
};
// the fire's glow by its heat (core, yellow, orange, red): the pale core carries it (the Crypt's look round 2)
const FIRE_GLOW = [1.9, 1.1, 0.3, 0];

export class ForgeFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.flames = new Particles({ capacity: 6000, lit: 0, name: 'forges:flames', heat: 0.62 });
    this.sparks = new Particles({ capacity: 4000, lit: 0, name: 'forges:sparks' });
    this.smoke = new Particles({ capacity: 4000, lit: 1, name: 'forges:smoke' });
    ctx.scene.add(this.flames.points, this.sparks.points, this.smoke.points);
    this.RT = new THREE.Vector3();
    this.UP = new THREE.Vector3();
    this.FW = new THREE.Vector3();
    this.A = new THREE.Vector3();
    this.view = { ppu: 13, hw: 0, hh: 0, cx: 0, cy: 0, ox: 0, oy: 0, s: 1, far: false, ky: 1, px: 1 };
    this.nF = 0;
    this.nS = 0;
    this.nM = 0;
    this.lean = 0;
    this.leanH = 1;
    this.fK = 1;
    this.fH = 1;
    this.wind = { x: 1, z: 0, k: 0.3 };
  }

  /** start a frame: the view's basis (as rig.apply makes it), the wind */
  begin() {
    const { rig, engine, world, env } = this.ctx;
    const a = rig.azimuth * DEG, e = rig.elevation * DEG;
    this.FW.set(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
    this.RT.set(Math.cos(a), 0, -Math.sin(a));
    this.UP.crossVectors(this.RT, this.FW).normalize();
    const v = this.view;
    v.ppu = rig.ppu;
    v.hw = engine.low.w / 2 / v.ppu + 3;
    v.hh = engine.low.h / 2 / v.ppu + 3;
    v.cx = rig.target.dot(this.RT);
    v.cy = rig.target.dot(this.UP);
    v.ox = (engine.low.w % 2) * 0.5;
    v.oy = (engine.low.h % 2) * 0.5;
    v.s = Math.max(1, Math.round(v.ppu / 14)); // art pixels per flame pixel (2 from about ppu 21)
    v.far = v.ppu < 8;
    v.ky = 1 / Math.max(0.2, this.UP.y);
    v.px = 1 / v.ppu;
    const w = world.wind;
    if (w && w.dir) {
      this.wind.x = w.dir.x;
      this.wind.z = w.dir.z;
      this.wind.k = Math.min(1.5, (w.base ?? 0.4) + (w.gust ?? 0) * 0.5);
    } else {
      this.wind.x = env.wind?.x ?? 1;
      this.wind.z = env.wind?.y ?? 0;
      this.wind.k = env.windStrength ?? 0.4;
    }
    this.nF = this.nS = this.nM = 0;
  }

  end() {
    this.flames.setCount(this.nF);
    this.sparks.setCount(this.nS);
    this.smoke.setCount(this.nM);
  }

  /** is (x, y, z) within r metres of the view? */
  inView(x, y, z, r = 2) {
    const v = this.view;
    const sx = x * this.RT.x + y * this.RT.y + z * this.RT.z, sy = x * this.UP.x + y * this.UP.y + z * this.UP.z;
    return Math.abs(sx - v.cx) < v.hw + r && Math.abs(sy - v.cy) < v.hh + r;
  }

  // ---- pixel flames ----
  /** the anchor of a flame at (x, y, z), snapped to the art pixel grid; false when out of view */
  anchor(x, y, z) {
    const v = this.view, RT = this.RT, UP = this.UP;
    const sx = x * RT.x + y * RT.y + z * RT.z, sy = x * UP.x + y * UP.y + z * UP.z;
    if (Math.abs(sx - v.cx) > v.hw || Math.abs(sy - v.cy) > v.hh) return false;
    const X = sx * v.ppu + v.ox, Y = sy * v.ppu + v.oy;
    const odd = v.s % 2 === 1;
    const dx = ((odd ? Math.floor(X) + 0.5 : Math.round(X)) - X) / v.ppu;
    const dy = (((odd ? Math.floor(Y) + 0.5 : Math.round(Y)) - Y) / v.ppu) * v.ky;
    this.A.set(x + RT.x * dx, y + dy, z + RT.z * dx);
    return true;
  }
  /** one flame pixel (i, j) from the anchor (j up), colour c, brightness k, glow g */
  dot(i, j, c, k, g) {
    const P = this.flames;
    if (this.nF >= P.capacity) return;
    const v = this.view;
    if (this.lean !== 0 && j >= 0) i += Math.round(this.lean * Math.min(1, (j + 1) / this.leanH));
    const u = (i * v.s) / v.ppu, w = ((j * v.s) / v.ppu) * v.ky;
    const kk = k * this.fK;
    P.write(this.nF++, this.A.x + this.RT.x * u, this.A.y + w, this.A.z + this.RT.z * u, v.s, 0, c[0] * kk, c[1] * kk, c[2] * kk, g * this.fK);
  }
  /**
   * A fire W flame pixels wide and H tall at the anchor (its foot), redrawn ten times a second. q its flicker 0..1,
   * gk its glow's share, lean0 a steady lean (pixels over its height: the wind, a blast from the bellows).
   */
  fire(W, H, t, seed, q = 0.5, gk = 1, lean0 = 0) {
    const tf = Math.floor(t * 10 + seed * 3.1);
    const Hq = Math.max(2, Math.round(H * this.fH * (0.78 + 0.22 * q) + (h3(tf, seed, 1) - 0.5) * 1.4));
    this.leanH = Hq;
    const lean = (h3(tf, seed, 2) - 0.5) * 0.5 + (h3(Math.floor(t * 2.5 + seed), seed, 8) - 0.5) * 0.35 + lean0 / Math.max(1, Hq);
    const body = 0.42;
    for (let r = 0; r < Hq; r++) {
      const v = r / Hq;
      const prof = v < body ? 0.86 + 0.14 * Math.sin((v / body) * Math.PI) : Math.pow(1 - (v - body) / (1 - body), 1.35) * 0.8;
      const half = (W / 2) * prof * (0.86 + 0.28 * h3(tf, r, seed));
      const cx = Math.round(lean * r * (v < body ? 0.4 : 1));
      const n = Math.max(0, Math.round(half - 0.25));
      for (let i = -n; i <= n; i++) {
        const u = n > 0 ? Math.abs(i) / (n + 0.5) : 0;
        const heat = (1 - v * 0.9) * (1 - 0.8 * u) * (v < body ? 1 : 0.8) + (h3(tf, r * 7 + i, seed) - 0.5) * 0.16;
        if (heat > 0.68) this.dot(cx + i, r, PAL.core, 1.15, FIRE_GLOW[0] * gk);
        else if (heat > 0.46) this.dot(cx + i, r, PAL.yellow, 1.05, FIRE_GLOW[1] * gk);
        else if (heat > 0.2) this.dot(cx + i, r, PAL.orange, 1.0, FIRE_GLOW[2] * gk);
        else this.dot(cx + i, r, PAL.red, 0.92, FIRE_GLOW[3]);
      }
    }
    if (h3(tf, seed, 5) > 0.72) this.dot(Math.round(lean * Hq) + (h3(tf, seed, 6) > 0.5 ? 1 : -1), Hq + 1, PAL.yellow, 1, 0.4);
  }
  /**
   * A bed of flames over a hearth's coals at (x, y, z): k 0..1 how alight (0 none, a few licks at 0.2, a full fire at
   * 1, more past it: the roar), W and H its size at play zoom (ppu 12, in flame pixels), lean a blast's push.
   */
  hearthFire(x, y, z, W, H, k, t, seed, lean = 0) {
    if (k <= 0.02 || !this.inView(x, y, z, 3)) return;
    const v = this.view;
    const zoom = Math.min(1.75, Math.max(1, v.ppu / (12 * v.s)));
    const Wk = Math.max(2, Math.round(W * zoom * Math.min(1, 0.45 + 0.55 * k)));
    const Hk = Math.max(2, Math.round(H * zoom * Math.min(1.4, k)));
    // a low fire: separate licks over the bed; a full fire: one body with two side tongues
    if (k < 0.45) {
      const licks = k < 0.2 ? 1 : 2;
      for (let i = 0; i < licks; i++) {
        const off = (i - (licks - 1) / 2) * Math.max(2, Wk * 0.45);
        if (!this.anchor(x + this.RT.x * off * v.s * v.px, y, z + this.RT.z * off * v.s * v.px)) continue;
        this.fire(Math.max(2, Math.round(Wk * 0.5)), Math.max(2, Math.round(Hk * 0.7)), t, seed + i * 1.7, 0.5, 0.7, lean);
      }
      return;
    }
    for (const [dx, w, h, sd] of [[-0.32, 0.55, 0.62, 1.7], [0.32, 0.55, 0.55, 3.1], [0, 0.85, 1, 0]]) {
      const off = Math.round(dx * Wk);
      if (!this.anchor(x + this.RT.x * off * v.s * v.px, y, z + this.RT.z * off * v.s * v.px)) continue;
      this.fire(Math.max(2, Math.round(Wk * w)), Math.max(2, Math.round(Hk * h)), t, seed + sd, 0.5, sd === 0 ? 0.8 : 0.45, lean);
    }
  }
  /** a row of ember pixels breathing over a cold-ish bed (a forge left smouldering, the first ember) */
  embers(x, y, z, w, k, t, seed) {
    if (k <= 0.01 || !this.anchor(x, y, z)) return;
    const n = Math.max(0, Math.round((w * this.view.ppu) / this.view.s / 2));
    for (let i = -n; i <= n; i++) {
      const h = h3(i, seed, 9);
      if (h > 0.25 + 0.75 * k) continue;
      const b = 0.5 + 0.5 * Math.sin(t * (0.6 + h * 0.9) + h * 40);
      this.dot(i, 0, b > 0.7 ? PAL.orange : PAL.red, 0.7 + 0.4 * b * k, 0.6 * b * k);
    }
  }

  // ---- world-space particles ----
  spark(x, y, z, size, shape, c, k, glow) {
    const P = this.sparks;
    if (this.nS >= P.capacity) return;
    P.write(this.nS++, x, y, z, size, shape, c[0] * k, c[1] * k, c[2] * k, glow);
  }
  /** a puff of smoke or steam: round once it is 3 art pixels or more, never more than 5 (big squares read as boxes) */
  puff(x, y, z, size, c, k = 1) {
    const P = this.smoke;
    if (this.nM >= P.capacity) return;
    const s = Math.min(5, size);
    P.write(this.nM++, x, y, z, s, s >= 3 ? 3 : 0, c[0] * k, c[1] * k, c[2] * k, 0);
  }
  /** art pixels for a size in metres at this zoom (at least 1) */
  px(m) {
    return Math.max(1, Math.round(m * this.view.ppu));
  }

  /**
   * a stream of particles: rate per second (k thins it, 0..1), each living `life` (x 0.7..1.3); fn(j, age, a 0..1)
   * draws particle j. Pure in t.
   */
  stream(t, rate, life, k, seed, fn) {
    if (k <= 0.001 || rate <= 0) return;
    const L = life * 1.3;
    const j0 = Math.floor((t - L) * rate), j1 = Math.floor(t * rate);
    for (let j = j0; j <= j1; j++) {
      if (h3(j, seed, 7) > k) continue;
      const born = (j + h3(j, seed, 1) * 0.9) / rate;
      const lj = life * (0.7 + 0.6 * h3(j, seed, 2));
      const age = t - born;
      if (age < 0 || age > lj) continue;
      fn(j, age, age / lj);
    }
  }

  /** embers rising off a fire at (x, y, z) over a w-wide bed, k 0..1 */
  risingEmbers(x, y, z, w, k, t, seed, rate = 7) {
    if (!this.inView(x, y + 2, z, 4)) return;
    const W = this.wind;
    const sz = Math.max(1, Math.round(this.view.ppu / 20));
    this.stream(t, rate, 1.8, k, seed, (j, age, a) => {
      const ox = (h3(j, seed, 3) - 0.5) * w, oz = (h3(j, seed, 4) - 0.5) * w * 0.6;
      const up = 0.7 + 0.6 * h3(j, seed, 5);
      const wob = Math.sin(age * (2 + h3(j, seed, 6) * 3) + j) * 0.12;
      const px = x + ox + W.x * W.k * age * 0.35 + wob * this.RT.x;
      const pz = z + oz + W.z * W.k * age * 0.35 + wob * this.RT.z;
      const py = y + 0.15 + age * up - age * age * 0.08;
      const c = a < 0.35 ? PAL.spark : a < 0.7 ? PAL.spark2 : PAL.spark3;
      const blink = h3(j, Math.floor(age * 8), seed) > 0.85 ? 0.4 : 1;
      this.spark(px, py, pz, sz, a < 0.2 && h3(j, seed, 8) > 0.7 ? 2 : 0, c, (1.1 - a * 0.5) * blink, (1.6 - a) * blink);
    });
  }

  /**
   * a burst of sparks at t0 from (x, y, z): n sparks thrown out and up, falling (an anvil struck, a pumped fire);
   * up 0..1 how upward, speed m/s, life s, gold for the reforge's flash
   */
  burst(t, t0, x, y, z, { n = 24, speed = 2.2, up = 0.7, life = 0.75, seed = 1, gravity = 5.5, gold = false, size = 1 } = {}) {
    const age0 = t - t0;
    if (age0 < 0 || age0 > life * 1.6) return;
    if (!this.inView(x, y, z, 4)) return;
    const sz = Math.max(1, Math.round((this.view.ppu / 20) * size));
    for (let i = 0; i < n; i++) {
      const li = life * (0.55 + 0.9 * h3(i, seed, 1));
      if (age0 > li) continue;
      const a = h3(i, seed, 2) * Math.PI * 2;
      const el = (0.15 + 0.8 * up) * (0.4 + 0.6 * h3(i, seed, 3));
      const sp = speed * (0.45 + 0.75 * h3(i, seed, 4));
      const vx = Math.cos(a) * Math.cos(el * 1.3) * sp, vz = Math.sin(a) * Math.cos(el * 1.3) * sp, vy = Math.sin(el * 1.3) * sp + up * 1.2;
      const g = gravity * (0.7 + 0.5 * h3(i, seed, 5));
      const ag = age0;
      const drag = Math.exp(-ag * 1.2);
      const px = x + (vx * (1 - drag)) / 1.2, pz = z + (vz * (1 - drag)) / 1.2;
      const py = y + (vy * (1 - drag)) / 1.2 - 0.5 * g * ag * ag * 0.55;
      const k = ag / li;
      const c = gold ? (k < 0.4 ? PAL.white : PAL.gold) : k < 0.2 && i % 2 ? PAL.white : k < 0.55 ? PAL.spark : k < 0.8 ? PAL.spark2 : PAL.spark3;
      // (the glow builds as they spread: a burst packed at its start would bloom into one white ball)
      const gl = Math.min(1, ag / 0.12) * (1.5 - k * 1.1);
      this.spark(px, py, pz, sz, k < 0.15 && i % 3 === 0 ? 2 : 0, c, 1.2 - k * 0.55, gl);
    }
  }

  /** chimney smoke from (x, y, z): k 0..1 (0 none), dense 0..1 (a thick first puff), warm 0..1 (underlit by the fire) */
  chimneySmoke(x, y, z, k, t, seed, { rate = 5, life = 5.5, rise = 0.6, size = 0.16, grow = 0.3, warm = 0, lit = 0 } = {}) {
    if (k <= 0.01 || !this.inView(x, y + 3, z, 6)) return;
    const W = this.wind;
    this.stream(t, rate, life, Math.min(1, k), seed, (j, age, a) => {
      const sp = rise * (0.75 + 0.5 * h3(j, seed, 3));
      // rising, slowing, bending downwind as it climbs
      const climb = sp * (1 - Math.exp(-age * 0.8)) / 0.8;
      const drift = W.k * (0.25 + 0.6 * a) * age;
      const wob = Math.sin(age * 1.3 + j * 0.7) * 0.12 * a;
      const px = x + W.x * drift + (h3(j, seed, 4) - 0.5) * 0.18 + wob * this.RT.x;
      const pz = z + W.z * drift + (h3(j, seed, 5) - 0.5) * 0.18 + wob * this.RT.z;
      const py = y + climb;
      const m = size + grow * a;
      // (lit 0..1, R2-F3: the fire under the chimney flaring lights more of the plume's foot from below)
      const c = a < 0.18 + 0.2 * lit && warm > 0.2 ? (lit > 0.5 && a < 0.08 ? PAL.smokeHot : PAL.smokeWarm) : a < 0.45 ? PAL.smoke0 : a < 0.75 ? PAL.smoke1 : PAL.smoke2;
      if (a > 0.85 && h3(j, Math.floor(age * 3), seed) > 0.5) return; // the tail thins out
      const p = this.px(m);
      this.puff(px, py, pz, p, c, 1);
      // close up a puff is a little cluster, not one big disc
      if (p > 4) {
        const o = m * 0.45;
        this.puff(px + this.RT.x * o, py - o * 0.4, pz + this.RT.z * o, p - 1, c, 0.95);
        this.puff(px - this.RT.x * o, py + o * 0.3, pz - this.RT.z * o, p - 1, c, 1.02);
      }
    });
  }

  /** steam off hot water at (x, y, z) over r: k 0..1 steady, plus hiss bursts in o.hiss (an array of start times) */
  steam(x, y, z, r, k, t, seed, hiss = null) {
    if (!this.inView(x, y + 1.5, z, 4)) return;
    const W = this.wind;
    const draw = (j, age, a, big) => {
      const ox = (h3(j, seed, 3) - 0.5) * r * 1.6, oz = (h3(j, seed, 4) - 0.5) * r * 1.6;
      const climb = (big ? 1.4 : 0.55) * (1 - Math.exp(-age * 1.5)) / 1.5 + age * 0.15;
      const px = x + ox * (1 + a * 0.6) + W.x * W.k * age * 0.4;
      const pz = z + oz * (1 + a * 0.6) + W.z * W.k * age * 0.4;
      const m = (big ? 0.12 : 0.08) + (big ? 0.28 : 0.14) * a;
      if (a > 0.8 && h3(j, Math.floor(age * 4), seed) > 0.45) return;
      this.puff(px, y + 0.03 + climb, pz, this.px(m), a < 0.5 ? PAL.steam1 : PAL.steam0, big ? 1 : 0.9);
    };
    this.stream(t, 5, 2.2, k, seed, (j, age, a) => draw(j, age, a, false));
    if (hiss) {
      for (const h0 of hiss) {
        const age0 = t - h0;
        if (age0 < 0 || age0 > 3.5) continue;
        // a burst: 40 puffs in the first second, billowing up
        for (let i = 0; i < 40; i++) {
          const born = (i / 40) * 0.9;
          const age = age0 - born;
          if (age < 0 || age > 2.4) continue;
          draw(i + Math.floor(h0 * 100), age, age / 2.4, true);
        }
      }
    }
  }

  /** a cloud of dust at t0 from (x, y, z) (a beam dropping): billowing out low */
  dust(t, t0, x, y, z, { n = 40, r = 1.2, seed = 3 } = {}) {
    const age0 = t - t0;
    if (age0 < 0 || age0 > 3) return;
    for (let i = 0; i < n; i++) {
      const a = h3(i, seed, 1) * Math.PI * 2, sp = r * (0.4 + 0.6 * h3(i, seed, 2));
      const k = 1 - Math.exp(-age0 * 2.2);
      const px = x + Math.cos(a) * sp * k, pz = z + Math.sin(a) * sp * k;
      const py = y + 0.1 + h3(i, seed, 3) * 0.6 * k + age0 * 0.1;
      const life = 1.8 + h3(i, seed, 4) * 1.2;
      if (age0 > life) continue;
      this.puff(px, py, pz, this.px(0.1 + 0.2 * (age0 / life)), age0 / life < 0.5 ? PAL.dust1 : PAL.dust0, 1);
    }
  }

  /** a glint: a sparkle that blinks on now and then at (x, y, z) (the hammer's pieces), k its strength */
  glint(x, y, z, t, seed, k = 1, every = 2.6) {
    if (k <= 0.01 || !this.inView(x, y, z, 1)) return;
    const ph = (t / every + h3(seed, 1, 2)) % 1;
    if (ph > 0.16) {
      // a faint steady point between blinks
      this.spark(x, y, z, 1, 0, PAL.gold, 0.7 * k, 0.5 * k);
      return;
    }
    const b = Math.sin((ph / 0.16) * Math.PI);
    const s = Math.max(1, Math.round(1 + 4 * b * Math.min(1.4, this.view.ppu / 14)));
    this.spark(x, y, z, s % 2 ? s : s + 1, 2, b > 0.6 ? PAL.white : PAL.gold, (0.8 + 0.6 * b) * k, (1 + 2.2 * b) * k);
  }
}
