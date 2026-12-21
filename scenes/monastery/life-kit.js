import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { defineRamp, hexToLinear } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { groundFor } from '../../engine/ground.js';
import { prim as homePrim, PartSet, RigDef, Pose as PartPose, Dots, PoolShadows, DeepPools, Conditions as HomeConditions, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob, dig, asPoint } from '../homestead/life-kit.js';

// The Snow Monastery's creature kit (life-*.js). Built on the island's life kit (scenes/homestead/life-kit.js,
// imported read only): the instanced part sets (PartSet, RigDef and its Pose), the pixel dots and the ground pools.
// What is the monastery's own lives here: the ramps (monastery.life.*), the part-set bank with its own ramp pairs,
// a few more primitives (fur locks, horns), the weather and hour gates (with the blizzard and the yeti's hours),
// snow and breath puffs, and the footprint call every walker makes.

export { PartSet, RigDef, PartPose, Dots, PoolShadows, DeepPools, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob, dig, asPoint };
export const lin = (hex) => hexToLinear(hex);
export const sstep = (a, b, v) => smooth((v - a) / (b - a));

// ---------------------------------------------------------------------------------------------
// ramps (dark and cool to light and warm). Only monastery.life.* names.

const R = (name, tones) => defineRamp(`monastery.life.${name}`, tones);
export const RAMP = (name) => `monastery.life.${name}`;
let rampsDone = false;
export function defineMonasteryLifeRamps() {
  if (rampsDone) return;
  rampsDone = true;
  // the yeti: cream light like the snow's, but his shade is a warm grey-brown, never the snow's blue-lilac, so his
  // shaded side reads as fur, not as a shadow on the snow (the snow tops out at #d8dde5, cool; his lit fur tops out at
  // a warm oat). Look round 1 (L1): the mid and shade tones a step darker and warmer, so he models as a round shape
  R('yetiFur', ['#3b3840', '#4c4850', '#605a61', '#787177', '#928a8c', '#aca4a1', '#c4bdb4', '#d8d2c6']);
  R('yetiDeep', ['#28252c', '#34303a', '#423d47', '#514b55', '#615a63', '#716a71']);
  // ...and in a blizzard (look round 2, R2-L1): the fur's six lower tones with two darker grey-violet roots under them
  // (life-yeti.js lifts the light a quarter, so close to the view's middle he shows the same fur, a touch dimmed); out
  // in the whiteout his darkening sinks the fur onto those roots and he stays a grey figure through the veil instead
  // of a pale ghost
  R('yetiFurStorm', ['#1c1a21', '#29262e', '#3b3840', '#4c4850', '#605a61', '#787177', '#928a8c', '#aca4a1']);
  R('yetiDeepStorm', ['#141218', '#1d1b22', '#28252c', '#34303a', '#423d47', '#514b55']);
  // the face, hands and feet: a clear slate blue-grey, two tones under the lit fur
  R('yetiSkin', ['#26324a', '#31405a', '#3f506c', '#4f6381', '#627896', '#788eab', '#90a4bd']);
  R('ink', ['#101016', '#17171e', '#202027', '#2a2930']);
  // yaks: shaggy dark brown, cream faces, cream-grey horns, a brass bell
  R('yak', ['#141010', '#1d1615', '#271e1b', '#332722', '#40312a', '#4f3c32', '#5f493c']);
  R('yakFace', ['#4b4039', '#6a5c4f', '#8c7c68', '#ad9d84', '#c8b99d', '#dccfb4']);
  R('horn', ['#3a342f', '#585046', '#7a7062', '#9e937d', '#bdb299', '#d3c9b0']);
  R('brass', ['#3e2a10', '#6a4716', '#9a6a1e', '#c8922c', '#e4b648', '#f4d474']);
  // ibex: grey-brown coat, pale belly and legs' fronts, dark horns
  R('ibex', ['#2a221d', '#3d3229', '#544537', '#6d5a47', '#877259', '#a08b6f', '#b8a487']);
  R('ibexPale', ['#56504a', '#7a7168', '#9e9586', '#bdb4a2', '#d3cbb8']);
  R('ibexHorn', ['#1d1916', '#2b2621', '#3c352e', '#51483e', '#685d51', '#807365']);
  // snow hares: a warm white (not the snow's cool white) with black ear tips. Look round 3 (R3-L1): the shade end a
  // clear blue-grey, two tones under the snow's own shade, so a hare has a lit side and a shaded side on the snow
  R('hare', ['#3c4360', '#555d79', '#727a94', '#959bae', '#b8bac4', '#d6d4d0', '#e9e6df']);
  // choughs: glossy blue-black, yellow beaks, red legs
  R('chough', ['#0c0d14', '#14161f', '#1c202c', '#272c3b', '#343c50', '#465068']);
  R('beak', ['#5c440e', '#8c6a16', '#c09622', '#e2bc3c', '#f4d868']);
  R('legs', ['#3e0e0e', '#6a1816', '#982420', '#c0362c', '#da5644']);
  // the snow leopard: a smoky grey with darker rosettes and a paler belly. Look round 3 (R3-L1): the whole coat a tone
  // under what it was (her lit back tops out at a warm smoke, #bdb7ab, well under the snow's #d8dde5), so the sleeping
  // curl reads as a grey cat on her snowy ledge at play zoom instead of a pale lump
  R('leopard', ['#26282f', '#383a43', '#4d4e56', '#63636a', '#7a797d', '#918e8c', '#a8a39b', '#bdb7ab']);
  R('leopardBelly', ['#55534f', '#76726d', '#958f86', '#b0a99d', '#c6bfb1', '#d4cdbf']);
  R('leopardEye', ['#2c3226', '#46523a', '#667650', '#8ea06a']);
  // the monastery cat: a fat ginger with a cream bib
  R('catFur', ['#3c1b12', '#6a3218', '#9a501f', '#c27029', '#de8f3b', '#efae5d']);
  R('catCream', ['#6c6266', '#988c8a', '#c4b9ab', '#e2d9c8', '#f2ecdd']);
  R('catPink', ['#5a2830', '#8c3e48', '#bc6068', '#dc8a8a']);
  R('catEye', ['#101310', '#1a2014', '#2a3a1a', '#486422']);
}

// ---------------------------------------------------------------------------------------------
// materials for the instanced part sets (cached by options inside makeMaterial)

// Creatures are soft shapes: outline weight under 0.8 (the composite drops the line on their sunlit rim). No snow
// cover on any of them (in winter it would whiten every back and lose them on the snow).
export const MAT = {
  base: { grain: 0.32, sunK: 0.56, skyK: 0.2, wrap: 0.2, snow: 0, wet: 0.35, outline: 0.74, ditherW: 0.2 },
  [RAMP('yak')]: { grain: 0.4, mottle: 0.4, mottleScale: 5, wrap: 0.28, speckle: 0.7, ditherW: 0.24 },
  [RAMP('yakFace')]: { grain: 0.3, wrap: 0.25, speckle: 0.6 },
  [RAMP('horn')]: { grain: 0.2, lift: 0.02 },
  [RAMP('ibex')]: { grain: 0.38, mottle: 0.3, mottleScale: 7, wrap: 0.24, speckle: 0.7 },
  [RAMP('ibexHorn')]: { grain: 0.25, lift: 0.0 },
  // (look round 3: no wrap and less sky, so the side away from the sun drops into the ramp's blue-grey; a full outline)
  [RAMP('hare')]: { grain: 0.2, wrap: 0.0, sunK: 0.72, skyK: 0.14, speckle: 0.5, lift: 0.0, outline: 1.0 },
  [RAMP('chough')]: { grain: 0.25, lift: 0.04, sunK: 0.6 },
  [RAMP('legs')]: { grain: 0.2, lift: 0.04 },
};

// ---------------------------------------------------------------------------------------------
// primitives: the island kit's ('ell', 'ball', 'box', 'wool', 'tuft', 'wing', 'disc') plus a fur lock and horns

const PRIM = {};
/** a fur lock: a teardrop with its root at y = +1, the point at y = -1 (radius about 0.7 at the bulge) */
export function lockGeometry(seg = 5) {
  const pts = [[0, 1], [0.74, 0.72], [0.86, 0.2], [0.66, -0.3], [0.32, -0.74], [0, -1]];
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  g.computeVertexNormals();
  return g;
}
/** a horn as a tapered tube along a curve given as [[x, y, z], ...] (root first, radius r0 to r1) */
export function hornGeometry(points, r0, r1, seg = 5, steps = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, steps, 1, seg, false);
  const p = g.attributes.position;
  const c = new THREE.Vector3();
  const per = seg + 1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPointAt(t, c);
    const k = lerp(r0, r1, t);
    for (let j = 0; j < per; j++) {
      const idx = i * per + j;
      p.setXYZ(idx, c.x + (p.getX(idx) - c.x) * k, c.y + (p.getY(idx) - c.y) * k, c.z + (p.getZ(idx) - c.z) * k);
    }
  }
  g.computeVertexNormals();
  return g;
}
/** a copy mirrored across x (left horn to right horn), with its triangles turned so they still face out */
function mirrorX(g0) {
  const g = g0.clone();
  g.scale(-1, 1, 1);
  if (g.index) {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      const t = ix[i + 1];
      ix[i + 1] = ix[i + 2];
      ix[i + 2] = t;
    }
  }
  g.computeVertexNormals();
  return g;
}
export function prim(name) {
  if (PRIM[name]) return PRIM[name];
  if (name.endsWith('R') && ['yakHornR', 'ibexHornR', 'ibexHornFR'].includes(name)) {
    const g = mirrorX(prim(name.slice(0, -1)));
    g.computeBoundingSphere();
    PRIM[name] = g;
    return g;
  }
  let g;
  if (name === 'lock') g = lockGeometry(5);
  else if (name === 'cone') g = new THREE.ConeGeometry(1, 2, 5).translate(0, 0, 0);
  // the yak's horn: out from the root (origin) sideways along +x, up and curling forward at the tip
  else if (name === 'yakHorn') g = hornGeometry([[0, 0, 0], [0.55, 0.12, 0.0], [0.95, 0.5, 0.12], [0.88, 0.95, 0.4]], 0.24, 0.05, 5, 9);
  // the male ibex's horn: a long scimitar sweeping up and back over the neck (root at the origin, +z forward)
  else if (name === 'ibexHorn') g = hornGeometry([[0, 0, 0], [0.05, 0.4, -0.18], [0.12, 0.68, -0.55], [0.15, 0.7, -0.98]], 0.2, 0.045, 6, 12);
  // the female's: short and only a little curved
  else if (name === 'ibexHornF') g = hornGeometry([[0, 0, 0], [0.03, 0.5, -0.15], [0.05, 0.75, -0.45]], 0.12, 0.03, 4, 6);
  else return homePrim(name);
  g.computeBoundingSphere();
  PRIM[name] = g;
  return g;
}

// ---------------------------------------------------------------------------------------------
// the part-set bank: one InstancedMesh per (group, ramp pair, primitive), as the island's (its pairs are its own)

const PAIRS = {
  pasture: [[RAMP('yak'), RAMP('yakFace')], [RAMP('horn'), RAMP('brass')], [RAMP('ink'), RAMP('ink')]],
  crags: [[RAMP('ibex'), RAMP('ibexPale')], [RAMP('ibexHorn'), RAMP('ink')]],
  hares: [[RAMP('hare'), RAMP('ink')]],
  birds: [[RAMP('chough'), RAMP('beak')], [RAMP('legs'), RAMP('legs')]],
};
const GROUP_SHADOW = { pasture: true, crags: true };

export class SetBank {
  constructor(scene) {
    this.scene = scene;
    this.sets = new Map();
    this.list = [];
  }
  /** { set, blend } for a ramp in a group: blend 1 picks the pair's second ramp */
  ref(group, ramp, primName = 'ell', { cap = 160 } = {}) {
    const pair = (PAIRS[group] || []).find((p) => p[0] === ramp || p[1] === ramp) || [ramp, ramp];
    const blend = pair[0] !== pair[1] && pair[1] === ramp ? 1 : 0;
    const key = `${group}|${pair[0]}|${pair[1]}|${primName}`;
    let s = this.sets.get(key);
    if (!s) {
      const mat = makeMaterial({ ramp: pair[0], ramp2: pair[1], ...MAT.base, ...(MAT[pair[0]] || {}) });
      const short = (r) => r.replace('monastery.life.', '');
      s = new PartSet(this.scene, prim(primName), mat, cap, { shadow: !!GROUP_SHADOW[group], name: `life:${group}:${short(pair[0])}+${short(pair[1])}:${primName}`, color: true });
      this.sets.set(key, s);
      this.list.push(s);
    }
    return { set: s, blend, group, ramp };
  }
  begin() {
    for (const s of this.list) s.begin();
  }
  end() {
    for (const s of this.list) s.end();
  }
}

// ---------------------------------------------------------------------------------------------
// conditions: the island's hour, weather and season gates, plus the mountain's own

export class Conditions extends HomeConditions {
  update(dt) {
    super.update(dt);
    const env = this.env;
    const w = env.weights;
    /** the blizzard (storm weather), 0..1 eased */
    this.blizzard = env.stormy ?? w.storm;
    /** the Heavy blizzard's share of it (env.heavy), 0..1 */
    this.heavy = env.heavy ?? 0;
    /** falling snow of any kind (snowfall, sleet, blizzard), 0..1 */
    this.snowy = clamp(w.snow + w.rain + (env.stormy ?? w.storm));
    this.windX = env.wind.x;
    this.windZ = env.wind.y;
    this.windK = env.windStrength;
    /** the golden hour into dusk, when the yeti wakes and the leopard pads */
    this.dusk = this.between(17.2, 20.6);
    /** the yeti is up from dusk to the small hours of the morning */
    this.yetiAwake = !this.between(6.4, 17.4);
    this.cold = env.seasonIndex === 3 || env.snowCover > 0.3;
  }
}

// ---------------------------------------------------------------------------------------------
// puffs: breath in the cold and snow kicked up by feet and hooves (one lit particle set for the whole module)

const BREATH = [lin('#c3cad5'), lin('#d4d9e1')];
const SIGH = [lin('#e6eaf0'), lin('#f2f4f7'), lin('#d3d9e2')];
const SNOWP = [lin('#c9d0db'), lin('#dde2e9'), lin('#b2bccb')];
export class Puffs {
  constructor(scene, cap = 420) {
    this.p = new Particles({ capacity: cap, lit: 1, name: 'life:puffs' });
    scene.add(this.p.points);
    this.r = 0x2f6b9a1;
  }
  rand() {
    // a small xorshift: puffs are only looks, they never feed back into the creatures' choices
    let x = this.r;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.r = x >>> 0;
    return this.r / 4294967296;
  }
  rnd(a, b) {
    return a + (b - a) * this.rand();
  }
  /** a breath puff from (x, y, z), blown along (vx, vz); k scales its size (a yeti's is big) */
  breath(x, y, z, vx = 0, vz = 0, k = 1, wind = null) {
    const n = k > 1.4 ? 4 : k > 0.9 ? 3 : 2;
    const wx = wind ? wind[0] * 0.5 : 0, wz = wind ? wind[1] * 0.5 : 0;
    for (let i = 0; i < n; i++) {
      this.p.emit({ x: x + this.rnd(-0.04, 0.04) * k, y: y + this.rnd(-0.03, 0.03) * k, z: z + this.rnd(-0.04, 0.04) * k, vx: vx * (0.6 + 0.5 * this.rand()) + wx + this.rnd(-0.08, 0.08), vy: this.rnd(0.06, 0.2), vz: vz * (0.6 + 0.5 * this.rand()) + wz + this.rnd(-0.08, 0.08), gravity: -0.05, drag: 1.6, life: this.rnd(0.7, 1.3) * Math.min(1.6, k), size: k > 1.3 && i === 0 ? 2 : 1, color: BREATH[i & 1] });
    }
  }
  /**
   * a long sighing breath (the yeti asleep, look round 2): a bigger, paler cloud than a breath, its puffs sized by the
   * zoom (px, 1 at play zoom to 4 close up) so it reads at shot 5's ppu 40 to 56, rolling out and up slowly
   */
  sigh(x, y, z, vx = 0, vz = 0, ppu = 13, wind = null) {
    const px = Math.max(1, Math.min(4, Math.round(ppu * 0.06)));
    const wx = wind ? wind[0] * 0.4 : 0, wz = wind ? wind[1] * 0.4 : 0;
    for (let i = 0; i < 9; i++) {
      const a = i / 9;
      this.p.emit({
        x: x + this.rnd(-0.05, 0.05), y: y + this.rnd(-0.04, 0.04), z: z + this.rnd(-0.05, 0.05),
        vx: vx * (0.5 + 0.8 * a) + wx + this.rnd(-0.07, 0.07), vy: this.rnd(0.04, 0.16), vz: vz * (0.5 + 0.8 * a) + wz + this.rnd(-0.07, 0.07),
        gravity: -0.06, drag: 1.3, life: this.rnd(1.1, 1.9), size: i < 3 ? px + 1 : px, color: SIGH[i % 3],
      });
    }
  }
  /** snow kicked up at a footfall (n puffs, spread metres) */
  snow(x, y, z, n = 2, spread = 0.1, up = 0.6) {
    for (let i = 0; i < n; i++) {
      this.p.emit({ x: x + this.rnd(-spread, spread), y: y + 0.04, z: z + this.rnd(-spread, spread), vx: this.rnd(-0.4, 0.4), vy: this.rnd(0.3, 0.7) * up, vz: this.rnd(-0.4, 0.4), gravity: 1.6, drag: 2.4, life: this.rnd(0.35, 0.7), size: 1, color: SNOWP[i % 3] });
    }
  }
  update(dt) {
    this.p.update(dt);
  }
}

// ---------------------------------------------------------------------------------------------
// footprints (terrain-prints.js owns them: world.prints.stamp, when it exists) and the snow at a foot

export function stamp(K, x, z, ry, kind, side = 0, scale = 1) {
  const pr = K.world.prints;
  if (!pr || typeof pr.stamp !== 'function') return;
  try {
    pr.stamp({ x, z, ry, kind, side, scale });
  } catch (e) {
    if (!K.printsWarned) console.warn('[life] world.prints.stamp threw:', e);
    K.printsWarned = true;
  }
}
/** is there soft snow at (x, z) to kick up (not stone, ice, wood or water) */
export function snowAt(K, x, z) {
  const s = K.world.surfaceAt ? K.world.surfaceAt(x, z) : 'snow';
  return s === 'snow' || s === 'packed' || s === 'grass';
}

// ---------------------------------------------------------------------------------------------
// moving ground pools (engine/ground.js) for the skinned creatures (the yeti, the leopard, the cat)

export function movingPool(ctx, rx, rz, o = {}) {
  const ground = groundFor(ctx);
  const p = ground.add({ x: 0, z: 0, rx, rz, strength: 0, lean: o.lean ?? 0.12, solid: o.solid ?? 0, depth: o.depth ?? 1 });
  return p;
}

// ---------------------------------------------------------------------------------------------
// the player: the mountaineer (ctx.controls.player or world.actor), its speed, and the lamp

export class PlayerWatch {
  constructor(K) {
    this.K = K;
    this.pos = new THREE.Vector3();
    this.last = new THREE.Vector3();
    this.has = false;
    this.speed = 0;
    this.still = 0; // seconds standing still
    this.raised = false; // the lamp held up (world 'lamp' { raised })
    this.raisedT = 0;
    this.lowT = 99; // seconds since the lamp came down
    K.world.on((type, data) => {
      if (type === 'lamp') this.raised = !!(data && data.raised);
    });
  }
  actor() {
    const K = this.K;
    const a = K.world.actor || K.ctx.controls?.player || null;
    return a && a.pos ? a : null;
  }
  update(dt) {
    const a = this.actor();
    if (!a) {
      this.has = false;
      this.speed = 0;
      this.still = 0;
      return;
    }
    const p = a.pos;
    if (!this.has) {
      this.last.set(p.x, p.y ?? 0, p.z);
      this.has = true;
    }
    const d = Math.hypot(p.x - this.last.x, p.z - this.last.z);
    const sp = d / Math.max(dt, 1e-4);
    this.speed += (sp - this.speed) * Math.min(1, dt * 8);
    this.last.set(p.x, p.y ?? 0, p.z);
    this.pos.set(p.x, p.y ?? this.K.world.heightAt(p.x, p.z), p.z);
    // the lamp: the event, or a flag on the actor if the hero carries one
    const lamp = a.lamp && typeof a.lamp.raised === 'boolean' ? a.lamp.raised : a.lampRaised;
    if (typeof lamp === 'boolean') this.raised = lamp;
    if (this.raised) {
      this.raisedT += dt;
      this.lowT = 0;
    } else {
      this.raisedT = 0;
      this.lowT += dt;
    }
    this.still = this.speed < 0.12 ? this.still + dt : 0;
  }
  dist(x, z) {
    return this.has ? Math.hypot(this.pos.x - x, this.pos.z - z) : Infinity;
  }
}

/** is (x, z) roughly in the camera's view (cheap test so far-off creatures idle) */
export function inView(rig, x, z, margin = 8) {
  const r = (900 / Math.max(2, rig.ppu)) * 0.5 + margin; // half the view's width in metres at 1600 css px, plus margin
  return Math.abs(x - rig.target.x) < r * 1.2 && Math.abs(z - rig.target.z) < r * 1.2;
}

/**
 * Is a spot hidden behind a tree from the default camera (az 45, 30 degrees up)? Trees from the flora module
 * ({ x, y, z, top, r }: a cone from r at the base to nothing at the top). Creatures prefer spots you can see.
 */
export function makeTreeView(K) {
  const trees = Array.isArray(K.modules.flora?.trees) ? K.modules.flora.trees.filter((t) => Number.isFinite(t.x) && Number.isFinite(t.top)) : [];
  const v = [Math.SQRT1_2 * Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), Math.SQRT1_2 * Math.cos(Math.PI / 6)];
  const vh = Math.hypot(v[0], v[2]);
  return {
    trees,
    hidden(x, y, z, h = 0.3) {
      const qy = y + h;
      for (const t of trees) {
        const dx = t.x - x, dz = t.z - z;
        // only trees on the camera's side, within reach of the ray
        const along = (dx * v[0] + dz * v[2]) / vh; // horizontal distance along the view
        if (along <= 0 || along > 30) continue;
        const across = Math.abs(dx * v[2] - dz * v[0]) / vh;
        if (across > (t.r || 1.5)) continue;
        const ry = qy + (along / vh) * v[1]; // the ray's height over the tree
        const ty = t.y ?? 0;
        if (ry < ty || ry > t.top) continue;
        const rr = (t.r || 1.5) * (1 - (ry - ty) / Math.max(0.5, t.top - ty)) * 0.95;
        if (across < rr) return true;
      }
      return false;
    },
  };
}

/** follow a polyline of [x, z] points at a speed: returns the point and heading at arc length s */
export class Track {
  constructor(pts, closed = false) {
    this.pts = pts.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1] } : { x: p.x, z: p.z }));
    if (closed && this.pts.length > 1) this.pts.push({ ...this.pts[0] });
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(this.pts[i].x - this.pts[i - 1].x, this.pts[i].z - this.pts[i - 1].z));
    this.len = this.cum[this.cum.length - 1];
    this.closed = closed;
  }
  at(s, out = {}) {
    if (this.pts.length === 1) {
      out.x = this.pts[0].x;
      out.z = this.pts[0].z;
      out.h = 0;
      return out;
    }
    s = this.closed ? ((s % this.len) + this.len) % this.len : clamp(s, 0, this.len);
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const a = this.pts[i - 1], b = this.pts[i];
    const seg = this.cum[i] - this.cum[i - 1] || 1;
    const t = (s - this.cum[i - 1]) / seg;
    out.x = lerp(a.x, b.x, t);
    out.z = lerp(a.z, b.z, t);
    out.h = headingTo(b.x - a.x, b.z - a.z);
    return out;
  }
  /** arc length of the point on the track nearest (x, z); with s0 and win, only within win metres of s0 */
  nearest(x, z, s0 = null, win = 0, ahead = null) {
    let best = 0, bd = Infinity;
    if (s0 !== null && this.closed) s0 = ((s0 % this.len) + this.len) % this.len;
    for (let i = 1; i < this.pts.length; i++) {
      if (s0 !== null && (this.cum[i] < s0 - win || this.cum[i - 1] > s0 + (ahead ?? win))) continue;
      const a = this.pts[i - 1], b = this.pts[i];
      const vx = b.x - a.x, vz = b.z - a.z, l2 = vx * vx + vz * vz || 1;
      const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / l2);
      const px = a.x + vx * t, pz = a.z + vz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bd) {
        bd = d;
        best = this.cum[i - 1] + t * Math.sqrt(l2);
      }
    }
    return best;
  }
}

export { U, makeMaterial, makeVaryingMaterial };
