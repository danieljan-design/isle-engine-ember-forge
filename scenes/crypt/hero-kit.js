import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { makeMaterial, makeVaryingMaterial } from '../../engine/material.js';
import { defineRamp } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { groundFor } from '../../engine/ground.js';

// Crypt hero kit: everything the three heroes (skeleton, wizard, knight) share. Adapted from the island's
// character code (scenes/homestead/characters-rig.js, -actor.js, -farmer.js), copied here so the island can
// keep changing without moving the crypt. How-to for builders: docs/crypt/HERO-KIT.md.
//
// A hero is a CPU-skinned rig of primitives: parts are modelled in the bind pose (character space: feet at
// y = 0, facing +z, the hero's left hand on +x) and tied to bones; every frame the bones are posed and the
// vertices skinned into one mesh per material, so the hero gets the engine's ramps, dither, light, shadows
// and outlines like the rest of the world. makeHero() wraps a rig into the hero interface index.js drives:
//
//   hero = {
//     kind, label, group, rig, bones, mover, state,
//     pos,                    // THREE.Vector3, the feet in the world (live)
//     facing,                 // yaw in radians, forward = (sin, 0, cos); settable
//     size,                   // { height, radius, focus } in metres (focus: camera height over the feet)
//     lights, light(name),    // the hero's own engine lights (candle, moth, lantern), named
//     setLight(name, on),     // switch one of them (light.on is rewritten every frame; this sets light.wanted)
//     nightSight,             // 0..1: while played, the crypt's darks lift (the skeleton's 1); settable
//     update(dt),             // simulation step (movement, gait, idle life, actions, effects)
//     draw(),                 // once per drawn frame: pose, skin, snap to the art-pixel grid, lights, pool
//     setAction(name, opts),  // 'idle' | 'walk' | 'run' (in place) | 'interact' | 'signature' | 'second' | any action
//     key(name, down, target) // E ('interact'), Space ('signature'), Q ('second') pressed or released
//     input(x, z, run),       // wanted ground direction (world, length 0..1) and Shift
//     pick(), lightIt(l),     // what E would use (for the prompt), and lighting a wick or a fire its own way
//     camAt(),                // a point the follow camera should watch instead of the feet, or null
//     pose(name, phase),      // freeze in a pose for tests: 'idle' | 'walk' | 'run' | an action, phase 0..1
//     release(),              // back to live play after pose()
//     place(x, z, yaw), face(x, z), lookAt(point | null), setActive(on), show(on), headPos(out)
//   }
//
// Keys (DESIGN.md section 6): 1 2 3 skeleton, wizard, knight; 4 free camera; Tab next; E interact; Space the
// signature move; Q the second action (the light trick); G calls the other two. index.js routes them.
// World events: 'step' { kind, surface, x, z, run, side } on every footfall, 'land' { kind, x, z } after a fall,
// 'hero' { kind, action, phase: 'start' | 'end' } when an action starts or ends.

export const TAU = Math.PI * 2;
// How fast everyone moves: every hero's walk and run speed is multiplied by PACE.k (Daniel, Nov 12: twice as fast).
// The speeds written in the hero files stay the design's own, at pace 1. The legs do not spin twice as fast: the
// stride grows by the root of the pace and the step rate by the same, and the gait (walk or run pose, the robe's
// and plume's lag) is judged at pace 1. ?pace=1 or __crypt.pace(1) gives the old speed: the promo captures and the
// stills tool ask for it, so everything recorded before the change still comes out the same.
export const PACE = { k: 2 };
export const DEG = Math.PI / 180;
export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const wrapAngle = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

/** envelope of an action at its time a.t: eases in over inT seconds and out over the last outT seconds */
export function envelope(a, inT = 0.25, outT = 0.3) {
  return sstep(0, inT, a.t) * (1 - sstep(a.dur - outT, a.dur, a.t));
}

/** smooth keyframes: keys(t, [t0, v0, t1, v1, ...]) eases between keys (smoothstep) and holds the ends */
export function keys(t, kv) {
  const n = kv.length;
  if (t <= kv[0]) return kv[1];
  for (let i = 0; i + 2 < n; i += 2) {
    const t0 = kv[i], t1 = kv[i + 2];
    if (t <= t1) {
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      return kv[i + 1] + (kv[i + 3] - kv[i + 1]) * u * u * (3 - 2 * u);
    }
  }
  return kv[n - 1];
}

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _k = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

// ---- pose buffer and skinned rig ---------------------------------------------------------------

/** Pose buffer: 9 numbers per bone (rx ry rz, tx ty tz, sx-1 sy-1 sz-1); everything you add sums up. */
export class Pose {
  constructor(n) {
    this.n = n;
    this.a = new Float32Array(n * 9);
  }
  clear() {
    this.a.fill(0);
    return this;
  }
  /** add a rotation (radians, Euler order of the bone, 'YXZ' by default: x pitches, y turns, z rolls) */
  r(b, x, y, z, w = 1) {
    const o = b * 9;
    this.a[o] += x * w;
    this.a[o + 1] += y * w;
    this.a[o + 2] += z * w;
    return this;
  }
  /** add a translation (bind-space metres) */
  t(b, x, y, z, w = 1) {
    const o = b * 9 + 3;
    this.a[o] += x * w;
    this.a[o + 1] += y * w;
    this.a[o + 2] += z * w;
    return this;
  }
  /** add a scale (1 = none) */
  s(b, x, y, z, w = 1) {
    const o = b * 9 + 6;
    this.a[o] += (x - 1) * w;
    this.a[o + 1] += (y - 1) * w;
    this.a[o + 2] += (z - 1) * w;
    return this;
  }
  /** forget everything added to bone b so far (to override the base pose on one bone) */
  zero(b) {
    this.a.fill(0, b * 9, b * 9 + 9);
    return this;
  }
  /** this += other * w */
  add(other, w = 1) {
    const a = this.a, b = other.a;
    for (let i = 0; i < a.length; i++) a[i] += b[i] * w;
    return this;
  }
  copy(other) {
    this.a.set(other.a);
    return this;
  }
  /** this = this + (other - this) * k */
  lerp(other, k) {
    const a = this.a, b = other.a;
    for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * k;
    return this;
  }
}

export class SkinRig {
  constructor(name) {
    this.name = name;
    this.bones = [];
    this.index = {};
    this.parts = [];
    this.tagIds = { always: 0 };
    this.tagVis = new Uint8Array(32).fill(1);
    this.group = new THREE.Group();
    this.group.name = name;
    this.meshes = [];
    this.K = null;
  }

  /**
   * bone(name, parentName | null, x, y, z, order): joint position in the bind pose (character space).
   * order is the Euler order of its rotation ('YXZ' default: yaw outermost; 'XYZ' puts the pitch outermost).
   */
  bone(name, parent, x, y, z, order = 'YXZ') {
    const p = parent == null ? -1 : this.index[parent];
    if (parent != null && p === undefined) throw new Error(`${this.name}: unknown parent bone ${parent}`);
    if (this.index[name] !== undefined) throw new Error(`${this.name}: bone ${name} defined twice`);
    const pb = p >= 0 ? this.bones[p] : null;
    const b = {
      name,
      parent: p,
      bx: x, by: y, bz: z,
      lx: x - (pb ? pb.bx : 0), ly: y - (pb ? pb.by : 0), lz: z - (pb ? pb.bz : 0),
      order,
      m: new THREE.Matrix4(),
    };
    this.index[name] = this.bones.length;
    this.bones.push(b);
    return this.bones.length - 1;
  }

  tag(name) {
    if (!(name in this.tagIds)) {
      if (Object.keys(this.tagIds).length >= 32) throw new Error(`${this.name}: too many tags`);
      this.tagIds[name] = Object.keys(this.tagIds).length;
    }
    return this.tagIds[name];
  }
  hasTag(name) {
    return name in this.tagIds;
  }
  /** show or hide every part added with { tag: name } (hidden parts collapse to their bone) */
  show(name, on) {
    const id = this.tagIds[name];
    if (id) this.tagVis[id] = on ? 1 : 0;
  }
  shown(name) {
    const id = this.tagIds[name];
    return id ? !!this.tagVis[id] : true;
  }

  /**
   * add(geometry, material, bone, { tag, light, blend, bone2, weight })
   * light / blend: number or fn(x, y, z, nx, ny, nz) per vertex (tone shift, and blend towards the material's ramp2).
   * bone2 + weight(x, y, z) -> share of `bone` (the rest goes to bone2), for smooth bends.
   */
  add(geom, material, bone, opts = {}) {
    if (this.K) throw new Error(`${this.name}: add() after build()`);
    const g = geom.index ? geom.toNonIndexed() : geom;
    if (!g.attributes.normal) g.computeVertexNormals();
    const bi = typeof bone === 'string' ? this.index[bone] : bone;
    if (bi === undefined) throw new Error(`${this.name}: unknown bone ${bone}`);
    const b2 = opts.bone2 === undefined ? -1 : typeof opts.bone2 === 'string' ? this.index[opts.bone2] : opts.bone2;
    if (b2 === undefined) throw new Error(`${this.name}: unknown bone ${opts.bone2}`);
    this.parts.push({ g, material, bone: bi, bone2: b2, weight: opts.weight, light: opts.light ?? 0, blend: opts.blend ?? 0, tagId: opts.tag ? this.tag(opts.tag) : 0 });
    return this;
  }

  /** merge the parts into one dynamic mesh per material (makeHero calls this if you didn't) */
  build({ center = [0, 0.8, 0], radius = 1.6, castShadow = true } = {}) {
    const byMat = new Map();
    for (const p of this.parts) {
      if (!byMat.has(p.material)) byMat.set(p.material, []);
      byMat.get(p.material).push(p);
    }
    for (const [mat, list] of byMat) {
      let n = 0;
      for (const p of list) n += p.g.attributes.position.count;
      const bindP = new Float32Array(n * 3);
      const bindN = new Float32Array(n * 3);
      const ba = new Uint8Array(n);
      const bb = new Uint8Array(n);
      const w = new Float32Array(n);
      const tg = new Uint8Array(n);
      const col = new Float32Array(n * 3);
      let o = 0;
      for (const p of list) {
        const pa = p.g.attributes.position;
        const na = p.g.attributes.normal;
        for (let i = 0; i < pa.count; i++, o++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const nx = na.getX(i), ny = na.getY(i), nz = na.getZ(i);
          bindP[o * 3] = x; bindP[o * 3 + 1] = y; bindP[o * 3 + 2] = z;
          bindN[o * 3] = nx; bindN[o * 3 + 1] = ny; bindN[o * 3 + 2] = nz;
          ba[o] = p.bone;
          if (p.bone2 >= 0 && p.weight) {
            w[o] = clamp01(p.weight(x, y, z));
            bb[o] = p.bone2;
          } else {
            w[o] = 1;
            bb[o] = p.bone;
          }
          tg[o] = p.tagId;
          const L = typeof p.light === 'function' ? p.light(x, y, z, nx, ny, nz) : p.light;
          const B = typeof p.blend === 'function' ? p.blend(x, y, z, nx, ny, nz) : p.blend;
          col[o * 3] = 0.5 + L;
          col[o * 3 + 1] = B;
        }
      }
      // The parts are non-indexed (three vertices a triangle), so most vertices are copies of a neighbour's: the same
      // bind position, normal, bones, weight, tag and tone. The mesh is indexed over the distinct ones, so each is
      // skinned once a frame and a quarter of the data goes to the GPU (look round 1, speed: the three heroes'
      // skinning was about 0.5 ms a frame). Every triangle corner gets the very same numbers as before.
      const seen = new Map();
      const first = [];
      const index = new Uint32Array(n);
      for (let v = 0; v < n; v++) {
        const i = v * 3;
        const key = `${bindP[i]},${bindP[i + 1]},${bindP[i + 2]},${bindN[i]},${bindN[i + 1]},${bindN[i + 2]},${ba[v]},${bb[v]},${w[v]},${tg[v]},${col[i]},${col[i + 1]}`;
        let u = seen.get(key);
        if (u === undefined) {
          u = first.length;
          seen.set(key, u);
          first.push(v);
        }
        index[v] = u;
      }
      const un = first.length;
      const pick = (src, size, T) => {
        const out = new T(un * size);
        for (let u = 0; u < un; u++) for (let k = 0; k < size; k++) out[u * size + k] = src[first[u] * size + k];
        return out;
      };
      const uP = pick(bindP, 3, Float32Array), uN = pick(bindN, 3, Float32Array);
      const geo = new THREE.BufferGeometry();
      const pos = new THREE.BufferAttribute(uP.slice(), 3).setUsage(THREE.DynamicDrawUsage);
      const nrm = new THREE.BufferAttribute(uN.slice(), 3).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', pos);
      geo.setAttribute('normal', nrm);
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(un * 2), 2));
      if (mat.vertexColors) geo.setAttribute('color', new THREE.BufferAttribute(pick(col, 3, Float32Array), 3));
      geo.setIndex(new THREE.BufferAttribute(un > 65535 ? index : new Uint16Array(index), 1));
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), radius);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `${this.name}:${mat.userData.isle?.ramp || 'mat'}`;
      if (castShadow) mesh.layers.enable(LAYER_SHADOW);
      this.group.add(mesh);
      // (src: the parts as they were added, a vertex a corner, with `index` from each to its distinct vertex; kept for
      // checks)
      this.meshes.push({ mesh, pos, nrm, bindP: uP, bindN: uN, ba: pick(ba, 1, Uint8Array), bb: pick(bb, 1, Uint8Array), w: pick(w, 1, Float32Array), tg: pick(tg, 1, Uint8Array), n: un, src: { bindP, bindN, ba, bb, w, tg, n, index } });
    }
    this.K = new Float32Array(this.bones.length * 16);
    // identity skin until the first apply()
    for (let i = 0; i < this.bones.length; i++) this.K.set(new THREE.Matrix4().elements, i * 16);
    return this.group;
  }

  /** pose the bones from a Pose and skin every mesh */
  apply(pose) {
    const P = pose.a;
    const K = this.K;
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i];
      const o = i * 9;
      _e.set(P[o], P[o + 1], P[o + 2], b.order);
      _q.setFromEuler(_e);
      _v.set(b.lx + P[o + 3], b.ly + P[o + 4], b.lz + P[o + 5]);
      _s.set(1 + P[o + 6], 1 + P[o + 7], 1 + P[o + 8]);
      b.m.compose(_v, _q, _s);
      if (b.parent >= 0) b.m.premultiply(this.bones[b.parent].m);
      _m.makeTranslation(-b.bx, -b.by, -b.bz);
      _k.multiplyMatrices(b.m, _m);
      K.set(_k.elements, i * 16);
    }
    for (const s of this.meshes) this._skin(s);
  }

  _skin(s) {
    const K = this.K, P = s.pos.array, N = s.nrm.array, BP = s.bindP, BN = s.bindN;
    const ba = s.ba, bb = s.bb, W = s.w, tg = s.tg, vis = this.tagVis;
    for (let v = 0, i = 0; v < s.n; v++, i += 3) {
      const a = ba[v] * 16;
      if (!vis[tg[v]]) {
        // hidden parts collapse to their bone (degenerate triangles draw nothing)
        P[i] = K[a + 12]; P[i + 1] = K[a + 13]; P[i + 2] = K[a + 14];
        N[i] = 0; N[i + 1] = 1; N[i + 2] = 0;
        continue;
      }
      const x = BP[i], y = BP[i + 1], z = BP[i + 2];
      const nx = BN[i], ny = BN[i + 1], nz = BN[i + 2];
      let px = K[a] * x + K[a + 4] * y + K[a + 8] * z + K[a + 12];
      let py = K[a + 1] * x + K[a + 5] * y + K[a + 9] * z + K[a + 13];
      let pz = K[a + 2] * x + K[a + 6] * y + K[a + 10] * z + K[a + 14];
      let qx = K[a] * nx + K[a + 4] * ny + K[a + 8] * nz;
      let qy = K[a + 1] * nx + K[a + 5] * ny + K[a + 9] * nz;
      let qz = K[a + 2] * nx + K[a + 6] * ny + K[a + 10] * nz;
      const w = W[v];
      if (w < 0.999) {
        const b = bb[v] * 16;
        const u = 1 - w;
        px = px * w + (K[b] * x + K[b + 4] * y + K[b + 8] * z + K[b + 12]) * u;
        py = py * w + (K[b + 1] * x + K[b + 5] * y + K[b + 9] * z + K[b + 13]) * u;
        pz = pz * w + (K[b + 2] * x + K[b + 6] * y + K[b + 10] * z + K[b + 14]) * u;
        qx = qx * w + (K[b] * nx + K[b + 4] * ny + K[b + 8] * nz) * u;
        qy = qy * w + (K[b + 1] * nx + K[b + 5] * ny + K[b + 9] * nz) * u;
        qz = qz * w + (K[b + 2] * nx + K[b + 6] * ny + K[b + 10] * nz) * u;
      }
      const l = 1 / (Math.sqrt(qx * qx + qy * qy + qz * qz) || 1);
      P[i] = px; P[i + 1] = py; P[i + 2] = pz;
      N[i] = qx * l; N[i + 1] = qy * l; N[i + 2] = qz * l;
    }
    s.pos.needsUpdate = true;
    s.nrm.needsUpdate = true;
  }

  /** bind-space point (x, y, z) carried by bone b after posing -> out (character space, before the group transform) */
  pointOn(b, x, y, z, out) {
    const K = this.K, a = b * 16;
    return out.set(
      K[a] * x + K[a + 4] * y + K[a + 8] * z + K[a + 12],
      K[a + 1] * x + K[a + 5] * y + K[a + 9] * z + K[a + 13],
      K[a + 2] * x + K[a + 6] * y + K[a + 10] * z + K[a + 14],
    );
  }
  /** the same point in the world (after draw() placed the group) */
  worldPoint(b, x, y, z, out) {
    return this.pointOn(b, x, y, z, out).applyMatrix4(this.group.matrixWorld);
  }
}

// ---- pixel snapping ------------------------------------------------------------------------------

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();

/**
 * Snap a world position to the camera's art-pixel grid, so a hero rasterises the same way while it walks
 * (no crawling pixels on its body). Same maths as CameraRig.apply.
 */
export function snapToPixels(rig, p, out) {
  const a = (rig.azimuth * Math.PI) / 180;
  const e = (rig.elevation * Math.PI) / 180;
  _fwd.set(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
  _right.crossVectors(_fwd, UP).normalize();
  _up.crossVectors(_right, _fwd).normalize();
  const texel = 1 / rig.ppu;
  const tx = p.dot(_right) / texel;
  const ty = p.dot(_up) / texel;
  return out
    .copy(p)
    .addScaledVector(_right, (Math.round(tx) - tx) * texel)
    .addScaledVector(_up, (Math.round(ty) - ty) * texel);
}

// ---- modelling helpers (bind space, metres) ----------------------------------------------------------

const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

/** ellipsoid with radii (rx, ry, rz) at (x, y, z); axis 'z' or 'x' puts the poles on that axis */
export function ellipsoid(rx, ry, rz, x, y, z, ws = 10, hs = 8, axis = 'y') {
  const g = new THREE.SphereGeometry(1, ws, hs);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

/** capsule from a to b ([x, y, z]) with radius r */
export function capsule(a, b, r, rs = 7, cs = 2) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = Math.max(1e-4, A.distanceTo(B));
  const g = new THREE.CapsuleGeometry(r, len, cs, rs);
  _dir.subVectors(B, A).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, _dir));
  _mid.addVectors(A, B).multiplyScalar(0.5);
  g.translate(_mid.x, _mid.y, _mid.z);
  return g;
}

/** cylinder (or cone) from a (radius ra) to b (radius rb) */
export function cylinder(a, b, ra, rb, seg = 8, open = false) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = Math.max(1e-4, A.distanceTo(B));
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1, open);
  _dir.subVectors(B, A).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, _dir));
  _mid.addVectors(A, B).multiplyScalar(0.5);
  g.translate(_mid.x, _mid.y, _mid.z);
  return g;
}

/** box of size (w, h, d) centred at (x, y, z), turned (rx, ry, rz) */
export function cube(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
  g.translate(x, y, z);
  return g;
}

/** lathe round the y axis from [[radius, y], ...]; zs squashes the depth (z) */
export function lathe(points, seg = 12, zs = 1, phiStart = 0, phiLen = TAU) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), seg, phiStart, phiLen);
  if (zs !== 1) g.scale(1, 1, zs);
  return g;
}

/** ring (torus) of radius R and tube r at (x, y, z), lying flat (axis y) unless turned */
export function ring(R, r, x, y, z, rx = Math.PI / 2, ry = 0, seg = 12, tubeSeg = 4) {
  const g = new THREE.TorusGeometry(R, r, tubeSeg, seg);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')));
  g.translate(x, y, z);
  return g;
}

/** tube through points ([x, y, z], ...) with radius r or r(t), closed with round caps */
export function tubeThrough(points, r, seg = 6, steps = 0) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const n = steps || Math.max(4, points.length * 4);
  const g = new THREE.TubeGeometry(curve, n, 1, seg, false);
  const p = g.attributes.position;
  const c = new THREE.Vector3();
  const per = seg + 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    curve.getPointAt(t, c);
    const k = typeof r === 'function' ? r(t) : r;
    for (let j = 0; j < per; j++) {
      const idx = i * per + j;
      p.setXYZ(idx, c.x + (p.getX(idx) - c.x) * k, c.y + (p.getY(idx) - c.y) * k, c.z + (p.getZ(idx) - c.z) * k);
    }
  }
  g.computeVertexNormals();
  const parts = [g.toNonIndexed()];
  for (const t of [0, 1]) {
    curve.getPointAt(t, c);
    const k = typeof r === 'function' ? r(t) : r;
    parts.push(new THREE.SphereGeometry(Math.max(1e-4, k), seg, 4).translate(c.x, c.y, c.z).toNonIndexed());
  }
  return mergeGeometries(parts, false);
}

/** squash the bottom of a geometry flat at y = floor */
export function flatBottom(g, floor) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < floor) p.setY(i, floor);
  g.computeVertexNormals();
  return g;
}

/** move every vertex with fn(v: Vector3) -> void (bends, bulges, flares), then fix the normals */
export function warp(g, fn) {
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// ---- materials ---------------------------------------------------------------------------------------

/**
 * The island farmer's light rules (scenes/homestead/characters-farmer.js CHAR_MAT): crisp bands, little grain,
 * no snow, outline 1. DESIGN.md section 6 builds every hero on these.
 */
export const CHAR_MAT = { grain: 0.1, mottle: 0, ditherW: 0.12, sunK: 0.5, skyK: 0.24, wrap: 0.25, lift: 0.03, snow: 0, wet: 0.5, outline: 1 };

/**
 * What heroMat() uses: CHAR_MAT with a touch more lift (0.05) and lamp response (lampK 1.1), so a hero still reads
 * on dark stone at ppu 12-15 and catches the torchlight a little more than the walls do.
 */
export const HERO_MAT = { ...CHAR_MAT, lift: 0.05, lampK: 1.1 };

/**
 * A hero material: a ramp pair (ramp, ramp2). Each part picks its ramp per vertex with `blend` (0 = ramp,
 * 1 = ramp2) and shifts its tone with `light` (R.add opts), so one material covers two colours of a hero.
 * Materials with the same options are shared by the engine.
 */
export function heroMat(ramp, ramp2 = null, opts = {}) {
  return makeVaryingMaterial({ ramp, ramp2: ramp2 || ramp, ...HERO_MAT, ...opts });
}

/**
 * Something that glows by itself (eyes, a moth, a lantern's glass, a flame): `emissive` is linear RGB added on
 * top of the ramp colour (it can go past 1), `glow` feeds the bloom rings. Always on (the crypt holds the lamps
 * at 1), whatever the hour above. Materials are shared by options: to dim one hero's glass at run time (a
 * shutter), pass { owner: 'knight' } (any key no one else uses) so the material is yours alone, then change
 * mat.uniforms.uEmissive.value.
 */
export function glowMat(ramp, emissive = [1.6, 0.9, 0.35], glow = 1.2, opts = {}) {
  return makeMaterial({ ramp, grain: 0.05, mottle: 0, speckle: 0, ditherW: 0.12, sunK: 0.3, skyK: 0.2, emissive, emissiveDay: 1, emissiveNight: 0, glow, outline: 0.35, snow: 0, wet: 0, ...opts });
}

// Hero ramps are named crypt.hero.<hero>.<part> (DESIGN.md section 6: crypt.hero.*): each hero defines its own
// (crypt.hero.skeleton.bone, crypt.hero.wizard.robe, crypt.hero.knight.steel...) and never redefines another's.
// The kit owns these shared ones (crypt.hero.kit.*): use them by name (KIT_RAMPS), don't redefine them.
export const KIT_RAMPS = {
  skin: 'crypt.hero.kit.skin', // the farmer's faces: #3b2322 #6a3c31 #985e47 #c0835c #dca57a #eec497
  blush: 'crypt.hero.kit.blush', // cheeks (the knight's #c86c5e)
  boot: 'crypt.hero.kit.boot', // the farmer's boots (the wizard's slippers)
  iron: 'crypt.hero.kit.iron', // the farmer's iron (lantern frames)
  ink: 'crypt.hero.kit.ink', // eyes, sockets, gaps (#1c1a1e)
  glass: 'crypt.hero.kit.glass', // warm lantern glass (with glowMat)
};
defineRamp(KIT_RAMPS.skin, ['#3b2322', '#6a3c31', '#985e47', '#c0835c', '#dca57a', '#eec497']);
defineRamp(KIT_RAMPS.blush, ['#6e3436', '#a4524e', '#c86c5e', '#de8a72']);
defineRamp(KIT_RAMPS.boot, ['#150e12', '#251719', '#3a2621', '#53392b', '#6c4c37']);
defineRamp(KIT_RAMPS.iron, ['#121319', '#1e2028', '#2e3039', '#454753', '#5e606b']);
defineRamp(KIT_RAMPS.ink, ['#141216', '#1c1a1e', '#252228', '#2f2b31']);
defineRamp(KIT_RAMPS.glass, ['#7a5a1e', '#b8892a', '#e8bd3e', '#fbe27a']);
// the mannequin's own
defineRamp('crypt.hero.mannequin.wood', ['#2b1f1c', '#4c3528', '#73523a', '#9a7752', '#bf9b6f', '#dbbd8f']);
defineRamp('crypt.hero.mannequin.walnut', ['#1a1312', '#2b1e1a', '#412d25', '#5a3f30', '#76553f']);

// ---- a standard body ---------------------------------------------------------------------------------

/** Proportions of the standard chibi body (the island farmer's, about 1.4 m before scale): joint heights in metres */
export const BODY = {
  hipY: 0.5, hipX: 0.085, chestY: 0.62, neckY: 0.93, headY: 1.15, headTop: 1.36,
  shoulderX: 0.2, shoulderY: 0.878, elbowY: 0.712, wristY: 0.565,
  kneeY: 0.275, ankleY: 0.085,
};

/**
 * A SkinRig with the standard bones the kit's gait and gestures drive:
 *   hips (root) > chest > head
 *   chest > armL > foreL > handL,  chest > armR > foreR > handR
 *   hips > thighL > shinL > footL,  hips > thighR > shinR > footR
 * L is the hero's left (+x). Pass your own proportions in d (any of BODY's keys); add your own bones after
 * (a jaw on head, a cape on chest, a staff on handR, a plume on head...).
 */
export function humanoid(name, d = {}) {
  const D = { ...BODY, ...d };
  const R = new SkinRig(name);
  R.dims = D;
  R.bone('hips', null, 0, D.hipY, 0);
  R.bone('chest', 'hips', 0, D.chestY, 0);
  R.bone('head', 'chest', 0, D.neckY, 0);
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    R.bone('arm' + s, 'chest', side * D.shoulderX, D.shoulderY, 0);
    R.bone('fore' + s, 'arm' + s, side * D.shoulderX * 1.055, D.elbowY, 0);
    R.bone('hand' + s, 'fore' + s, side * D.shoulderX * 1.08, D.wristY, 0.005);
  }
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    R.bone('thigh' + s, 'hips', side * D.hipX, D.hipY - 0.03, 0);
    R.bone('shin' + s, 'thigh' + s, side * D.hipX, D.kneeY, 0);
    R.bone('foot' + s, 'shin' + s, side * D.hipX, D.ankleY, 0);
  }
  return R;
}

// ---- locomotion: eased velocity, collision, feet on the floor --------------------------------------------

const GRAVITY = 14;
const RAIL_SNAP = [0.03, -0.03, 0.06, -0.06, 0.09, -0.09, 0.12, -0.12];
const STONE_REACH = 0.36;

/** is (x, z) within m metres of the world collider c (a circle { x, z, r } or a box { x, z, hw, hd, ry })? */
export function insideCollider(c, x, z, m) {
  if (c.r !== undefined) return Math.hypot(x - c.x, z - c.z) < c.r + m;
  const cs = Math.cos(-(c.ry || 0));
  const sn = Math.sin(-(c.ry || 0));
  const lx = (x - c.x) * cs - (z - c.z) * sn;
  const lz = (x - c.x) * sn + (z - c.z) * cs;
  return Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m;
}

/**
 * The island's Mover (characters-actor.js), unchanged in behaviour: eased velocity from an input direction,
 * collision through world.move(), feet on world.standHeight(), steps up and down, falls off edges, wading
 * (when the scene's layout knows water), and planned jump arcs. ctx.layout is optional here.
 */
export class Mover {
  constructor(ctx, opts = {}) {
    this.world = ctx.world;
    this.L = ctx.layout || null;
    Object.assign(this, {
      kind: 'hero',
      radius: 0.24,
      walk: 1.55,
      run: 3.3,
      accel: 9,
      turnRate: 11,
      maxStep: 0.5,
      maxWade: 0.4,
      wadeSlow: 1.4,
    }, opts);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.y = 0;
    this.vy = 0;
    this.facing = 0;
    this.turnVel = 0;
    this.speed = 0;
    this.input = new THREE.Vector2();
    this.running = false;
    this.wade = 0;
    this.raised = false;
    this.air = null;
    this.airT = 0;
    this.lastLand = -1;
    this.events = [];
    this.frozen = 0;
    this.perches = [];
    this.rails = [];
    this.faceGoal = null;
    this.stones = [];
    this._out = { x: 0, z: 0 };
  }

  _tooDeep(x, z, h) {
    const lev = this.L?.waterLevelAt?.(x, z);
    if (lev === null || lev === undefined) return false;
    if (lev - h > this.maxWade) return true;
    if (!this.stones.length || !this.L.waterDepthAt || this.L.waterDepthAt(x, z) <= this.maxWade) return false;
    let crossing = false;
    for (const st of this.stones) {
      const d = Math.hypot(st.x - x, st.z - z);
      if (d < STONE_REACH) return false;
      if (d < 1.4) crossing = true;
    }
    return crossing;
  }

  place(x, z, yaw = this.facing) {
    this.pos.set(x, 0, z);
    this.y = this.world.standHeight(x, z);
    this.pos.y = this.y;
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.speed = 0;
    this.facing = yaw;
    this.air = null;
    this.faceGoal = null;
    this._updateWater();
  }

  get grounded() {
    return !this.air;
  }

  _updateWater() {
    const w = this.world;
    const x = this.pos.x, z = this.pos.z;
    const on = w.onSurface(x, z);
    this.raised = on && this.y > w.heightAt(x, z) + 0.12;
    this.wade = this.raised || on || !this.L?.waterDepthAt ? 0 : Math.max(0, this.L.waterDepthAt(x, z));
  }

  _collide(x, z, nx, nz) {
    const w = this.world;
    let off = null;
    for (const c of w.colliders) {
      if (c.enabled === false) continue;
      if (insideCollider(c, x, z, -0.01) || (c.top !== undefined && this.y > c.top - 0.1)) (off ||= []).push(c);
    }
    let prev = null;
    if (off) {
      prev = off.map((c) => c.enabled);
      for (const c of off) c.enabled = false;
    }
    let r;
    try {
      r = w.move(x, z, nx, nz, this.radius, this._out);
    } finally {
      if (off) off.forEach((c, i) => (prev[i] === undefined ? delete c.enabled : (c.enabled = prev[i])));
    }
    const ok = (px, pz) => {
      const h = w.standHeight(px, pz, this.y);
      if (h > this.y + this.maxStep) return false;
      return !this._tooDeep(px, pz, h);
    };
    if (!ok(r.x, r.z)) {
      if (ok(r.x, z)) r.z = z;
      else if (ok(x, r.z)) r.x = x;
      else {
        r.x = x;
        r.z = z;
      }
    }
    if (this.rails.length && !this.air && this._onRail(x, z) && !this._onRail(r.x, r.z)) {
      const mx = r.x - x, mz = r.z - z, ml = Math.hypot(mx, mz);
      if (ml > 1e-6) {
        for (const sd of RAIL_SNAP) {
          const qx = r.x - (mz / ml) * sd, qz = r.z + (mx / ml) * sd;
          if (this._onRail(qx, qz)) {
            r.x = qx;
            r.z = qz;
            return r;
          }
        }
      }
    }
    return r;
  }

  _onRail(x, z) {
    for (const f of this.rails) {
      const h = f(x, z);
      if (h !== null && h !== undefined && Math.abs(h - this.y) < 0.3) return true;
    }
    return false;
  }

  landingOk(x, z, ignore = null) {
    const w = this.world;
    if (!w.onSurface(x, z) && !w.walkable(x, z)) return false;
    if (this._tooDeep(x, z, w.standHeight(x, z))) return false;
    for (const c of w.colliders) {
      if (c.enabled === false || (ignore && ignore.includes(c))) continue;
      if (insideCollider(c, x, z, this.radius * 0.8)) return false;
    }
    return true;
  }

  _perchAt(x, z, y0, maxUp) {
    for (const f of this.perches) {
      const h = f(x, z);
      if (h !== null && h !== undefined && h <= y0 + maxUp && h > this.world.heightAt(x, z) + 0.1) return h;
    }
    return null;
  }

  /** plan a jump in direction (dx, dz) up to `reach` metres (onto low things, perches, or as far as free floor goes) */
  planJump(dx, dz, reach = 1.2, maxUp = 1.25) {
    const w = this.world;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const x0 = this.pos.x, z0 = this.pos.z, y0 = this.y;
    const under = w.colliders.filter((c) => c.enabled !== false && insideCollider(c, x0, z0, -0.01));
    const free = (x, z) => this._perchAt(x, z, y0, maxUp) !== null || this.landingOk(x, z, under);
    let best = null;
    let lastFree = null;
    for (let d = 0.12; d <= reach + 1e-6; d += 0.04) {
      const x = x0 + dx * d, z = z0 + dz * d;
      if (!free(x, z)) {
        const blockers = w.colliders.filter((c) => c.enabled !== false && !under.includes(c) && insideCollider(c, x, z, this.radius * 0.8));
        for (let e = d + 0.04; e <= Math.min(reach + 0.3, d + 0.7); e += 0.04) {
          const px = x0 + dx * e, pz = z0 + dz * e;
          if (!blockers.some((c) => insideCollider(c, px, pz, 0.02))) continue;
          const h = this._perchAt(px, pz, y0, maxUp);
          if (h === null || Math.abs(h - y0) < 0.06) continue;
          const f = Math.min(e + 0.1, d + 0.75);
          const qh = this._perchAt(x0 + dx * f, z0 + dz * f, y0, maxUp);
          best = qh !== null && Math.abs(qh - h) < 0.05 ? { x: x0 + dx * f, z: z0 + dz * f, y: qh } : { x: px, z: pz, y: h };
          break;
        }
        break;
      }
      const sh = w.standHeight(x, z, y0 + maxUp - 0.6);
      if (w.onSurface(x, z) && sh > y0 + 0.15 && sh <= y0 + maxUp) {
        const e = Math.min(reach, d + 0.08);
        const ex = x0 + dx * e, ez = z0 + dz * e;
        const eh = w.standHeight(ex, ez, y0 + maxUp - 0.6);
        best = Math.abs(eh - sh) < 0.05 && w.onSurface(ex, ez) && free(ex, ez) ? { x: ex, z: ez, y: eh } : { x, z, y: sh };
        break;
      }
      lastFree = { x, z, y: sh };
    }
    if (!best) best = lastFree;
    if (!best) best = { x: x0, z: z0, y: y0 };
    const dist = Math.hypot(best.x - x0, best.z - z0);
    const rise = best.y - y0;
    const H = 0.14 + dist * 0.12 + Math.max(0, rise) * 0.62;
    const T = 0.3 + dist * 0.12 + Math.abs(rise) * 0.16;
    return { x0, z0, y0, x1: best.x, z1: best.z, y1: best.y, H, T, dist, rise };
  }

  jump(plan) {
    this.air = { plan };
    this.airT = 0;
    this.vel.set((plan.x1 - plan.x0) / plan.T, 0, (plan.z1 - plan.z0) / plan.T);
    this.faceGoal = null;
    this.facing = Math.atan2(plan.x1 - plan.x0, plan.z1 - plan.z0) || this.facing;
    this.events.push({ type: 'jump', x: plan.x0, z: plan.z0 });
  }

  update(dt) {
    const w = this.world;
    this.frozen = Math.max(0, this.frozen - dt);
    const x = this.pos.x, z = this.pos.z;

    if (this.air) {
      this.airT += dt;
      const a = this.air;
      if (a.plan) {
        const p = a.plan;
        const s = Math.min(1, this.airT / p.T);
        this.pos.x = p.x0 + (p.x1 - p.x0) * s;
        this.pos.z = p.z0 + (p.z1 - p.z0) * s;
        this.y = p.y0 + (p.y1 - p.y0) * s + 4 * p.H * s * (1 - s);
        this.vy = ((p.y1 - p.y0) + 4 * p.H * (1 - 2 * s)) / p.T;
        if (s >= 1) {
          this.y = w.standHeight(this.pos.x, this.pos.z, p.y1 + 0.05);
          this._land(this.vy);
        }
      } else {
        const nx = x + this.vel.x * dt, nz = z + this.vel.z * dt;
        const r = this._collide(x, z, nx, nz);
        this.pos.x = r.x;
        this.pos.z = r.z;
        this.vy -= GRAVITY * dt;
        this.y += this.vy * dt;
        const floor = w.standHeight(this.pos.x, this.pos.z, this.y + 0.3);
        if (this.y <= floor) {
          this.y = floor;
          this._land(this.vy);
        }
      }
      this.pos.y = this.y;
      this.speed = Math.hypot(this.vel.x, this.vel.z);
      this._updateWater();
      return;
    }

    this._updateWater();
    let max = (this.running ? this.run : this.walk) * PACE.k;
    if (this.wade > 0.03) max *= Math.max(0.35, 1 - this.wade * this.wadeSlow);
    const il = this.input.length();
    const inp = this.frozen > 0 ? 0 : Math.min(1, il);
    const tx = inp > 0 ? (this.input.x / Math.max(1e-6, il)) * inp * max : 0;
    const tz = inp > 0 ? (this.input.y / Math.max(1e-6, il)) * inp * max : 0;
    const k = 1 - Math.exp(-this.accel * dt * (inp > 0 ? 1 : 1.6));
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    if (inp === 0 && Math.hypot(this.vel.x, this.vel.z) < 0.03) this.vel.set(0, 0, 0);

    const nx = x + this.vel.x * dt, nz = z + this.vel.z * dt;
    let moved = 0;
    if (nx !== x || nz !== z) {
      const r = this._collide(x, z, nx, nz);
      moved = Math.hypot(r.x - x, r.z - z);
      this.pos.x = r.x;
      this.pos.z = r.z;
    }
    const sp = moved / Math.max(dt, 1e-4);
    this.speed += (sp - this.speed) * (1 - Math.exp(-dt * 14));
    if (moved < 1e-5 && inp === 0) this.speed *= 1 - Math.min(1, dt * 10);
    if (sp < Math.hypot(this.vel.x, this.vel.z) * 0.5 && moved < 1e-4) this.vel.multiplyScalar(1 - Math.min(1, dt * 12));

    const floor = w.standHeight(this.pos.x, this.pos.z, this.y);
    if (floor < this.y - 0.34) {
      this.air = { fall: true };
      this.airT = 0;
      this.vy = 0;
    } else {
      this.y = floor;
    }
    const dy = this.y - this.pos.y;
    if (Math.abs(dy) > 0.035) this.pos.y += dy * (1 - Math.exp(-dt * 22));
    else this.pos.y = this.y;

    let goal = null;
    if (inp > 0 && Math.hypot(this.vel.x, this.vel.z) > 0.12) goal = Math.atan2(this.vel.x, this.vel.z);
    else if (this.faceGoal !== null) goal = this.faceGoal;
    if (goal !== null) {
      const d = wrapAngle(goal - this.facing);
      const stepA = Math.sign(d) * Math.min(Math.abs(d), this.turnRate * dt * (0.35 + 0.65 * Math.min(1, Math.abs(d))));
      this.facing = wrapAngle(this.facing + stepA);
      this.turnVel += (stepA / dt - this.turnVel) * (1 - Math.exp(-dt * 10));
      if (this.faceGoal !== null && Math.abs(d) < 0.02) this.faceGoal = null;
    } else this.turnVel *= 1 - Math.min(1, dt * 8);
    this._updateWater();
  }

  _land(vy) {
    this.air = null;
    this.lastLand = this.world.time;
    this.vy = 0;
    if (!this.input.lengthSq()) this.vel.multiplyScalar(0.25);
    this.events.push({ type: 'land', x: this.pos.x, z: this.pos.z, speed: Math.abs(vy) });
  }
}

// ---- secondary motion ----------------------------------------------------------------------------------

/** A damped spring (hat brims, plumes, beards, capes): step(dt, target, force) -> x */
export class Spring {
  constructor(stiff = 300, damp = 14, min = -Infinity, max = Infinity) {
    this.k = stiff;
    this.c = damp;
    this.min = min;
    this.max = max;
    this.x = 0;
    this.v = 0;
  }
  step(dt, target = 0, force = 0) {
    this.v += (-(this.x - target) * this.k - this.v * this.c + force) * dt;
    this.x += this.v * dt;
    if (this.x > this.max) {
      this.x = this.max;
      this.v = Math.min(0, this.v);
    } else if (this.x < this.min) {
      this.x = this.min;
      this.v = Math.max(0, this.v);
    }
    return this.x;
  }
}

/** A pendulum angle (a lantern, a censer, a pouch): step(dt, drive) -> angle in radians */
export class Swing {
  constructor(length = 0.12, damp = 5.5, max = 0.6) {
    this.len = length;
    this.c = damp;
    this.max = max;
    this.a = 0;
    this.v = 0;
  }
  step(dt, drive = 0) {
    this.v += (-(9.8 / this.len) * Math.sin(this.a) - this.c * this.v + drive) * dt;
    this.a = clamp(this.a + this.v * dt, -this.max, this.max);
    return this.a;
  }
}

/**
 * Keep a hanging thing pointing straight down whatever its parent chain does (call it last in your pose):
 * parents are the bone indices from the root down to its parent; swingX / swingZ add a pendulum.
 */
export function hang(P, bone, parents, swingX = 0, swingZ = 0) {
  let px = 0, pz = 0;
  for (const b of parents) {
    px += P.a[b * 9];
    pz += P.a[b * 9 + 2];
  }
  P.r(bone, -px + swingX, 0, -pz + swingZ);
}

// ---- the standard pose: idle life, walk and run, the head's look -----------------------------------------

/** vertical bob of the body for state s (bind metres); the same formula the walk uses */
export function bodyBob(s, g = {}) {
  return ((0.016 + 0.03 * s.runK) * (g.bob ?? 1)) * -Math.cos(s.phase * TAU * 2) * s.moveK;
}

/**
 * Standing life: breathing, a slow weight shift, relaxed arms (the island farmer's). Options (all scales,
 * 1 = the farmer's): breath, sway, armOut (arms away from the body, radians), elbow (resting bend, radians).
 */
export function idlePose(P, B, s, g = {}) {
  const t = s.time;
  const still = 1 - s.moveK;
  const br = Math.sin((t * TAU) / (g.breathPeriod ?? 3.6)) * (g.breath ?? 1);
  const sw = g.sway ?? 1;
  P.s(B.chest, 1 + 0.01 * br * still, 1 + 0.016 * br * still, 1 + 0.012 * br * still);
  P.t(B.hips, 0.006 * Math.sin(t * 0.7) * still * sw, 0.003 * br * still, 0);
  P.r(B.hips, 0, 0, 0.02 * Math.sin(t * 0.7) * still * sw);
  P.r(B.chest, 0, 0, -0.015 * Math.sin(t * 0.7) * still * sw);
  const out = g.armOut ?? 0.1;
  const elb = g.elbow ?? 0.15;
  P.r(B.armL, 0, 0, out + 0.015 * br * still);
  P.r(B.armR, 0, 0, -out - 0.015 * br * still);
  P.r(B.foreL, -elb, 0, 0);
  P.r(B.foreR, -elb, 0, 0);
}

/**
 * Walk and run (the island farmer's cycle). s.phase 0..1 is one full cycle (left heel down at 0, right at 0.5),
 * s.moveK how much it walks, s.runK how much of that is running. Options (scales, 1 = the farmer's):
 *   stride (leg swing), knee, bob, twist (hips and chest counter-turn), lean (forward lean when running),
 *   arms (arm swing), armL / armR (per arm: a number, or 'hold' for 0), elbows (forearm bend), head (head bob).
 */
export function walkPose(P, B, s, g = {}) {
  const m = s.moveK;
  if (m < 0.001) return;
  const rk = s.runK, wk = 1 - rk;
  const ph = s.phase * TAU;
  const s1 = Math.sin(ph), c1 = Math.cos(ph);
  const st = g.stride ?? 1, kn = g.knee ?? 1, tw = g.twist ?? 1, ln = g.lean ?? 1;
  const thA = (0.44 + 0.46 * rk) * st;
  P.r(B.thighL, -thA * c1 * m, 0, 0);
  P.r(B.thighR, thA * c1 * m, 0, 0);
  const kA = (0.85 + 0.85 * rk) * kn;
  const kneeL = 0.1 + kA * Math.max(0, -s1);
  const kneeR = 0.1 + kA * Math.max(0, s1);
  P.r(B.shinL, kneeL * m, 0, 0);
  P.r(B.shinR, kneeR * m, 0, 0);
  P.r(B.footL, (thA * c1 - kneeL * 0.75 + 0.25 * Math.max(0, c1 - 0.6)) * m * 0.8, 0, 0);
  P.r(B.footR, (-thA * c1 - kneeR * 0.75 + 0.25 * Math.max(0, -c1 - 0.6)) * m * 0.8, 0, 0);
  P.t(B.hips, 0, bodyBob(s, g) - 0.035 * rk * m, 0);
  P.r(B.hips, 0.03 * rk * m * ln, 0.1 * c1 * m * tw, 0.035 * s1 * m * wk * tw);
  P.r(B.chest, (0.04 + 0.17 * rk) * m * ln, -0.16 * c1 * m * tw, -0.02 * s1 * m * tw);
  const arA = (0.36 + 0.46 * rk) * (g.arms ?? 1);
  const kl = g.armL === 'hold' ? 0 : g.armL ?? 1;
  const kr = g.armR === 'hold' ? 0 : g.armR ?? 1;
  const el = g.elbows ?? 1;
  P.r(B.armL, arA * c1 * m * kl, 0, 0.05 * rk * m);
  P.r(B.armR, -arA * c1 * m * kr, 0, -0.05 * rk * m);
  P.r(B.foreL, -(0.1 + 1.25 * rk + 0.3 * Math.max(0, -c1) * wk) * m * Math.max(kl, 0.25) * el, 0, 0);
  P.r(B.foreR, -(0.1 + 1.25 * rk + 0.3 * Math.max(0, c1) * wk) * m * Math.max(kr, 0.25) * el, 0, 0);
  const hd = g.head ?? 1;
  P.r(B.head, ((-0.05 - 0.13 * rk) * m - 0.035 * Math.cos(ph * 2) * m) * hd, 0.13 * c1 * m * hd, 0);
  // lean into turns
  const lean = clamp(-(s.turn || 0) * s.speed * 0.025, -0.16, 0.16);
  P.r(B.hips, 0, 0, lean * m);
}

/** the head's look (idle glances, other heroes, things to use), fading out while an action plays */
export function lookPose(P, B, s, k = 1) {
  P.r(B.head, s.look.pitch * k, s.look.yaw * k, s.look.tilt * k);
  P.r(B.chest, 0, s.look.yaw * 0.18 * k, 0);
}

/** idle + walk/run + look: the base every hero starts from (makeHero calls it unless spec.basePose is false) */
export function basePose(P, B, s, g = {}) {
  idlePose(P, B, s, g);
  walkPose(P, B, s, g);
  const a = s.act;
  lookPose(P, B, s, a && !a.def.keepLook ? 1 - a.w : 1);
}

// ---- gestures every standard body can play ------------------------------------------------------------
// def = { dur, freeze (seconds the hero stands still; true = the whole action), cancelOnMove, keepLook,
//         in, out (envelope seconds), pose(P, B, a, s, hero), start(a, s, hero), update(dt, a, s, hero), end(a, s, hero) }
// a = { name, t, dur, k (t / dur), w (envelope), data }

export const GESTURES = {
  reach: {
    dur: 0.75, freeze: 0.45, in: 0.2, out: 0.3,
    pose(P, B, a) {
      const w = a.w;
      P.r(B.armR, -1.3 * w, 0, -0.1 * w);
      P.r(B.foreR, -0.3 * w, 0, 0);
      P.r(B.chest, 0.14 * w, -0.08 * w, 0);
      P.r(B.head, 0.12 * w, 0, 0);
    },
  },
  wave: {
    dur: 1.6, freeze: 0.9, in: 0.3, out: 0.35,
    pose(P, B, a) {
      const w = a.w;
      const wv = Math.sin(a.t * 11) * sstep(0.25, 0.4, a.t);
      P.r(B.armR, -0.35 * w, 0.2 * w, -2.55 * w);
      P.r(B.foreR, -0.45 * w, 0, wv * 0.45 * w);
      P.r(B.head, -0.06 * w, -0.15 * w, 0.08 * w);
    },
  },
  nod: {
    dur: 0.7, freeze: 0.4, in: 0.15, out: 0.2,
    pose(P, B, a) {
      P.r(B.head, 0.28 * Math.sin(a.k * TAU) * a.w, 0, 0);
    },
  },
  look: {
    // an idle glance: the head turns (data.yaw, data.pitch), handled by the look (s.lookGoal)
    dur: 2.6, cancelOnMove: true, keepLook: true, in: 0.45, out: 0.55,
    start(a) {
      const sg = Math.random() < 0.5 ? -1 : 1;
      a.data.yaw ??= sg * (0.55 + Math.random() * 0.45);
      a.data.pitch ??= Math.random() * 0.35 - 0.2;
    },
  },
  stretch: {
    dur: 2.0, cancelOnMove: true, in: 0.5, out: 0.55,
    pose(P, B, a) {
      const w = a.w;
      P.r(B.armL, -2.85 * w, 0, 0.3 * w);
      P.r(B.armR, -2.85 * w, 0, -0.3 * w);
      P.r(B.foreL, -0.25 * w, 0, 0);
      P.r(B.foreR, -0.25 * w, 0, 0);
      P.r(B.chest, -0.16 * w, 0, 0);
      P.r(B.head, -0.3 * w, 0, 0);
      P.t(B.hips, 0, 0.02 * w, 0);
      P.r(B.footL, 0.25 * w, 0, 0);
      P.r(B.footR, 0.25 * w, 0, 0);
    },
  },
  bow: {
    dur: 1.5, freeze: true, in: 0.35, out: 0.45,
    pose(P, B, a) {
      const w = a.w;
      P.r(B.hips, 0.12 * w, 0, 0);
      P.r(B.chest, 0.45 * w, 0, 0);
      P.r(B.head, 0.25 * w, 0, 0);
      P.r(B.thighL, -0.1 * w, 0, 0);
      P.r(B.thighR, -0.1 * w, 0, 0);
      P.r(B.armR, -0.75 * w, 0, 0.35 * w);
      P.r(B.foreR, -1.3 * w, -0.4 * w, 0);
      P.r(B.armL, 0.35 * w, 0, 0.05 * w);
    },
  },
  shrug: {
    dur: 1.1, freeze: 0.6, in: 0.2, out: 0.35,
    pose(P, B, a) {
      const w = a.w;
      P.t(B.armL, 0, 0.03 * w, 0);
      P.t(B.armR, 0, 0.03 * w, 0);
      P.r(B.armL, -0.2 * w, 0, 0.45 * w);
      P.r(B.armR, -0.2 * w, 0, -0.45 * w);
      P.r(B.foreL, -1.2 * w, 0.6 * w, 0);
      P.r(B.foreR, -1.2 * w, -0.6 * w, 0);
      P.r(B.head, 0.05 * w, 0, 0.18 * w);
    },
  },
};

// ---- little effects round the heroes (shared by all of them) ---------------------------------------------

const lin = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [f(((n >> 16) & 255) / 255), f(((n >> 8) & 255) / 255), f((n & 255) / 255)];
};

/**
 * The scene's hero effects (made once, updated by the world): `lit` particles take the light like dust,
 * `glow` ones shine by themselves (sparks, motes, magic). Any builder may use them:
 *   fx.dust(x, y, z, n), fx.sparks(x, y, z, { n, color, color2, speed, up, life, glow, gravity, size }),
 *   fx.lit.emit({...}) / fx.glow.emit({...}) for anything else (engine/particles.js).
 */
export function heroFx(ctx) {
  const sc = ctx.scene;
  if (sc.userData.wickHeroFx) return sc.userData.wickHeroFx;
  const lit = new Particles({ capacity: 500, lit: 1, name: 'wick:heroes:lit' });
  const glow = new Particles({ capacity: 500, lit: 0, name: 'wick:heroes:glow' });
  sc.add(lit.points, glow.points);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const DUST = [lin('#5d6470'), lin('#77808a')];
  const fx = {
    lit,
    glow,
    /** a footfall: a puff of crypt dust now and then (more when running) */
    step(surface, x, y, z, run = 0, vel = null) {
      if (surface === 'water') return;
      const n = run > 0.5 ? (Math.random() < 0.7 ? 2 : 1) : Math.random() < 0.18 ? 1 : 0;
      const vx = vel ? vel.x : 0, vz = vel ? vel.z : 0;
      for (let i = 0; i < n; i++) {
        lit.emit({ x: x + rnd(-0.07, 0.07), y: y + 0.03, z: z + rnd(-0.07, 0.07), vx: rnd(-0.3, 0.3) - vx * 0.12, vy: rnd(0.2, 0.45), vz: rnd(-0.3, 0.3) - vz * 0.12, gravity: 0.7, drag: 3, life: rnd(0.35, 0.6), size: 1, color: DUST[i % 2] });
      }
    },
    dust(x, y, z, n = 4, spread = 0.12) {
      for (let i = 0; i < n; i++) {
        lit.emit({ x: x + rnd(-spread, spread), y: y + 0.03, z: z + rnd(-spread, spread), vx: rnd(-0.5, 0.5), vy: rnd(0.2, 0.6), vz: rnd(-0.5, 0.5), gravity: 0.8, drag: 3, life: rnd(0.4, 0.8), size: 1, color: DUST[i % 2] });
      }
    },
    /** a burst of glowing sparks; colours are hex or linear arrays */
    sparks(x, y, z, o = {}) {
      const n = o.n ?? 8;
      const c1 = typeof o.color === 'string' ? lin(o.color) : o.color || lin('#ffd27a');
      const c2 = typeof o.color2 === 'string' ? lin(o.color2) : o.color2 || c1;
      const sp = o.speed ?? 0.8, up = o.up ?? 0.8;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU;
        const r = sp * (0.4 + Math.random() * 0.6);
        glow.emit({ x, y, z, vx: Math.cos(a) * r, vy: up * (0.5 + Math.random()), vz: Math.sin(a) * r, gravity: o.gravity ?? 1.2, drag: o.drag ?? 1.5, life: (o.life ?? 0.7) * (0.6 + Math.random() * 0.6), size: o.size ?? 1, color: i % 2 ? c2 : c1, glow: o.glow ?? 1.6, shape: o.shape ?? 0 });
      }
    },
    update(dt) {
      lit.update(dt);
      glow.update(dt);
    },
  };
  ctx.world.onUpdate((dt) => fx.update(dt));
  sc.userData.wickHeroFx = fx;
  return fx;
}

// ---- light flicker kinds ----------------------------------------------------------------------------------
// The engine has one flicker (a number); heroes want their own character. A hero light with a named kind gets
// flicker 0 in the engine and the kit sets its intensity every frame: base x k (the hero's dimmer) x FLICKER.

function vnoise1(x) {
  const i = Math.floor(x), f = x - i;
  const h = (n) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

/** intensity multipliers by kind, at time t (seconds) for a light with seed s */
export const FLICKER = {
  // quick and small, with now and then a short gutter
  candle: (t, s) => 1 - 0.07 * vnoise1(t * 9 + s) - 0.35 * Math.max(0, vnoise1(t * 0.45 + s * 3) - 0.86) * 4,
  // a slow breath (the moth)
  gentle: (t, s) => 1 - 0.06 * (0.5 + 0.5 * Math.sin(t * 1.9 + s)) - 0.03 * vnoise1(t * 3 + s),
  // steady with a little shiver
  lantern: (t, s) => 1 - 0.07 * vnoise1(t * 6 + s) * (0.6 + 0.4 * vnoise1(t * 1.3 + s * 2)),
  // lively
  torch: (t, s) => 1 - 0.2 * vnoise1(t * 11 + s) * (0.55 + 0.45 * vnoise1(t * 2.1 + s * 5)),
  none: () => 1,
};

// ---- walking somewhere on your own: G calls, and later the cat ------------------------------------------------

/**
 * Walk a hero (or anything with pos and input(x, z, run)) to a point: steers its input straight at the goal, runs
 * when far, side-steps when something is in the way, and gives up when it can't get closer.
 *   const f = new Follow(hero, { stop: 0.3, runFrom: 3.2 });
 *   f.to(x, z);                       // (again every step to chase a moving point)
 *   const state = f.update(dt);       // 'going' | 'arrived' | 'stuck' | 'idle'
 *   f.cancel();
 */
export class Follow {
  constructor(hero, o = {}) {
    this.hero = hero;
    this.stop = o.stop ?? 0.3;
    this.runFrom = o.runFrom ?? 3.2;
    this.patience = o.patience ?? 1.2; // seconds without getting 0.15 m closer before it side-steps
    this.goal = new THREE.Vector3();
    this.state = 'idle';
    this._reset();
  }
  _reset() {
    this.best = Infinity;
    this.since = 0;
    this.tries = 0;
    this.dodge = 0;
    this.dodgeT = 0;
  }
  to(x, z) {
    this.goal.set(x, 0, z);
    if (this.state !== 'going') {
      this.state = 'going';
      this._reset();
    }
    return this;
  }
  cancel() {
    if (this.state === 'going') this.hero.input(0, 0, false);
    this.state = 'idle';
  }
  update(dt) {
    if (this.state !== 'going') return this.state;
    const h = this.hero, p = h.pos;
    const dx = this.goal.x - p.x, dz = this.goal.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d <= this.stop) {
      h.input(0, 0, false);
      this.state = 'arrived';
      return this.state;
    }
    if (d < this.best - 0.15) {
      this.best = d;
      this.since = 0;
    } else this.since += dt;
    if (this.since > this.patience && this.dodgeT <= 0) {
      this.tries++;
      if (this.tries > 4) {
        h.input(0, 0, false);
        this.state = 'stuck';
        return this.state;
      }
      // side-step about 70 degrees off the straight line, left and right in turn, then try straight again
      this.dodge = this.tries % 2 ? 1 : -1;
      this.dodgeT = 0.5 + 0.25 * this.tries;
      this.best = d;
      this.since = 0;
    }
    let ux = dx / d, uz = dz / d;
    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      const a = this.dodge * 1.2, c = Math.cos(a), sn = Math.sin(a);
      const rx = ux * c - uz * sn, rz = ux * sn + uz * c;
      ux = rx;
      uz = rz;
    }
    const k = Math.min(1, (d - this.stop) / 0.35 + 0.3);
    h.input(ux * k, uz * k, d > this.runFrom);
    return this.state;
  }
}

// ---- what E would use ---------------------------------------------------------------------------------

/**
 * E's target for a hero, for spec.pick: the nearest lightable (ctx.lightables) its rules allow, in front of it,
 * else the nearest interactable in reach that is not a lightable, else false (no prompt). Unlit ones come first;
 * a lit one only when its rule allows it (lit: false keeps to unlit ones). Rules per kind, false for "can't":
 *   pickTarget(ctx, hero, {
 *     wick: { max: 1.3, maxUp: 1.6 },          // ground metres from the feet, metres over the feet
 *     fire: { max: 2, maxUp: 3, cone: 1.2 },   // cone: radians either side of the facing (1.2)
 *     reach: 1.4,                              // other interactables (default 0.9 + 2 x radius)
 *   })
 * Return what it gives from pick (an interactable or false); E then calls your lightIt with its lightable.
 */
export function pickTarget(ctx, hero, rules = {}) {
  const LS = ctx.lightables;
  const p = hero.pos;
  let best = null, bd = Infinity;
  if (LS) {
    for (const kind of ['wick', 'fire']) {
      const r = rules[kind];
      if (!r) continue;
      const o = { kind, max: r.max ?? 1.3, maxUp: r.maxUp ?? 1.6, minUp: r.minUp, facing: hero.facing, cone: r.cone ?? 1.2, lit: false };
      let L = LS.nearest(p, o);
      if (!L && r.lit !== false) {
        o.lit = undefined;
        L = LS.nearest(p, o);
      }
      if (!L || L.interactable?.enabled === false) continue;
      const d = Math.hypot(L.pos.x - p.x, L.pos.z - p.z) - (L.lit ? 0 : 0.5); // an unlit one wins a close call
      if (d < bd) {
        bd = d;
        best = L.interactable;
      }
    }
  }
  if (best) return best;
  const reach = rules.reach ?? 0.9 + (hero.size?.radius ?? 0.24) * 2;
  let it = null, id = Infinity;
  for (const o of ctx.world.interactables) {
    if (o.enabled === false || o.lightable) continue;
    const d = Math.hypot(o.pos.x - p.x, o.pos.z - p.z) - (o.r ?? 0);
    if (d < reach && d < id) {
      id = d;
      it = o;
    }
  }
  return it || false;
}

// ---- the hero ------------------------------------------------------------------------------------------

/**
 * Wrap a rig into a hero (the interface index.js drives; docs/crypt/HERO-KIT.md). spec:
 *   kind: 'knight', label: 'Knight'
 *   rig: a SkinRig (usually humanoid()) with its parts added; built here if you didn't call R.build()
 *   scale: 1.08 (DESIGN.md: modelled at about 1.5 m, shown at 1.08x), size: { height (shown metres), radius }
 *   focus: the camera's height over the feet (default 0.55 x height)
 *   move: Mover options { walk, run, accel, turnRate, radius, maxStep, maxWade, ... }
 *   gait: basePose options (stride, knee, bob, twist, lean, arms, armL, armR, elbows, head, breath, breathPeriod,
 *         sway, armOut, elbow) and the stride lengths cycle (metres per walk cycle, 1.06) and runCycle (1.78), x scale
 *   basePose: false to build the whole pose yourself in spec.pose
 *   pose(P, B, s, hero): your additions every drawn frame, after the base and the action (they add up)
 *   actions: { interact (E), signature (Space), second (Q; 'trick' works too), ...more }: defs like GESTURES, or the
 *            name of a kit gesture. Defaults: interact 'reach', signature 'wave', second 'nod'
 *   idles: [[name, weight], ...] picked now and then while standing still (default [['look', 3], ['stretch', 0.5]])
 *   lights: hero-owned engine lights [{ name, bone, at: [x, y, z] (bind space on that bone), lift (world metres up),
 *           radius, color, intensity, flicker: 'candle' | 'gentle' | 'lantern' | 'torch' | a number, on }].
 *           Without a bone the light is free: place it yourself (hero.light('moth').pos.set(...)) in update or draw.
 *           Dim one with light.k (0..1) and change light.radius as you like; the kit applies flicker x k.
 *           Switch one with hero.setLight(name, on) (light.wanted): light.on is rewritten every frame.
 *   nightSight: 0..1, the crypt's darks lift while you play this hero (the skeleton: 1); hero.nightSight later
 *   pool: { rx, rz, strength } the soft ground pool under the feet (default from size.radius)
 *   update(dt, s, hero): your per-step logic (springs, particles, timers, moving free lights); runs while posed too
 *   draw(s, hero): after the hero is placed each frame (bone-anchored effects, the moth's position)
 *   onStep(side, ev, s, hero): each footfall (side 1 left, -1 right), after the kit's dust
 *   onKey(name, down, s, hero, target): E / Space / Q presses and releases ('interact' | 'signature' | 'second');
 *           return true when you handled it (else the controls play the action on the press). s.keys[name] tells
 *           any action whether its key is still held (the wizard's float, the skeleton's skull)
 *   onInput(x, z, run, s, hero): return true to take WASD for something else (a rolling skull); the body stands
 *   pick(s, hero): what E would use now (an interactable from world.interactables, or a lightable's .interactable),
 *           false for nothing, null or undefined for the default (the nearest interactable in reach, any height);
 *           the HUD prompts it. pickTarget(ctx, hero, rules) does the usual job (who can light what)
 *   lightIt(lightable, s, hero): E on something that can be lit (ctx.lightables), lit or not: play your way of
 *           lighting it and call lightable.light(kind) when the flame lands, or refuse (a shrug); return true when
 *           you handled it, false to let the stage do its default (light it at once, or put a lit one out)
 * The hero's state s (hero.state) carries: time, phase, moveK, runK, speed, act { name, t, dur, k, w, data },
 * keys, active, look, lookAt, blinking, acc, turn, yaw and lift (whole-body turn and hop this frame), cam (set a
 * Vector3 and the follow camera watches it instead of the feet), and user (yours).
 */
export function makeHero(ctx, spec) {
  const { engine, world, rig, scene } = ctx;
  const kind = spec.kind || 'hero';
  const R = spec.rig;
  if (!R) throw new Error(`[hero-kit] ${kind}: spec.rig is missing`);
  const scale = spec.scale ?? 1.08;
  const height = spec.size?.height ?? 1.62;
  if (!R.K) R.build({ center: [0, height / scale / 2, 0], radius: (height / scale) * 0.85 });
  R.group.scale.setScalar(scale);
  scene.add(R.group);
  const B = R.index;
  if (spec.basePose !== false) {
    for (const n of ['hips', 'chest', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR']) {
      if (B[n] === undefined) throw new Error(`[hero-kit] ${kind}: the base pose needs bone "${n}" (use humanoid() or set basePose: false)`);
    }
  }
  const mover = new Mover(ctx, { kind, radius: spec.size?.radius ?? 0.24, ...(spec.move || {}) });
  const P = new Pose(R.bones.length);
  const gait = spec.gait || {};
  const cycleW = (gait.cycle ?? 1.06) * scale;
  const cycleR = (gait.runCycle ?? 1.78) * scale;
  const hipX = (R.dims?.hipX ?? 0.085) * scale;
  const fx = heroFx(ctx);
  const hasEyes = R.hasTag('eyes');

  // actions: the kit's gestures, then the hero's own
  const defs = { ...GESTURES };
  for (const [name, d] of Object.entries(spec.actions || {})) {
    const def = typeof d === 'string' ? GESTURES[d] : d;
    if (!def) throw new Error(`[hero-kit] ${kind}: action "${name}" names an unknown gesture`);
    defs[name] = def;
  }
  if (!defs.second && defs.trick) defs.second = defs.trick;
  if (!defs.interact) defs.interact = GESTURES.reach;
  if (!defs.signature) defs.signature = GESTURES.wave;
  if (!defs.second) defs.second = GESTURES.nod;
  const alias = (n) => (n === 'trick' ? 'second' : n);
  const idles = spec.idles || [['look', 3], ['stretch', 0.5]];

  const s = {
    kind,
    time: 0,
    phase: 0, phaseAcc: 0, moveK: 0, runK: 0, speed: 0,
    idleT: 0, nextIdle: 3 + Math.random() * 2,
    act: null,
    keys: { interact: false, signature: false, second: false },
    look: { yaw: 0, pitch: 0, tilt: 0 },
    lookGoal: { yaw: 0, pitch: 0, tilt: 0 },
    lookAt: null,
    blinkT: 1.5 + Math.random() * 2,
    blinkLeft: 0,
    get blinking() {
      return this.blinkLeft > 0;
    },
    active: false,
    frozen: null,
    treadmill: null,
    bob: 0, bobV: 0, bobA: 0, acc: 0, turn: 0,
    prevSpeed: 0,
    air: false,
    scale,
    yaw: 0,
    lift: 0,
    cam: null,
    mover,
    user: {},
  };

  // the soft ground pool under the feet
  const ground = groundFor(ctx);
  const poolRX = spec.pool?.rx ?? (spec.size?.radius ?? 0.24) * 1.75;
  const poolRZ = spec.pool?.rz ?? (spec.size?.radius ?? 0.24) * 1.3;
  const poolK = spec.pool?.strength ?? 1;
  const pool = ground.add({ x: 0, z: 0, rx: poolRX, rz: poolRZ, strength: poolK, lean: 0.06 });

  // hero-owned lights: on a bone (carried), or free (the builder moves them)
  const carried = (spec.lights || []).map((d, i) => {
    const named = typeof d.flicker === 'string';
    // a seed of its own from the hero's kind and the light's place in the list (look round 2: the engine's default is
    // random, so a hero's flame flickered out of step from one load to the next and no still with a hero in it
    // came out the same twice)
    let seed = 7 + i * 13.7;
    for (let c = 0; c < kind.length; c++) seed = (seed * 1.31 + kind.charCodeAt(c)) % 97;
    const light = engine.addLight({ pos: new THREE.Vector3(0, -50, 0), radius: d.radius ?? 3, color: d.color ?? '#ffc46a', intensity: d.intensity ?? 1, flicker: named ? 0 : d.flicker ?? 0, night: false, seed: d.seed ?? seed });
    light.name = d.name || `light${i}`;
    light.base = light.intensity;
    light.k = 1;
    light.kind = named ? d.flicker : null;
    light.priority = 1; // the controls raise it for the hero you play (an engine request; unused by the engine today)
    light.on = d.on !== false;
    light.wanted = light.on;
    const bone = d.bone === undefined || d.bone === null ? -1 : typeof d.bone === 'string' ? B[d.bone] : d.bone;
    if (bone === undefined) throw new Error(`[hero-kit] ${kind}: light "${light.name}" names an unknown bone ${d.bone}`);
    return { d, light, bone, at: d.at || [0, 0, 0] };
  });
  let shown = true;
  const tmp = new THREE.Vector3();
  const snapped = new THREE.Vector3();

  function play(name, opts = {}) {
    name = alias(name);
    const def = defs[name];
    if (!def) return false;
    if (s.act) endAction();
    const dur = opts.dur || def.dur || 1;
    s.act = { name, t: 0, dur, k: 0, w: 0, data: { ...opts }, def };
    const fr = def.freeze === true ? dur : def.freeze || 0;
    if (fr > 0) mover.frozen = Math.max(mover.frozen, fr);
    s.idleT = Math.min(s.idleT, 0.5);
    def.start?.(s.act, s, hero);
    world.emit('hero', { kind, action: name, phase: 'start' });
    return true;
  }
  function endAction() {
    const a = s.act;
    if (!a) return;
    s.act = null;
    a.def.end?.(a, s, hero);
    world.emit('hero', { kind, action: a.name, phase: 'end' });
  }
  function weigh(a) {
    a.k = clamp01(a.t / a.dur);
    a.w = envelope(a, a.def.in ?? 0.25, a.def.out ?? 0.3);
  }

  function setAction(name, opts = {}) {
    if (name === 'idle' || name === 'stop') {
      s.treadmill = null;
      endAction();
      mover.input.set(0, 0);
      return true;
    }
    if (name === 'walk' || name === 'run') {
      // in place, for previews and turntables: the legs walk, the hero stays where it is
      s.treadmill = { run: name === 'run' };
      return true;
    }
    return play(name, opts);
  }

  function footstep(side) {
    const f = mover.facing;
    const x = mover.pos.x + Math.cos(f) * hipX * side;
    const z = mover.pos.z - Math.sin(f) * hipX * side;
    const surface = world.surfaceAt(x, z);
    const ev = { kind, surface, x, z, run: s.runK > 0.5, side };
    world.emit('step', ev);
    fx.step(surface, x, mover.pos.y, z, s.runK, mover.vel);
    spec.onStep?.(side, ev, s, hero);
  }

  function frozenState() {
    const f = s.frozen;
    s.treadmill = null;
    if (s.act) {
      const a = s.act;
      s.act = null;
      a.def.end?.(a, s, hero);
    }
    s.look.yaw = s.look.pitch = s.look.tilt = 0;
    s.blinkLeft = 0;
    s.yaw = s.lift = 0;
    const ph = ((f.phase % 1) + 1) % 1;
    if (f.name === 'walk' || f.name === 'run') {
      s.moveK = 1;
      s.runK = f.name === 'run' ? 1 : 0;
      s.phase = s.phaseAcc = ph;
      s.speed = f.name === 'run' ? mover.run : mover.walk;
    } else {
      s.moveK = s.runK = s.speed = 0;
      s.phase = 0;
      if (f.name === 'idle') s.time = ph * (gait.breathPeriod ?? 3.6);
      else {
        const def = defs[f.name];
        if (def) {
          const dur = def.dur || 1;
          s.act = { name: f.name, t: ph * dur, dur, k: ph, w: 0, data: { ...(f.opts || {}) }, def };
          def.start?.(s.act, s, hero);
          weigh(s.act);
          // let the action's own update reach this moment (timers, things it switches on)
          def.update?.(0, s.act, s, hero);
        }
      }
    }
  }

  function updateLook(dt) {
    const g = s.lookGoal;
    g.yaw = g.pitch = g.tilt = 0;
    const a = s.act;
    if (a && a.name === 'look') {
      const k = envelope(a, 0.45, 0.55);
      g.yaw = (a.data.yaw || 0) * k;
      g.pitch = (a.data.pitch || 0) * k;
      g.tilt = -(a.data.yaw || 0) * 0.08 * k;
    } else if (s.lookAt && s.moveK < 0.6) {
      const dx = s.lookAt.x - mover.pos.x, dz = s.lookAt.z - mover.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3 && d < 6) {
        const yaw = wrapAngle(Math.atan2(dx, dz) - mover.facing);
        if (Math.abs(yaw) < 2.0) {
          g.yaw = clamp(yaw, -1.1, 1.1);
          g.pitch = clamp(Math.atan2(mover.pos.y + height * 0.7 - (s.lookAt.y ?? mover.pos.y), d) * 0.8, -0.2, 0.45);
        }
      }
    }
    const k = 1 - Math.exp(-dt * 5);
    s.look.yaw += (g.yaw - s.look.yaw) * k;
    s.look.pitch += (g.pitch - s.look.pitch) * k;
    s.look.tilt += (g.tilt - s.look.tilt) * k;
  }

  function pickIdle() {
    let sum = 0;
    for (const [, w] of idles) sum += w;
    let r = Math.random() * sum;
    for (const [n, w] of idles) {
      r -= w;
      if (r <= 0) return n;
    }
    return idles[0]?.[0] || 'look';
  }

  function update(dt) {
    if (s.frozen) {
      // posed for a test or a still: the pose holds (set by pose()), the hero's own effects keep running
      spec.update?.(dt, s, hero);
      return;
    }
    s.time += dt;
    let sp;
    if (s.treadmill) {
      sp = (s.treadmill.run ? mover.run : mover.walk) * PACE.k;
      mover.vel.set(0, 0, 0);
    } else {
      mover.update(dt);
      sp = mover.speed;
    }
    const real = sp; // metres a second over the ground
    sp /= PACE.k; // the gait's speed: what the poses and the cloth are tuned to
    s.speed = sp;
    s.air = !!mover.air;
    const moveGoal = mover.air ? 0 : clamp01((sp - 0.06) / 0.35);
    s.moveK += (moveGoal - s.moveK) * (1 - Math.exp(-dt * (moveGoal > s.moveK ? 9 : 7)));
    const runGoal = clamp01((sp - mover.walk * 1.08) / Math.max(0.1, mover.run - mover.walk * 1.08));
    s.runK += (runGoal - s.runK) * (1 - Math.exp(-dt * 6));
    const cycle = cycleW + (cycleR - cycleW) * s.runK;
    const before = s.phaseAcc;
    if (s.moveK > 0.02) s.phaseAcc += (real * dt) / (cycle * Math.sqrt(PACE.k));
    else {
      const goal = Math.round(s.phaseAcc * 2) / 2;
      s.phaseAcc += (goal - s.phaseAcc) * Math.min(1, dt * 3);
    }
    s.phase = ((s.phaseAcc % 1) + 1) % 1;
    if (s.moveK > 0.35 && Math.floor(s.phaseAcc * 2) > Math.floor(before * 2)) footstep(Math.floor(s.phaseAcc * 2) % 2 === 0 ? 1 : -1);

    // idle life
    if (s.moveK > 0.15 || mover.air) {
      s.idleT = 0;
      if (s.act && s.act.def.cancelOnMove) s.act.t = Math.max(s.act.t, s.act.dur - 0.25);
    } else s.idleT += dt;
    if (s.act) {
      s.act.t += dt;
      weigh(s.act);
      s.act.def.update?.(dt, s.act, s, hero);
      if (s.act && s.act.t >= s.act.dur) endAction();
    }
    if (!s.act && !s.treadmill && spec.idle !== false && s.idleT > 3.5) {
      s.nextIdle -= dt;
      if (s.nextIdle <= 0) {
        play(pickIdle());
        s.nextIdle = 4 + Math.random() * 5;
      }
    } else if (s.idleT < 0.5) s.nextIdle = 2.5 + Math.random() * 2;

    // blink
    s.blinkT -= dt;
    if (s.blinkT <= 0) {
      s.blinkLeft = 0.12;
      s.blinkT = 2.2 + Math.random() * 3.5;
    }
    s.blinkLeft = Math.max(0, s.blinkLeft - dt);

    // drives for secondary motion (hats, plumes, capes, lanterns): the body's bob, speeding up, turning
    const bob = bodyBob(s, gait);
    const bobV = (bob - s.bob) / Math.max(dt, 1e-4);
    s.bobA = (bobV - s.bobV) / Math.max(dt, 1e-4);
    s.bobV = bobV;
    s.bob = bob;
    s.acc = (sp - s.prevSpeed) / Math.max(dt, 1e-4);
    s.prevSpeed = sp;
    s.turn = mover.turnVel || 0;

    updateLook(dt);
    spec.update?.(dt, s, hero);
    for (const e of mover.events) if (e.type === 'land') world.emit('land', { kind, surface: world.surfaceAt(e.x, e.z), x: e.x, z: e.z });
    mover.events.length = 0;
  }

  function poolUnder() {
    const x = mover.pos.x, z = mover.pos.z;
    let y = mover.y, lift = 0;
    if (mover.air) {
      y = world.standHeight(x, z, mover.y + 0.05);
      lift = Math.max(0, mover.y - y);
    }
    lift += Math.max(0, s.lift);
    const f = Math.max(0, 1 - lift / 1.4);
    pool.rx = poolRX * (0.6 + 0.4 * f);
    pool.rz = poolRZ * (0.6 + 0.4 * f);
    const onGround = Math.abs(y - world.heightAt(x, z)) < 0.06;
    pool.move(x, z, mover.facing, onGround ? undefined : y, shown ? poolK * f : 0);
  }

  function lightsFrame() {
    const t = world.time;
    for (const c of carried) {
      const l = c.light;
      l.on = shown && l.wanted && l.k > 0.01;
      if (l.kind) l.intensity = l.base * l.k * (FLICKER[l.kind] || FLICKER.none)(t, l.seed);
      else l.intensity = l.base * l.k;
      if (!l.on || c.bone < 0) continue;
      R.pointOn(c.bone, c.at[0], c.at[1], c.at[2], tmp).applyMatrix4(R.group.matrixWorld);
      l.pos.copy(tmp);
      l.pos.y += c.d.lift ?? 0;
    }
  }

  function draw() {
    if (!shown) return;
    if (hasEyes) R.show('eyes', s.blinkLeft <= 0);
    P.clear();
    if (spec.basePose !== false) basePose(P, B, s, gait);
    const a = s.act;
    if (a?.def.pose) a.def.pose(P, B, a, s, hero);
    spec.pose?.(P, B, s, hero);
    R.apply(P);
    snapToPixels(rig, mover.pos, snapped);
    R.group.position.copy(snapped);
    R.group.position.y += s.lift;
    R.group.rotation.y = mover.facing + s.yaw;
    R.group.updateMatrixWorld(true);
    lightsFrame();
    poolUnder();
    spec.draw?.(s, hero);
  }

  const byName = Object.fromEntries(carried.map((c) => [c.light.name, c.light]));
  const hero = {
    kind,
    label: spec.label || kind.charAt(0).toUpperCase() + kind.slice(1),
    group: R.group,
    rig: R,
    bones: B,
    mover,
    state: s,
    fx,
    actions: defs,
    pos: mover.pos,
    vel: mover.vel,
    get facing() {
      return mover.facing;
    },
    set facing(v) {
      mover.facing = v;
      mover.faceGoal = null;
    },
    get moving() {
      return mover.speed > 0.2;
    },
    get running() {
      return s.runK > 0.5;
    },
    get action() {
      return s.act?.name ?? null;
    },
    get grounded() {
      return mover.grounded;
    },
    size: { height, radius: mover.radius, focus: spec.focus ?? height * 0.55 },
    /** 0..1: while you play this hero the crypt's darks lift (index.js hands it to the stage's look) */
    nightSight: spec.nightSight ?? 0,
    /** the soft ground pool under the feet (engine/ground.js handle; the kit moves it every frame) */
    pool,
    /** the hero's own engine lights (see spec.lights); light(name) finds one */
    lights: carried.map((c) => c.light),
    light(name) {
      return byName[name] || null;
    },
    /** switch a hero light on or off (it stays off while the hero is hidden) */
    setLight(name, on) {
      const l = byName[name];
      if (!l) return false;
      l.wanted = !!on;
      l.on = shown && l.wanted && l.k > 0.01;
      return true;
    },
    update,
    draw,
    setAction,
    play,
    /** the actor interface the world's interactables expect: gesture(name), face(x, z) */
    gesture(name, opts) {
      return play(name, opts);
    },
    /** E, Space, Q pressed (down true) or released: true when the hero handled it itself */
    key(name, down, target = null) {
      name = alias(name);
      s.keys[name] = !!down;
      if (s.frozen) return true;
      return spec.onKey?.(name, !!down, s, hero, target) === true;
    },
    /** what E would use now: an interactable, false for nothing, undefined for the default */
    pick() {
      return spec.pick ? spec.pick(s, hero) : undefined;
    },
    /** E on something that can be lit: true when the hero lights it (or refuses) its own way */
    lightIt(lightable) {
      return spec.lightIt ? spec.lightIt(lightable, s, hero) === true : false;
    },
    /** where the follow camera should look instead of the feet (a rolling skull), or null */
    camAt() {
      return s.cam || null;
    },
    input(x, z, run = false) {
      if (s.frozen) return;
      if (spec.onInput?.(x, z, !!run, s, hero) === true) {
        mover.input.set(0, 0);
        mover.running = false;
        return;
      }
      mover.input.set(x, z);
      mover.running = !!run;
      if (x || z) s.treadmill = null;
    },
    face(x, z) {
      mover.faceGoal = Math.atan2(x - mover.pos.x, z - mover.pos.z);
    },
    lookAt(p) {
      s.lookAt = p || null;
    },
    setActive(on) {
      s.active = !!on;
      if (!on) {
        mover.input.set(0, 0);
        mover.running = false;
        for (const k of Object.keys(s.keys)) s.keys[k] = false;
      }
      spec.onActive?.(!!on, s, hero);
    },
    place(x, z, yaw = mover.facing) {
      mover.place(x, z, yaw);
      s.moveK = s.runK = s.speed = 0;
    },
    /** freeze in a pose for tests and stills: 'idle' | 'walk' | 'run' | 'interact' | 'signature' | 'second' | any action */
    pose(name, phase = 0, opts = {}) {
      name = alias(name);
      if (!['idle', 'walk', 'run'].includes(name) && !defs[name]) return false;
      mover.vel.set(0, 0, 0);
      mover.input.set(0, 0);
      mover.speed = 0;
      s.frozen = { name, phase, opts };
      frozenState();
      return true;
    },
    release() {
      if (!s.frozen) return;
      s.frozen = null;
      if (s.act) endAction();
      s.moveK = s.runK = 0;
      s.yaw = s.lift = 0;
    },
    get posed() {
      return !!s.frozen;
    },
    show(on) {
      shown = !!on;
      R.group.visible = shown;
      lightsFrame();
      if (!shown) pool.move(mover.pos.x, mover.pos.z, mover.facing, undefined, 0);
    },
    get shown() {
      return shown;
    },
    headPos(out = new THREE.Vector3()) {
      return out.set(mover.pos.x, mover.pos.y + height * 0.8, mover.pos.z);
    },
    dispose() {
      scene.remove(R.group);
      for (const c of carried) engine.removeLight(c.light);
      pool.remove();
    },
  };
  return hero;
}

// ---- the mannequin: the kit's placeholder hero -------------------------------------------------------------
// A little wooden artist's mannequin (about 1.6 m shown) with a hand lantern, standing in for the trio until the
// real heroes land (index.js drops it from the line-up once any of them loads; ?mannequin=1 brings it back, and
// ?standins=1 gives every empty slot a mannequin of its own, o.kind 'mannequin1'..'mannequin3').
// E reaches, Space is a happy twirl, Q shutters the lantern. The worked example for docs/crypt/HERO-KIT.md.

export function buildMannequin(ctx, o = {}) {
  const kind = o.kind || 'mannequin';
  const M = {
    wood: heroMat('crypt.hero.mannequin.wood', 'crypt.hero.mannequin.walnut'),
    ink: heroMat(KIT_RAMPS.ink, KIT_RAMPS.ink, { lift: 0 }),
    iron: heroMat(KIT_RAMPS.iron, KIT_RAMPS.iron, { lift: 0.02 }),
    // its own glass (owner), so shuttering one mannequin's lantern dims no one else's
    glass: glowMat(KIT_RAMPS.glass, [1.7, 1.0, 0.4], 1.5, { owner: kind }),
  };
  const R = humanoid(kind);
  const D = R.dims;
  R.bone('lantern', 'handL', D.shoulderX * 1.085, 0.54, 0.012);
  const JOINT = { blend: 1 };
  const WOOD = { blend: 0 };

  // body: a pelvis, a waist joint and an egg of a chest
  R.add(ellipsoid(0.15, 0.1, 0.12, 0, 0.49, 0, 12, 8), M.wood, 'hips', WOOD);
  R.add(ellipsoid(0.085, 0.06, 0.075, 0, 0.6, 0, 10, 6), M.wood, 'chest', { ...JOINT, bone2: 'hips', weight: (x, y) => sstep(0.57, 0.63, y) });
  R.add(ellipsoid(0.165, 0.165, 0.125, 0, 0.765, 0, 14, 10), M.wood, 'chest', { ...WOOD, light: (x, y) => (y > 0.86 ? 0.04 : 0) });
  R.add(cylinder([0, 0.88, 0], [0, 0.97, 0], 0.04, 0.036, 8), M.wood, 'head', JOINT);
  // head: a smooth egg with two dot eyes (they blink)
  R.add(ellipsoid(0.19, 0.205, 0.18, 0, 1.15, 0.0, 16, 11), M.wood, 'head', { ...WOOD, light: (x, y) => 0.04 * sstep(1.1, 1.3, y) });
  for (const side of [1, -1]) R.add(ellipsoid(0.02, 0.03, 0.012, side * 0.07, 1.16, 0.172, 6, 5), M.ink, 'head', { tag: 'eyes' });

  // arms and legs: wooden segments with darker ball joints
  for (const [sd, side] of [['L', 1], ['R', -1]]) {
    const x = side * D.shoulderX;
    R.add(ellipsoid(0.055, 0.055, 0.055, x * 0.97, 0.872, 0, 8, 6), M.wood, 'arm' + sd, JOINT);
    R.add(capsule([x, 0.85, 0], [x * 1.05, 0.73, 0], 0.04, 7), M.wood, 'arm' + sd, WOOD);
    R.add(ellipsoid(0.042, 0.042, 0.042, x * 1.055, 0.712, 0, 7, 5), M.wood, 'fore' + sd, JOINT);
    R.add(capsule([x * 1.055, 0.69, 0], [x * 1.075, 0.6, 0.004], 0.034, 7), M.wood, 'fore' + sd, WOOD);
    R.add(ellipsoid(0.036, 0.052, 0.042, x * 1.08, 0.548, 0.01, 7, 6), M.wood, 'hand' + sd, { ...WOOD, light: 0.03 });
    const hx = side * D.hipX;
    R.add(ellipsoid(0.058, 0.058, 0.058, hx, 0.462, 0, 8, 6), M.wood, 'thigh' + sd, JOINT);
    R.add(capsule([hx, 0.44, 0], [hx, 0.3, 0], 0.05, 8), M.wood, 'thigh' + sd, WOOD);
    R.add(ellipsoid(0.045, 0.045, 0.045, hx, 0.276, 0, 7, 5), M.wood, 'shin' + sd, JOINT);
    R.add(capsule([hx, 0.255, 0], [hx, 0.12, 0.004], 0.042, 8), M.wood, 'shin' + sd, WOOD);
    R.add(flatBottom(ellipsoid(0.052, 0.045, 0.095, hx, 0.05, 0.03, 9, 6), 0.006), M.wood, 'foot' + sd, { ...WOOD, light: -0.06 });
  }

  // a hand lantern hanging from the left hand: iron cap and frame, warm glass
  const lx = D.shoulderX * 1.085, lz = 0.012;
  R.add(ring(0.028, 0.009, lx, 0.522, lz, 0, 0, 10, 4), M.iron, 'lantern', { light: 0.1 });
  R.add(new THREE.ConeGeometry(0.072, 0.05, 4).rotateY(Math.PI / 4).translate(lx, 0.484, lz), M.iron, 'lantern', { light: 0.12 });
  R.add(cube(0.09, 0.095, 0.09, lx, 0.41, lz), M.glass, 'lantern');
  R.add(cube(0.108, 0.024, 0.108, lx, 0.352, lz), M.iron, 'lantern', { light: 0.08 });
  for (const [ox, oz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) R.add(cube(0.016, 0.095, 0.016, lx + ox * 0.046, 0.41, lz + oz * 0.046), M.iron, 'lantern');

  const swingX = new Swing(0.12, 5.5, 0.6);
  const swingZ = new Swing(0.12, 5.5, 0.5);
  let prevHandZ = 0, prevHandV = 0;
  const chain = ['hips', 'chest', 'armL', 'foreL', 'handL'].map((n) => R.index[n]);
  const glassE = M.glass.uniforms.uEmissive.value;
  const glassBase = glassE.clone();
  let shut = false, shutK = 0;

  return makeHero(ctx, {
    kind,
    label: o.label || 'Mannequin',
    rig: R,
    scale: 1.08,
    size: { height: 1.5, radius: 0.24 },
    gait: { armL: 0.25 },
    lights: [{ name: 'lantern', bone: 'lantern', at: [lx, 0.41, lz], lift: 0.12, radius: 3.4, color: '#ffc46a', intensity: 1.7, flicker: 'lantern' }],
    actions: {
      interact: 'reach',
      signature: {
        // a happy twirl: arms out, a little hop, once round
        dur: 1.5, freeze: true, in: 0.2, out: 0.3,
        pose(P, B, a, s) {
          const w = a.w;
          const k = sstep(0.12, 0.88, a.k);
          s.yaw = k * TAU;
          s.lift = 0.09 * Math.sin(Math.PI * clamp01((a.k - 0.15) / 0.7)) * w;
          P.r(B.armL, -0.2 * w, 0, 1.15 * w);
          P.r(B.armR, -0.2 * w, 0, -1.25 * w);
          P.r(B.foreL, -0.2 * w, 0, 0);
          P.r(B.foreR, -0.2 * w, 0, 0);
          P.r(B.head, -0.12 * w, 0, 0.1 * Math.sin(a.k * TAU) * w);
          P.r(B.thighL, -0.25 * w * Math.sin(Math.PI * a.k), 0, 0);
          P.r(B.shinL, 0.6 * w * Math.sin(Math.PI * a.k), 0, 0);
        },
        end(a, s) {
          s.yaw = 0;
          s.lift = 0;
        },
      },
      second: {
        // shutter the lantern (or open it): the right hand reaches over and turns the little door
        dur: 0.7, freeze: 0.4, in: 0.15, out: 0.25,
        start(a) {
          a.data.done = false;
        },
        update(dt, a) {
          if (!a.data.done && a.t > 0.3) {
            a.data.done = true;
            shut = !shut;
          }
        },
        pose(P, B, a) {
          const w = a.w;
          P.r(B.armR, -0.75 * w, -0.35 * w, -0.1 * w);
          P.r(B.foreR, -1.0 * w, 0.4 * w, 0);
          P.r(B.head, 0.25 * w, 0.25 * w, 0);
        },
      },
    },
    update(dt, s, hero) {
      // the lantern swings with the arm and with speeding up and slowing down (the farmer's pendulum)
      const handZ = -Math.sin((0.36 + 0.46 * s.runK) * Math.cos(s.phase * TAU) * s.moveK) * 0.3;
      const handV = (handZ - prevHandZ) / Math.max(dt, 1e-4);
      const handA = (handV - prevHandV) / Math.max(dt, 1e-4);
      prevHandZ = handZ;
      prevHandV = handV;
      const spin = s.act?.name === 'signature' ? 9 : 0;
      swingX.step(dt, clamp(handA, -20, 20) * 0.5 + clamp(s.acc, -12, 12) * 0.6);
      swingZ.step(dt, s.turn * s.speed * 1.2 + spin);
      // shuttered: an ember glow (a 1 m pool), eased
      shutK += ((shut ? 1 : 0) - shutK) * (1 - Math.exp(-dt * 8));
      const l = hero.light('lantern');
      l.k = 1 - 0.78 * shutK;
      l.radius = 3.4 - 2.2 * shutK;
      glassE.copy(glassBase).multiplyScalar(1 - 0.75 * shutK);
    },
    pose(P, B, s) {
      // the lantern arm: forward, elbow bent, the lantern in front of the hip
      P.r(B.armL, -0.32, 0.1, 0.06);
      P.r(B.foreL, -0.95, 0, 0);
      hang(P, B.lantern, chain, swingX.a, swingZ.a);
    },
  });
}
