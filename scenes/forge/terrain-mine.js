import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { vnoise, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';

// The Old Mine's rock hood (the plan cuts the tunnel's floor and walls into the west wall; this roofs over its back part,
// the adit under the crest, from L.MINE.open metres in; the front of the cut is open to the sky, Nov 24):
//   - the vault: a lumpy arch from the mouth to the back, its inside the mine's deep warm-dark ramp, darker inwards
//   - the hood: the rock filling the cut above the vault up to the cliff on either side, its top following the slope,
//     its front a rough face round the mouth with a lip over it (the props' timber frame stands just inside)
// caveDark(x, z) darkens the ground under it (terrain's aoAt).

const M0 = L.MINE;
const AX = { x: M0.mouth.x, z: M0.mouth.z };
const DIR = M0.dir; // out of the mine
const LEN = Math.hypot(M0.back.x - M0.mouth.x, M0.back.z - M0.mouth.z) + 0.6;
const OPEN = M0.open ?? 0; // the roof starts here
const SIDE = [-DIR[1], DIR[0]]; // across the tunnel (left looking in)

/** 0..1: how deep under the hood (x, z) is (0 outside the mouth, 1 at the back) */
export function caveDark(x, z) {
  const dx = x - AX.x, dz = z - AX.z;
  const along = -(dx * DIR[0] + dz * DIR[1]); // metres in from the mouth
  const across = Math.abs(dx * SIDE[0] + dz * SIDE[1]);
  if (along < OPEN - 0.6 || across > M0.hw + 0.6) return 0;
  return smoothstep(OPEN - 0.6, OPEN + 1.2, along) * (0.55 + 0.45 * smoothstep(OPEN + 1, LEN, along)) * (1 - smoothstep(M0.hw - 0.2, M0.hw + 0.6, across));
}

/**
 * Over the tunnel: { s (metres in from the mouth), lat (across), crown (the vault's top y there), top (the hood's top
 * y there) } or null off the hood. The basalt columns stand on the vault here (terrain-columns.js), so the cliff over
 * the mouth is columns like the rest of the wall.
 */
export function hoodAt(x, z, heightAt = L.height) {
  const dx = x - AX.x, dz = z - AX.z;
  const s = -(dx * DIR[0] + dz * DIR[1]);
  const lat = dx * SIDE[0] + dz * SIDE[1];
  const W = M0.hw + 0.12 + 0.9;
  if (s < OPEN - 0.2 || s > LEN || Math.abs(lat) > W) return null;
  const at = (l) => {
    const px = AX.x - DIR[0] * s + SIDE[0] * l, pz = AX.z - DIR[1] * s + SIDE[1] * l;
    return heightAt(px, pz);
  };
  const hr = at(M0.hw + 2.7), hl = at(-(M0.hw + 2.7));
  const t = (W - lat) / (2 * W);
  const crown = M0.floorY + M0.h * Math.sqrt(Math.max(0, 1 - (lat / (M0.hw + 0.12)) ** 2)) + 0.25;
  const top = Math.max(M0.floorY + M0.h + 0.7, lerp(hr, hl, t) + 0.1);
  return { s, lat, crown, top };
}

/** Build the vault and the hood. Returns { group, tris, colliders } */
export function buildMine(M, { heightAt = L.height } = {}) {
  const NS = 14; // stations along the tunnel
  const NA = 11; // around the vault
  const RW = M0.hw + 0.12; // the vault's half width at its springing
  const RH = M0.h; // its rise over the floor
  const fy = M0.floorY;
  const inner = [], outer = [], innerC = [], outerC = [];
  const P = (s, lat, up) => [AX.x - DIR[0] * s + SIDE[0] * lat, fy + up, AX.z - DIR[1] * s + SIDE[1] * lat];
  // the cliff's height either side of the cut at station s (outside the plan's carve): [right, left]
  const sideH = (s) => {
    const a = P(s, M0.hw + 2.7, 0), b = P(s, -(M0.hw + 2.7), 0);
    return [heightAt(a[0], a[2]), heightAt(b[0], b[2])];
  };
  const rows = [];
  for (let i = 0; i <= NS; i++) {
    const s = OPEN + (i / NS) * (LEN - OPEN);
    const lump = (a, k) => (vnoise(s * 1.3 + a * 3, a * 2 + k, 1501 + k) - 0.5);
    const ring = [];
    for (let j = 0; j <= NA; j++) {
      const a = (j / NA) * Math.PI; // 0 right foot .. PI left foot
      const r = 1 + lump(a, 0) * 0.16;
      const lat = Math.cos(a) * RW * r;
      const up = Math.sin(a) * RH * (1 + lump(a, 1) * 0.12) - (j === 0 || j === NA ? 0.15 : 0);
      ring.push(P(s, lat, up));
    }
    const [hr, hl] = sideH(s);
    const crown = fy + RH + 0.7 + lump(0.5, 2) * 0.4;
    // the hood's top across the cut runs from the cliff on one side to the cliff on the other (never under the vault)
    rows.push({ s, ring, hr: Math.max(crown, hr + 0.1), hl: Math.max(crown, hl + 0.1) });
  }
  // the vault (seen from inside): quads between rings, the light darker inwards
  const quad = (arr, col, a, b, c, d, la, lb) => {
    arr.push(...a, ...b, ...c, ...a, ...c, ...d);
    col.push(la, 0, 0, la, 0, 0, lb, 0, 0, la, 0, 0, lb, 0, 0, lb, 0, 0);
  };
  for (let i = 0; i < NS; i++) {
    const A = rows[i], B = rows[i + 1];
    const la = 0.5 - smoothstep(OPEN, LEN, A.s) * 0.16, lb = 0.5 - smoothstep(OPEN, LEN, B.s) * 0.16;
    for (let j = 0; j < NA; j++) quad(inner, innerC, A.ring[j], A.ring[j + 1], B.ring[j + 1], B.ring[j], la, lb);
  }
  // the hood's outside: from each foot up the side to the top, across the top (lumpy), the face at the mouth
  for (let i = 0; i < NS; i++) {
    const A = rows[i], B = rows[i + 1];
    const prof = (R) => {
      const out = [];
      const wTop = RW + 0.9;
      const n = 6;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const lat = lerp(wTop, -wTop, t);
        const bump = (vnoise(R.s * 0.9 + t * 4, 3, 1511) - 0.5) * 0.5 + Math.sin(t * Math.PI) * 0.3;
        out.push(P(R.s, lat, lerp(R.hr, R.hl, t) - fy + bump));
      }
      return out;
    };
    const pa = prof(A), pb = prof(B);
    for (let k = 0; k < pa.length - 1; k++) quad(outer, outerC, pa[k], pb[k], pb[k + 1], pa[k + 1], 0.52, 0.52);
    // the two sides, from the top's edge down into the cut's wall (mostly hidden in it)
    for (const [k, foot] of [[0, 0], [pa.length - 1, NA]]) {
      const fa = A.ring[foot], fb = B.ring[foot];
      const lo = (p) => [p[0] + SIDE[0] * (k === 0 ? 0.9 : -0.9), p[1] - 0.6, p[2] + SIDE[1] * (k === 0 ? 0.9 : -0.9)];
      if (k === 0) quad(outer, outerC, lo(fa), lo(fb), pb[k], pa[k], 0.42, 0.48);
      else quad(outer, outerC, pa[k], pb[k], lo(fb), lo(fa), 0.48, 0.42);
    }
  }
  // the face round the mouth: from the arch's edge out to the hood's top, with a lip leaning out over the opening
  {
    const R = rows[0];
    const out = (p, k) => [p[0] + DIR[0] * k, p[1], p[2] + DIR[1] * k];
    const n = R.ring.length;
    for (let j = 0; j < n - 1; j++) {
      const a = R.ring[j], b = R.ring[j + 1];
      const ta = (j / (n - 1)), tb = ((j + 1) / (n - 1));
      const wTop = RW + 0.9;
      const A2 = P(0, lerp(wTop, -wTop, ta), lerp(R.hr, R.hl, ta) - fy + 0.1), B2 = P(0, lerp(wTop, -wTop, tb), lerp(R.hr, R.hl, tb) - fy + 0.1);
      const lipA = out([lerp(a[0], A2[0], 0.3), lerp(a[1], A2[1], 0.3) + 0.1, lerp(a[2], A2[2], 0.3)], 0.35);
      const lipB = out([lerp(b[0], B2[0], 0.3), lerp(b[1], B2[1], 0.3) + 0.1, lerp(b[2], B2[2], 0.3)], 0.35);
      // (the face above the lip is the columns standing on the vault: terrain-columns.js)
      quad(outer, outerC, b, a, lipA, lipB, 0.4, 0.5);
      void A2; void B2;
    }
  }
  const mk = (pos, col, mat, name, flipToward) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    // face the normals the right way: the vault's towards the axis, the hood's away from it
    const p = g.attributes.position, nn = g.attributes.normal;
    for (let t = 0; t < p.count; t += 3) {
      const mx = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3, my = (p.getY(t) + p.getY(t + 1) + p.getY(t + 2)) / 3, mz = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
      const dx = mx - AX.x, dz = mz - AX.z;
      const along = -(dx * DIR[0] + dz * DIR[1]);
      const cx = AX.x - DIR[0] * along, cz = AX.z - DIR[1] * along;
      let ox = mx - cx, oy = my - fy - 0.6, oz = mz - cz;
      if (along < OPEN + 0.05 && flipToward === 'out') { ox += DIR[0] * 2; oz += DIR[1] * 2; }
      const nx = nn.getX(t), ny = nn.getY(t), nz = nn.getZ(t);
      let dot = nx * ox + ny * oy + nz * oz;
      if (flipToward === 'in') dot = -dot;
      if (dot < 0) {
        for (let q = 0; q < 3; q++) nn.setXYZ(t + q, -nn.getX(t + q), -nn.getY(t + q), -nn.getZ(t + q));
        for (const arr of [p.array, g.attributes.color.array]) for (let q = 0; q < 3; q++) { const tmp = arr[(t + 1) * 3 + q]; arr[(t + 1) * 3 + q] = arr[(t + 2) * 3 + q]; arr[(t + 2) * 3 + q] = tmp; }
      }
    }
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.layers.enable(LAYER_SHADOW);
    return m;
  };
  const group = new THREE.Group();
  group.name = 'terrain:mine';
  group.add(mk(inner, innerC, M.mineIn, 'terrain:mineVault', 'in'));
  group.add(mk(outer, outerC, M.hood, 'terrain:mineHood', 'out'));
  // colliders along the tunnel's walls (the plan's walls are steep but walkable at their foot)
  const colliders = [];
  for (let s = 0.5; s < LEN; s += 1.2) {
    // (the open cut's south side is a low sloping flank now: colliders on the north wall only there)
    for (const side of s < OPEN ? [-1] : [-1, 1]) {
      const p = P(s, side * (M0.hw + 0.25), 0);
      colliders.push({ x: p[0], z: p[2], r: 0.45 });
    }
  }
  return { group, colliders, tris: (inner.length + outer.length) / 9 };
}

export { clamp, hash2 };
