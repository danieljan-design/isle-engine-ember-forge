import * as THREE from 'three';
import { Rng, clamp, smoothstep } from '../../engine/noise.js';
import { LAYER_SHADOW } from '../../engine/core.js';
import { U } from '../../engine/material.js';
import { PBuilder } from './props-mat.js';
import { A, at, box, boxC, cyl, blob, rock, vary, beam, pole, litTop, rivet, oreCart, cartWheel, CART, chain, basket, crate, barrel } from './props-shapes.js';

// The mine cart line (props; docs/forge/props.md "The rails and the cart"): rails from the cart station in Cinder
// Square up to the Old Mine on the plan's RAILS, a cable incline on its steep middle, its winch at the top.
//
//   - two iron rails on timber sleepers; on the ground a bed of dark slag ballast, where RAILS.trestle(s) says the rails
//     stand over the ground a timber trestle (bents of splayed posts on stone pads, cap beams, cross bracing on the tall
//     ones, stringers under the rails); where a bent would stand in the gully's lava, an iron girder spans to the next;
//   - the incline's haulage cable between the rails on little rollers, from the cart up to a deflection sheave at the
//     top and across to the winch (a timber frame, a drum that turns while the cart rides, a big gear and a crank);
//   - buffer stops at the station end and at the end of a short spur inside the mine's tunnel;
//   - ore carts: the ride cart (props.cart: it waits at the station, E rides it, the smith standing in it like the
//     Monastery's lift cabin), two parked in the mine's tunnel in front of the Old Smith's lost lantern, one tipped on
//     its side by the ore heaps;
//
//   buildRails(ctx, M, R, kit, lamps) -> { cart, anchors, meshes, update(dt), stats() }
//   cart: { group, u, pos, floor, state, at(u), ride(to?), rideAt(t, from?), release(), interactables }

const RIDE = {
  vmax: 2.3, // m/s along the rails
  ramp: 3.2, // s to reach it (and to stop)
  board: 0.8, // s for the smith's step in
  alight: 0.9,
  before: 0.9, // s from aboard to the start
  after: 0.6, // s from the stop to the step out
};
const GAUGE = 0.9;

export function buildRails(ctx, M, R, kit, lamps) {
  const { scene, world, engine } = ctx;
  const L = ctx.layout;
  const RA = L.RAILS;
  if (!RA?.pts?.length) return null;
  const rng = new Rng(9137);
  const len = RA.len;
  const pts = RA.pts;
  // arc lengths of the plan's points
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const planAt = (s) => {
    s = clamp(s, 0, len);
    let i = 0;
    while (i < S.length - 2 && S[i + 1] < s) i++;
    const t = (s - S[i]) / (S[i + 1] - S[i] || 1);
    const a = pts[i], b = pts[i + 1];
    // [x, z, rail top y, dir x, dir z]
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, (b[0] - a[0]) / (S[i + 1] - S[i] || 1), (b[1] - a[1]) / (S[i + 1] - S[i] || 1)];
  };
  // the rail tops: the plan's, raised onto the station's pad where the plan sinks them into it (a smooth max)
  const smax = (a, b, k) => {
    const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1);
    return b + (a - b) * h + k * h * (1 - h);
  };
  const station = L.SITES.cartStation;
  const topAt = (s) => {
    const p = planAt(s);
    if (s > 4.5) return p[2];
    const g = kit.H(p[0], p[1]) + 0.14;
    return smax(p[2], g, 0.25);
  };
  /** the rails' centre at arc length s: [x, y (rail top), z, dx, dz] */
  const railAt = (s, out = [0, 0, 0, 0, 0]) => {
    const p = planAt(s);
    out[0] = p[0];
    out[1] = topAt(s);
    out[2] = p[1];
    // a smoothed direction (over 0.8 m)
    const a = planAt(s - 0.4), b = planAt(s + 0.4);
    const dl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    out[3] = (b[0] - a[0]) / dl;
    out[4] = (b[1] - a[1]) / dl;
    return out;
  };
  const tmp = [0, 0, 0, 0, 0];
  /** a matrix at the rails' frame (s, v across (+ right of the way up), y offset over the rail top), pitched with the grade */
  const AT = (s, v = 0, dy = 0, extra = null) => {
    const p = railAt(s, tmp);
    const nx = -p[4], nz = p[3];
    const g = (topAt(s + 0.3) - topAt(s - 0.3)) / 0.6;
    const m = at(p[0] + nx * v, p[1] + dy, p[2] + nz * v, Math.atan2(p[3], p[4]), 1, -Math.atan(g), 0);
    return extra ? m.multiply(extra) : m;
  };
  const W = (s, v = 0) => {
    const p = railAt(s, tmp);
    return [p[0] - p[4] * v, p[2] + p[3] * v];
  };
  const high = (s) => {
    const p = planAt(s);
    return Math.max(0, topAt(s) - 0.22 - kit.H(p[0], p[1]));
  };
  const bAt = (s) => {
    const p = planAt(s);
    return R.get(R.at(p[0], p[1]));
  };

  // ---- the track: rails, sleepers, ballast, the inner spur ----
  const segLen = 0.6;
  const railSeg = (b, s0, s1, frameAt, top) => {
    for (const side of [-1, 1]) {
      const a = frameAt(s0, side * GAUGE / 2), c = frameAt(s1, side * GAUGE / 2);
      b.add(litTop(beam([a[0], a[1] - 0.045, a[2]], [c[0], c[1] - 0.045, c[2]], 0.07, 0.09), 0.25), M.iron, null);
      b.add(beam([a[0], a[1] - 0.1, a[2]], [c[0], c[1] - 0.1, c[2]], 0.12, 0.03), M.rust, null);
    }
  };
  const P3 = (s, v) => {
    const [x, z] = W(s, v);
    return [x, topAt(s), z];
  };
  for (let s = 0; s < len - 1e-3; s += segLen) railSeg(bAt(s), s, Math.min(len, s + segLen), P3);
  // sleepers every 0.55 m (a few missing on the trestle, some charred), and the ballast bed where the rails lie low
  for (let s = 0.25; s < len - 0.1; s += 0.55) {
    const h = high(s);
    if (h > 0.4 && rng.chance(0.06)) continue;
    const b = bAt(s);
    b.add(vary(boxC(1.38, 0.1, 0.2), rng.float(-0.12, 0.04)), rng.chance(0.2) ? M.charred : M.timber, AT(s, rng.float(-0.03, 0.03), -0.145, at(0, 0, 0, rng.float(-0.04, 0.04))));
    // spikes holding the rails
    for (const sd of [-1, 1]) b.add(box(0.04, 0.04, 0.04), M.iron, AT(s, sd * (GAUGE / 2 + 0.07), -0.1));
    if (h < 0.35) {
      // ballast: a low mound of dark slag gravel under and round the sleeper, with a few lumps
      b.add(vary(boxC(1.7, 0.16, 0.6), rng.float(-0.06, 0.04)), M.slag, AT(s, 0, -0.27));
      if (rng.chance(0.35)) b.add(rock(rng.float(0.05, 0.09), 9300 + Math.round(s * 10), 0.7), M.slag, AT(s, rng.float(-0.85, 0.85), -0.2));
    }
  }

  // ---- the trestle ----
  const bents = [];
  {
    // runs where the rails stand over the ground
    let s = 0.6;
    const want = [];
    while (s < len - 0.3) {
      if (high(s) > 0.32) want.push(s);
      s += 1.5;
    }
    for (const s0 of want) {
      const b = bAt(s0);
      const p = railAt(s0, [0, 0, 0, 0, 0]);
      const capY = p[1] - 0.2 - 0.12; // under the sleepers' stringers
      const feet = [-1, 1].map((sd) => {
        const [x, z] = W(s0, sd * (GAUGE / 2 + 0.42));
        return { x, z, g: kit.H(x, z), lava: L.lavaAt(x, z) !== null || L.lavaDist(x, z) < 0.35 };
      });
      if (feet.some((f) => f.lava)) {
        bents.push({ s: s0, skip: true });
        continue;
      }
      const g = Math.min(feet[0].g, feet[1].g);
      const hgt = capY - g;
      bents.push({ s: s0, skip: false, h: hgt });
      // the cap beam across, the two posts splayed out to the feet, stone pads
      b.add(litTop(boxC(1.9, 0.16, 0.2), 0.16), M.timber, AT(s0, 0, -0.2 - 0.12 - 0.08 - (p[1] - p[1])));
      for (const [k, f] of feet.entries()) {
        const sd = k ? 1 : -1;
        const top = P3(s0, sd * (GAUGE / 2 + 0.05));
        top[1] = capY - 0.1;
        b.add(litTop(beam([f.x, f.g - 0.1, f.z], top, 0.19, 0.19), 0.1), rng.chance(0.15) ? M.charred : M.timber, null);
        b.add(vary(box(0.42, 0.24, 0.42), -0.04), M.stone, at(f.x, f.g - 0.12, f.z, rng.float(0, 1)));
        // an iron strap at the post's head
        b.add(boxC(0.2, 0.08, 0.2), M.rust, at(top[0], top[1] - 0.08, top[2], Math.atan2(p[3], p[4])));
        kit.collide({ x: f.x, z: f.z, r: 0.2 });
        kit.drift(f.x, f.z, 0.2, { k: 0.7 });
      }
      // cross bracing on the taller bents, a sill near the ground
      if (hgt > 1.1) {
        const [fa, fb] = feet;
        const ya = Math.min(capY - 0.35, fa.g + 0.3), yb = Math.min(capY - 0.35, fb.g + 0.3);
        b.add(beam([fa.x, ya, fa.z], [fb.x * 0.88 + fa.x * 0.12, capY - 0.3, fb.z * 0.88 + fa.z * 0.12], 0.08, 0.1), M.weathered, null);
        b.add(beam([fb.x, yb, fb.z], [fa.x * 0.88 + fb.x * 0.12, capY - 0.3, fa.z * 0.88 + fb.z * 0.12], 0.08, 0.1), M.weathered, null);
        if (hgt > 2.6) {
          const ym = (capY + g) / 2;
          b.add(beam([fa.x * 0.95 + fb.x * 0.05, ym, fa.z * 0.95 + fb.z * 0.05], [fb.x * 0.95 + fa.x * 0.05, ym, fb.z * 0.95 + fa.z * 0.05], 0.1, 0.12), M.timber, null);
        }
      }
    }
    // the stringers under the rails along every trestled stretch, and iron girders over the bents skipped for lava
    let i = 0;
    while (i < bents.length) {
      let j = i;
      while (j + 1 < bents.length && bents[j + 1].s - bents[j].s < 1.6) j++;
      const s0 = bents[i].s - 0.75, s1 = bents[j].s + 0.75;
      for (let s = Math.max(0, s0); s < Math.min(len, s1) - 1e-3; s += segLen) {
        const e = Math.min(s1, s + segLen);
        for (const sd of [-1, 1]) {
          const a = P3(s, sd * GAUGE / 2), c = P3(e, sd * GAUGE / 2);
          bAt(s).add(beam([a[0], a[1] - 0.29, a[2]], [c[0], c[1] - 0.29, c[2]], 0.16, 0.16), M.timber, null);
        }
      }
      // over the lava: a riveted iron girder each side under the stringers, deeper than they are
      for (let k = i; k <= j; k++) {
        if (!bents[k].skip) continue;
        let a0 = k, a1 = k;
        while (a0 > i && bents[a0].skip) a0--;
        while (a1 < j && bents[a1].skip) a1++;
        const sa = bents[a0].s, sb = bents[a1].s;
        for (const sd of [-1, 1]) {
          for (let s = sa; s < sb - 1e-3; s += 0.6) {
            const e = Math.min(sb, s + 0.6);
            const a = P3(s, sd * (GAUGE / 2 + 0.02)), c = P3(e, sd * (GAUGE / 2 + 0.02));
            const b = bAt(s);
            b.add(beam([a[0], a[1] - 0.62, a[2]], [c[0], c[1] - 0.62, c[2]], 0.07, 0.56), rng.chance(0.3) ? M.rust : M.iron, null);
            b.add(litTop(beam([a[0], a[1] - 0.36, a[2]], [c[0], c[1] - 0.36, c[2]], 0.18, 0.04), 0.2), M.iron, null);
            b.add(rivet(0.045), M.iron, AT((s + e) / 2, sd * (GAUGE / 2 + 0.06), -0.45, at(0, 0, 0, 0, 1, 0, sd * Math.PI / 2)));
          }
        }
        k = a1;
      }
      i = j + 1;
    }
  }

  // ---- the incline's cable: rollers between the rails, the cable on them (posed every frame), the top sheave ----
  const incline = { s0: 3.6, s1: 31.6 };
  for (let s = incline.s0 + 1.2; s < incline.s1 - 0.5; s += 3.0) {
    const b = bAt(s);
    b.add(boxC(0.34, 0.06, 0.12), M.timber, AT(s, 0, -0.1));
    b.add(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 6).rotateZ(Math.PI / 2), M.rust, AT(s, 0, -0.035));
  }
  // the deflection sheave at the top (a big iron wheel lying flat between the rails), then across to the winch
  const winch = placeWinch();
  function placeWinch() {
    // the first free spot north of the rails at the incline's top (clear of the smelter, the coal heap, the ledge)
    for (const s of [30.2, 29.6, 30.8, 29.0, 31.4]) {
      for (const k of [-2.5, -2.9, -3.3]) {
        const [x, z] = W(s, k);
        if (!kit.free(x, z, 0.9, { path: 0.5 })) continue;
        if (Math.hypot(x - L.SITES.coalHeap.x, z - L.SITES.coalHeap.z) < 2.3) continue;
        if (L.buildingAt(x, z, 1.1)) continue;
        return { s, k, x, z };
      }
    }
    const [x, z] = W(30.2, -2.6);
    return { s: 30.2, k: -2.6, x, z };
  }
  const sheaveS = winch.s;
  {
    const b = bAt(sheaveS);
    b.add(vary(boxC(0.7, 0.12, 0.7), -0.04), M.timber, AT(sheaveS, 0, -0.18));
    b.add(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 14), M.iron, AT(sheaveS, 0, -0.06));
    b.add(new THREE.TorusGeometry(0.28, 0.035, 4, 14).rotateX(Math.PI / 2), M.rust, AT(sheaveS, 0, -0.06));
    b.add(cyl(0.05, 0.05, 0.16, 6), M.iron, AT(sheaveS, 0, -0.08));
  }
  const winchParts = buildWinch(ctx, M, R, kit, winch, railAt(sheaveS, [0, 0, 0, 0, 0]));
  // the cable: from the cart's front coupling along the rails on the rollers to the sheave, then off to the drum
  const cablePts = [];
  for (let s = 0; s <= sheaveS + 1e-6; s += 0.6) {
    const p = P3(Math.min(s, sheaveS), 0);
    cablePts.push({ s: Math.min(s, sheaveS), x: p[0], y: p[1] - 0.04, z: p[2] });
  }
  const sheaveP = cablePts[cablePts.length - 1];
  const drum = winchParts.drum;
  const tail = [sheaveP, { s: sheaveS + 1, x: drum.x, y: drum.y, z: drum.z }];
  const segN = cablePts.length + 2;
  const cylGeo = vary(new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0), 0);
  const cableMesh = new THREE.InstancedMesh(cylGeo, M.chain.real, segN);
  cableMesh.name = 'fprops:rails:cable';
  cableMesh.layers.enable(LAYER_SHADOW);
  cableMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < segN; i++) cableMesh.setColorAt(i, new THREE.Color(0.45, 1, 0));
  if (cableMesh.instanceColor) cableMesh.instanceColor.needsUpdate = true;
  scene.add(cableMesh);
  const ce = cableMesh.instanceMatrix.array;
  const segTo = (i, ax, ay, az, bx, by, bz, r) => {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const l = Math.hypot(dx, dy, dz) || 1e-4;
    dx /= l; dy /= l; dz /= l;
    let qx = dz, qz = -dx;
    let ql = Math.hypot(qx, qz);
    if (ql < 1e-3) { qx = 1; qz = 0; ql = 1; }
    qx /= ql; qz /= ql;
    const zx = -qz * dy, zy = qz * dx - qx * dz, zz = qx * dy;
    const o = i * 16;
    const ext = r * 0.6;
    ce[o] = qx * r; ce[o + 1] = 0; ce[o + 2] = qz * r; ce[o + 3] = 0;
    ce[o + 4] = dx * (l + 2 * ext); ce[o + 5] = dy * (l + 2 * ext); ce[o + 6] = dz * (l + 2 * ext); ce[o + 7] = 0;
    ce[o + 8] = zx * r; ce[o + 9] = zy * r; ce[o + 10] = zz * r; ce[o + 11] = 0;
    ce[o + 12] = ax - dx * ext; ce[o + 13] = ay - dy * ext; ce[o + 14] = az - dz * ext; ce[o + 15] = 1;
  };
  const segOff = (i) => {
    for (let k = 0; k < 16; k++) ce[i * 16 + k] = 0;
  };
  const poseCable = (cs, front) => {
    const r = Math.max(0.025, 0.42 / Math.max(U.uPPU.value, 1));
    let n = 0;
    // from the cart's coupling down onto the rollers, then up the rails
    let prev = front;
    for (const p of cablePts) {
      if (p.s <= cs + 0.35) continue;
      segTo(n++, prev[0], prev[1], prev[2], p.x, p.y, p.z, r);
      prev = [p.x, p.y, p.z];
    }
    segTo(n++, prev[0], prev[1], prev[2], tail[1].x, tail[1].y, tail[1].z, r);
    for (let i = n; i < segN; i++) segOff(i);
    cableMesh.instanceMatrix.needsUpdate = true;
  };

  // ---- buffer stops: at the station end, and at the end of the spur inside the mine ----
  const bufferStop = (b, Pm) => {
    for (const sd of [-1, 1]) {
      b.add(beam([sd * 0.55, -0.24, -0.5], [sd * 0.55, 0.5, 0.0], 0.14, 0.14), M.timber, Pm);
      b.add(box(0.16, 0.74, 0.16), M.timber, Pm.clone().multiply(at(sd * 0.55, -0.24, 0.05)));
      b.add(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 8).rotateX(Math.PI / 2), M.iron, Pm.clone().multiply(at(sd * 0.32, 0.32, 0.22)));
      b.add(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 8).rotateX(Math.PI / 2), M.rust, Pm.clone().multiply(at(sd * 0.32, 0.32, 0.33)));
    }
    b.add(litTop(boxC(1.5, 0.26, 0.2), 0.16), M.weathered, Pm.clone().multiply(at(0, 0.32, 0.08)));
    b.add(vary(boxC(1.0, 0.08, 0.05), -0.04), M.red, Pm.clone().multiply(at(0, 0.32, 0.19)));
  };
  {
    // the station end faces up the line (its buffers towards +s)
    const Pm = AT(0.05, 0, 0, at(0, 0, 0, 0));
    bufferStop(bAt(0), Pm);
    const [x, z] = W(0.05, 0);
    kit.collide({ x, z, hw: 0.8, hd: 0.25, ry: -Math.atan2(railAt(0.05, tmp)[3], railAt(0.05, tmp)[4]) });
  }
  // the spur inside the mine: on from the rails' end along the tunnel, 0.9 m north of its axis (clear of the beam
  // the hammer's haft holds up at the axis), level on the tunnel's floor, to a buffer stop short of the back wall
  const MI = L.MINE;
  const spur = [];
  {
    const e = railAt(len, [0, 0, 0, 0, 0]);
    const d = [-MI.dir[0], -MI.dir[1]];
    const sx = -d[1], sz = d[0]; // across the tunnel, to the north of the way in
    const off = (x, z) => {
      const ox = x - MI.mouth.x, oz = z - MI.mouth.z;
      return ox * sx + oz * sz;
    };
    const o0 = off(e[0], e[2]);
    const N = 13;
    const y = e[1];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const along = 0.15 + t * 6.0;
      const o = o0 + (0.9 - o0) * smoothstep(0, 0.45, t);
      spur.push([e[0] + d[0] * along + sx * (o - o0), y, e[2] + d[1] * along + sz * (o - o0)]);
    }
    const SP = (i, v) => {
      const a = spur[Math.max(0, i - 1)], c = spur[Math.min(spur.length - 1, i + 1)];
      const dl = Math.hypot(c[0] - a[0], c[2] - a[2]) || 1;
      const dx = (c[0] - a[0]) / dl, dz = (c[2] - a[2]) / dl;
      return [spur[i][0] - dz * v, spur[i][1], spur[i][2] + dx * v];
    };
    const b = R.get('mine');
    for (let i = 0; i < spur.length - 1; i++) {
      for (const sd of [-1, 1]) {
        const a = SP(i, sd * GAUGE / 2), c = SP(i + 1, sd * GAUGE / 2);
        b.add(litTop(beam([a[0], a[1] - 0.045, a[2]], [c[0], c[1] - 0.045, c[2]], 0.07, 0.09), 0.25), M.iron, null);
      }
      const m = [(spur[i][0] + spur[i + 1][0]) / 2, (spur[i][2] + spur[i + 1][2]) / 2];
      const yaw = Math.atan2(spur[i + 1][0] - spur[i][0], spur[i + 1][2] - spur[i][2]);
      b.add(vary(boxC(1.38, 0.1, 0.2), rng.float(-0.12, 0.02)), M.timber, at(m[0], y - 0.145, m[1], yaw));
      b.add(vary(boxC(1.6, 0.12, 0.5), -0.06), M.slag, at(m[0], y - 0.26, m[1], yaw));
    }
    const last = spur[spur.length - 1], prev = spur[spur.length - 2];
    const yaw = Math.atan2(last[0] - prev[0], last[2] - prev[2]);
    bufferStop(b, at(last[0], y, last[2], yaw + Math.PI));
    kit.collide({ x: last[0], z: last[2], hw: 0.8, hd: 0.25, ry: -yaw });
  }

  // ---- the parked carts: two coupled on the spur (in front of the lost lantern), one tipped by the ore heaps ----
  const parked = [];
  {
    const b = R.get('mine');
    const put = (i0, fill, seed, rust) => {
      const a = spur[i0], c = spur[i0 + 1];
      const yaw = Math.atan2(c[0] - a[0], c[2] - a[2]);
      const x = (a[0] + c[0]) / 2, z = (a[2] + c[2]) / 2;
      oreCart(b, M, at(x, a[1], z, yaw), fill, seed, { rust });
      kit.collide({ x, z, hw: CART.w / 2 + 0.05, hd: CART.len / 2 + 0.25, ry: -yaw });
      parked.push({ x, y: a[1], z, ry: yaw });
    };
    put(spur.length - 4, 'ore', 31, 0.8);
    put(spur.length - 6, null, 33, 0.3);
    // the tipped cart: on its side in the ash between the ore heaps and the rails, its load spilled
    const h1 = L.SITES.oreHeap1, h2 = L.SITES.oreHeap2;
    let tx = (h1.x + h2.x) / 2 + 0.8, tz = (h1.z + h2.z) / 2 + 1.8;
    if (!kit.free(tx, tz, 0.8, { path: 0.3 })) [tx, tz] = kit.clear(tx, tz, 0.6);
    const ty = kit.H(tx, tz);
    oreCart(b, M, at(tx, ty + CART.w / 2 - 0.02, tz, 0.4, 1, 0, Math.PI / 2 - 0.06), null, 35, { rust: 1 });
    for (let i = 0; i < 9; i++) b.add(rock(rng.float(0.06, 0.12), 9500 + i, 0.75), M.ore, at(tx + Math.cos(0.4) * rng.float(0.3, 1.1), ty + 0.03, tz - Math.sin(0.4) * rng.float(0.3, 1.1) + rng.float(-0.4, 0.4), rng.float(0, 3)));
    kit.collide({ x: tx, z: tz, hw: 0.75, hd: 0.55, ry: -0.4 });
    kit.pool({ x: tx, z: tz, rx: 0.9, rz: 0.65, ry: 0.4, box: true, lean: 0.2, strength: 0.7 });
    parked.push({ x: tx, y: ty, z: tz, ry: 0.4, tipped: true });
  }

  // ---- the ride cart: its own group (it moves); a little hanging lantern on its front corner post ----
  const pb = new PBuilder();
  const cartOut = oreCart(pb, M, at(0, 0, 0), null, 37, { rust: 0.15 });
  // a post at the front corner with a lantern hook (the smith hangs nothing on it: the pot is light enough)
  pb.add(litTop(box(0.05, 0.55, 0.05), 0.2), M.iron, at(CART.w / 2 - 0.04, CART.top, CART.len / 2 - 0.08));
  pb.add(litTop(boxC(0.05, 0.05, 0.22), 0.2), M.iron, at(CART.w / 2 - 0.04, CART.top + 0.53, CART.len / 2 + 0.02));
  // a plank to stand on inside, and a hand rail
  pb.add(vary(boxC(CART.w * 0.72, 0.04, CART.len * 0.8), 0.02), M.weathered, at(0, cartOut.floor + 0.02, 0));
  const cartGroup = pb.build({ name: 'fprops:cart' });
  cartGroup.rotation.order = 'YXZ';
  scene.add(cartGroup);
  const cartLight = engine.addLight({ pos: new THREE.Vector3(), radius: 2.2, color: '#ffb766', intensity: 0, night: true, on: false, seed: 77 });

  // ---- the ride ----
  const sMin = 1.45, sMax = len - 1.1;
  const st = { s: sMin, v: 0, a: 0, phase: 'docked', at: 0, dest: 1, trip: null, hold: 0, rider: false, ride: null, time: 0, held: false, drum: 0 };
  const cart = {
    group: cartGroup,
    pos: new THREE.Vector3(),
    floor: new THREE.Vector3(),
    front: new THREE.Vector3(),
    state: { phase: 'docked', at: 'station', to: null, u: 0, speed: 0, moving: false, rider: false },
    get u() {
      return (st.s - sMin) / (sMax - sMin);
    },
  };
  const NAMES = ['station', 'mine'];
  const sDock = (i) => (i === 0 ? sMin : sMax);
  const yawAt = (s) => {
    const p = railAt(s, tmp);
    return Math.atan2(p[3], p[4]);
  };
  const pitchAt = (s) => Math.atan((topAt(s + CART.axle) - topAt(s - CART.axle)) / (2 * CART.axle));
  const vtmp = new THREE.Vector3();
  function pose() {
    const p = railAt(st.s, tmp);
    const g = cartGroup;
    g.position.set(p[0], (topAt(st.s - CART.axle) + topAt(st.s + CART.axle)) / 2, p[2]);
    g.rotation.set(-pitchAt(st.s), yawAt(st.s), 0, 'YXZ');
    g.updateMatrixWorld(true);
    cart.floor.set(0, cartOut.floor + 0.04, -0.1).applyMatrix4(g.matrixWorld);
    cart.pos.set(0, CART.top * 0.6, 0).applyMatrix4(g.matrixWorld);
    cart.front.set(0, CART.floor - 0.06, CART.len / 2 + 0.26).applyMatrix4(g.matrixWorld);
    cartLight.pos.set(CART.w / 2 - 0.04, CART.top + 0.3, CART.len / 2 + 0.1).applyMatrix4(g.matrixWorld);
    poseCable(st.s, [cart.front.x, cart.front.y, cart.front.z]);
  }
  // a smooth S in speed (the lift's)
  function plan(from, to) {
    const D = Math.abs(to - from);
    const Ta = RIDE.ramp;
    let vm = RIDE.vmax;
    if (D < vm * Ta) vm = D / Ta;
    return { from, to, D, vm, Ta, T: D / vm + Ta, sign: Math.sign(to - from) || 1, tau: 0 };
  }
  const ramp = (x) => x * x * x - (x * x * x * x) / 2;
  function along(tr, tau) {
    const { D, vm, Ta, T } = tr;
    if (tau <= 0) return [0, 0];
    if (tau >= T) return [D, 0];
    if (tau < Ta) {
      const x = tau / Ta;
      return [vm * Ta * ramp(x), vm * x * x * (3 - 2 * x)];
    }
    if (tau < T - Ta) return [(vm * Ta) / 2 + vm * (tau - Ta), vm];
    const x = (T - tau) / Ta;
    return [D - vm * Ta * ramp(x), vm * x * x * (3 - 2 * x)];
  }
  const smith = () => ctx.modules?.characters?.smith || null;
  const controls = () => ctx.modules?.characters?.controls || null;
  // where the rider steps in from and out to at each end: beside the rails, on the walkable side
  const sidePoint = (i) => {
    const s = sDock(i);
    for (const v of [1.25, -1.25, 1.55, -1.55]) {
      const [x, z] = W(s, v);
      if (world.onSurface(x, z) && L.bridgeAt(x, z) === null) return { x, z, y: world.standHeight(x, z) };
    }
    for (const v of [1.25, -1.25, 1.6, -1.6]) {
      const [x, z] = W(s, v);
      if (L.walkable(x, z) && L.lavaDist(x, z) > 1 && !L.buildingAt(x, z, -0.2)) return { x, z, y: world.standHeight(x, z) };
    }
    const [x, z] = W(s, 1.25);
    return { x, z, y: kit.H(x, z) };
  };
  const ends = [sidePoint(0), sidePoint(1)];
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const carryOut = { x: 0, y: 0, z: 0, ry: 0 };
  function carryFn(out) {
    const r = st.ride;
    if (!r) return null;
    const F = cart.floor;
    if (r.phase === 'in' || r.phase === 'out') {
      const k = ease(r.t / r.dur);
      const a = r.phase === 'in' ? r.from : F, b = r.phase === 'in' ? F : r.to;
      out.x = a.x + (b.x - a.x) * k;
      out.z = a.z + (b.z - a.z) * k;
      out.y = a.y + (b.y - a.y) * k + Math.sin(Math.PI * k) * 0.35;
    } else {
      out.x = F.x;
      out.y = F.y;
      out.z = F.z;
    }
    out.ry = r.phase === 'out' ? r.faceOut : yawAt(st.s) + (st.dest === 0 ? Math.PI : 0);
    return out;
  }
  function emit(phase, i) {
    world.emit('cart', { phase, at: NAMES[i], rider: st.rider, x: cart.pos.x, y: cart.pos.y, z: cart.pos.z });
  }
  function board(i) {
    const h = smith();
    if (!h || st.rider || st.phase !== 'docked' || st.at !== i) return false;
    st.rider = true;
    st.ride = { phase: 'in', t: 0, dur: RIDE.board, from: h.pos.clone(), to: null, faceOut: 0 };
    h.ride(carryFn);
    st.phase = 'boarding';
    return true;
  }
  function depart(dest, hold = 0) {
    st.dest = dest;
    st.phase = 'leaving';
    st.hold = hold;
  }
  function arrive(i) {
    st.trip = null;
    st.s = sDock(i);
    st.v = 0;
    st.at = i;
    st.phase = 'docked';
    emit('arrive', i);
    if (st.rider && st.ride) {
      st.ride.phase = 'wait';
      st.ride.t = 0;
    }
  }
  function step(dt) {
    st.time += dt;
    const h = smith();
    const r = st.ride;
    if (r) r.t += dt;
    if (st.rider && h && !h.riding && r && r.phase !== 'in' && r.t > 0.2) {
      // let go when someone else put him down
      st.rider = false;
      st.ride = null;
    }
    switch (st.phase) {
      case 'boarding':
        if (r && r.t >= r.dur) {
          r.phase = 'ride';
          r.t = 0;
          depart(1 - st.at, RIDE.before);
        }
        break;
      case 'docked':
        if (st.rider && r && r.phase === 'wait' && r.t >= RIDE.after) {
          r.phase = 'out';
          r.t = 0;
          r.dur = RIDE.alight;
          const e = ends[st.at];
          r.to = new THREE.Vector3(e.x, e.y, e.z);
          r.faceOut = Math.atan2(e.x - cart.floor.x, e.z - cart.floor.z);
          st.phase = 'alighting';
        }
        break;
      case 'alighting':
        if (r && r.t >= r.dur) {
          st.ride = null;
          st.rider = false;
          st.phase = 'docked';
          h?.ride(null);
        }
        break;
      case 'leaving':
        st.hold -= dt;
        if (st.hold <= 0) {
          const from = st.at >= 0 ? st.at : st.dest === 1 ? 0 : 1;
          st.trip = plan(st.s, sDock(st.dest));
          st.phase = 'moving';
          emit('depart', from);
          st.at = -1;
        }
        break;
      case 'moving': {
        const tr = st.trip;
        tr.tau += dt;
        const [d, v] = along(tr, tr.tau);
        st.s = tr.from + tr.sign * d;
        st.v = tr.sign * v;
        if (tr.tau >= tr.T) arrive(st.dest);
        break;
      }
      default:
        break;
    }
    // the winch's drum turns with the cable (paying out as the cart goes down, winding as it climbs)
    st.drum += (st.v / 0.36) * dt;
    winchParts.turn(st.drum);
    pose();
  }
  function sync() {
    const S0 = cart.state;
    S0.phase = st.phase;
    S0.at = st.at >= 0 ? NAMES[st.at] : null;
    S0.to = st.phase === 'moving' || st.phase === 'leaving' ? NAMES[st.dest] : null;
    S0.u = cart.u;
    S0.speed = st.v;
    S0.moving = st.phase === 'moving';
    S0.rider = st.rider;
    for (let i = 0; i < 2; i++) {
      its[i].enabled = !st.rider && st.phase === 'docked' && st.at === i;
    }
  }
  // E at either end rides it (when it waits there)
  const its = [0, 1].map((i) => {
    const p = railAt(sDock(i), [0, 0, 0, 0, 0]);
    return world.addInteractable({
      id: `props.cart.${NAMES[i]}`, pos: [p[0], p[1] + 0.6, p[2]], r: 1.3, label: 'Ride the cart', icon: 'hand', selfGesture: true,
      onInteract(actor) {
        if (st.phase !== 'docked' || st.at !== i) return false;
        const h = smith();
        if (!h || (actor && actor !== h)) return false;
        return board(i);
      },
    });
  });
  // the ride cart's own collider (it moves with it: a circle round the tub)
  const cartCol = kit.collide({ x: 0, z: 0, r: 0.62 });
  const syncCol = () => {
    cartCol.x = cart.pos.x;
    cartCol.z = cart.pos.z;
    cartCol.enabled = !st.rider;
  };
  pose();
  sync();
  syncCol();

  Object.assign(cart, {
    /** stills: hold the cart at u (0 the station .. 1 the mine), no ride */
    at(u) {
      if (st.rider) return false;
      st.s = sMin + clamp(+u || 0, 0, 1) * (sMax - sMin);
      st.trip = null;
      st.v = 0;
      st.held = true;
      if (u <= 1e-3 || u >= 1 - 1e-3) {
        st.at = u < 0.5 ? 0 : 1;
        st.phase = 'docked';
      } else {
        st.at = -1;
        st.phase = 'held';
      }
      pose();
      sync();
      syncCol();
      return true;
    },
    /** board the smith at the end the cart waits at (or `from`: 'station' | 'mine', moving the cart there) and ride */
    ride(from) {
      const h = smith();
      if (!h || st.rider) return false;
      let i = from === 'mine' || from === 1 ? 1 : from === 'station' || from === 0 ? 0 : st.at >= 0 ? st.at : st.s < (sMin + sMax) / 2 ? 0 : 1;
      if (st.at !== i || st.phase !== 'docked') cart.at(i);
      const e = ends[i];
      const c = controls();
      if (c?.teleport) c.teleport(e.x, e.z, Math.atan2(cart.floor.x - e.x, cart.floor.z - e.z));
      else h.place?.(e.x, e.z);
      st.held = false;
      return board(i);
    },
    /**
     * scrub a ride for captures: where the cart is t seconds after leaving `from` (0 | 'station', 1 | 'mine'), the
     * smith in it when he is played (deterministic: the trip's own curve)
     */
    rideAt(t, from = 0) {
      const i = from === 'mine' || from === 1 ? 1 : 0;
      const tr = plan(sDock(i), sDock(1 - i));
      const [d, v] = along(tr, Math.max(0, t));
      st.trip = null;
      st.s = tr.from + tr.sign * d;
      st.v = tr.sign * v;
      st.dest = 1 - i;
      st.phase = t >= tr.T ? 'docked' : 'held';
      st.at = t >= tr.T ? 1 - i : -1;
      st.drum = (st.s - sMin) / 0.36;
      winchParts.turn(st.drum);
      pose();
      const h = smith();
      if (h && t < tr.T) {
        st.rider = true;
        st.ride = { phase: 'ride', t: 0, dur: 1, from: h.pos.clone(), faceOut: 0 };
        h.ride(carryFn);
      }
      sync();
      syncCol();
      return { s: st.s, u: cart.u, T: tr.T };
    },
    /** let the smith out where he stands and the cart run free again */
    release() {
      const h = smith();
      if (st.rider) {
        st.rider = false;
        st.ride = null;
        h?.ride(null);
      }
      st.held = false;
      if (st.phase === 'held') {
        st.trip = plan(st.s, sDock(st.dest));
        st.phase = 'moving';
      }
      return true;
    },
    /** the trip's length end to end (s) */
    get duration() {
      return plan(sMin, sMax).T;
    },
    ends,
    interactables: its,
  });

  const meshes = [cableMesh, cartGroup, winchParts.drumGroup];
  return {
    cart,
    railAt,
    topAt,
    anchors: {
      rails: { pts: pts.map(([x, z], i) => [x, z, +topAt(S[i]).toFixed(3)]), gauge: GAUGE },
      spur: spur.map(([x, y, z]) => ({ x, y, z })),
      parked,
      winch: { x: winch.x, z: winch.z, y: kit.H(winch.x, winch.z), drum: { ...winchParts.drum } },
      sheave: { x: sheaveP.x, y: sheaveP.y, z: sheaveP.z },
      station: { x: ends[0].x, y: ends[0].y, z: ends[0].z },
      mine: { x: ends[1].x, y: ends[1].y, z: ends[1].z },
      bents: bents.filter((b) => !b.skip).map((b) => ({ s: b.s, h: +b.h.toFixed(2) })),
    },
    meshes,
    update(dt) {
      step(dt);
      sync();
      syncCol();
      const night = U.uLamps?.value ?? 0;
      cartLight.on = st.rider && night > 0.2;
      cartLight.intensity = 1.2;
    },
    stats() {
      return { bents: bents.filter((b) => !b.skip).length, spans: bents.filter((b) => b.skip).length, cable: segN };
    },
  };
}

// ---- the winch ---------------------------------------------------------------------------------------------------

/** a winch at w ({ x, z }) facing the rails (p: the rails' point at the sheave): a timber frame on a skid, a drum with
 *  the cable wound on it (its own group: it turns), a big gear, a pinion and a crank, a brake lever */
function buildWinch(ctx, M, R, kit, w, p) {
  const b = R.get(R.at(w.x, w.z));
  const y = kit.H(w.x, w.z);
  // the drum's axle runs square to the way the cable comes in (from the sheave)
  const yaw = Math.atan2(p[0] - w.x, p[2] - w.z);
  const P = at(w.x, y, w.z, yaw);
  const rng = new Rng(9151);
  // the skid base and the two A-frames (along local x)
  for (const sz of [-1, 1]) b.add(litTop(boxC(2.0, 0.18, 0.22), 0.15), M.timber, A(P, 0, 0.09, sz * 0.55));
  for (const sx of [-1, 1]) b.add(litTop(boxC(0.22, 0.16, 1.4), 0.15), M.weathered, A(P, sx * 0.8, 0.26, 0));
  for (const sx of [-1, 1]) {
    b.add(beam([sx * 0.62, 0.3, -0.5], [sx * 0.62, 1.25, 0], 0.14, 0.14), M.timber, P);
    b.add(beam([sx * 0.62, 0.3, 0.5], [sx * 0.62, 1.25, 0], 0.14, 0.14), M.timber, P);
    b.add(boxC(0.18, 0.16, 0.24), M.iron, A(P, sx * 0.62, 1.2, 0));
  }
  b.add(litTop(boxC(1.46, 0.1, 0.12), 0.16), M.timber, A(P, 0, 1.36, 0));
  // the big gear outside the east frame (its teeth as little blocks) and the crank on a pinion
  const gx = 0.78;
  b.add(new THREE.CylinderGeometry(0.52, 0.52, 0.06, 18).rotateZ(Math.PI / 2), M.iron, A(P, gx, 1.2, 0));
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    b.add(boxC(0.07, 0.08, 0.08), M.rust, A(P, gx, 1.2 + Math.sin(a) * 0.55, Math.cos(a) * 0.55, 0, 1, a, 0));
  }
  for (let i = 0; i < 3; i++) b.add(boxC(0.05, 0.9, 0.06), M.iron, A(P, gx + 0.03, 1.2, 0, 0, 1, (i / 3) * Math.PI, 0));
  b.add(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 10).rotateZ(Math.PI / 2), M.iron, A(P, gx + 0.02, 0.62, 0.36));
  b.add(beam([gx + 0.12, 0.62, 0.36], [gx + 0.12, 0.3, 0.52], 0.05, 0.05), M.iron, P);
  b.add(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 6).rotateZ(Math.PI / 2), M.timber, A(P, gx + 0.24, 0.3, 0.52));
  // the brake lever on the west side
  b.add(beam([-0.85, 0.35, 0.3], [-0.95, 1.45, 0.62], 0.06, 0.06), M.timber, P);
  b.add(new THREE.TorusGeometry(0.42, 0.03, 3, 12, Math.PI).rotateY(Math.PI / 2), M.rust, A(P, -0.7, 1.2, 0));
  // a little lean-to roof of iron sheet over it
  for (const sx of [-1, 1]) b.add(litTop(box(0.1, 1.95, 0.1), 0.12), M.timber, A(P, sx * 1.0, 0, -0.75));
  b.add(vary(boxC(2.4, 0.04, 1.7), -0.08), M.rust, A(P, 0, 1.98, -0.1, 0, 1, 0.28, 0));
  b.add(litTop(boxC(2.4, 0.08, 0.1), 0.16), M.timber, A(P, 0, 1.94, -0.75));
  // ash and a coil of spare cable
  kit.drift(w.x, w.z, 0.8, { k: 0.9 });
  b.add(new THREE.TorusGeometry(0.28, 0.06, 4, 12).rotateX(Math.PI / 2), M.chain, A(P, -0.4, 0.07, 0.95));
  b.add(new THREE.TorusGeometry(0.22, 0.055, 4, 12).rotateX(Math.PI / 2), M.chain, A(P, -0.4, 0.16, 0.95));
  kit.collide({ x: w.x, z: w.z, hw: 1.1, hd: 0.8, ry: -yaw });
  kit.pool({ x: w.x, z: w.z, rx: 1.3, rz: 0.95, ry: yaw, box: true, lean: 0.25, strength: 0.8 });

  // the drum: its own group (it turns about local x)
  const db = new PBuilder();
  db.add(new THREE.CylinderGeometry(0.34, 0.34, 1.0, 14).rotateZ(Math.PI / 2), M.timber, null);
  for (const sx of [-1, 1]) db.add(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 14).rotateZ(Math.PI / 2), M.iron, at(sx * 0.5, 0, 0));
  // the wound cable: rings round the drum
  for (let i = 0; i < 7; i++) db.add(new THREE.TorusGeometry(0.36, 0.035, 4, 14).rotateY(Math.PI / 2), M.chain, at(-0.4 + i * 0.13, 0, 0));
  // a few bolts so the turning shows
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    db.add(boxC(0.1, 0.07, 0.07), M.rust, at(0.53, Math.sin(a) * 0.3, Math.cos(a) * 0.3));
  }
  db.add(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6).rotateZ(Math.PI / 2), M.iron, null);
  const drumGroup = db.build({ name: 'fprops:winch:drum' });
  const holder = new THREE.Group();
  holder.position.set(w.x, y + 1.2, w.z);
  holder.rotation.y = yaw;
  holder.add(drumGroup);
  ctx.scene.add(holder);
  // where the cable leaves the drum (its front, towards the sheave)
  const dz = Math.cos(yaw), dx = Math.sin(yaw);
  const drum = { x: w.x + dx * 0.36, y: y + 1.2 - 0.1, z: w.z + dz * 0.36 };
  return {
    drum,
    drumGroup: holder,
    turn(a) {
      drumGroup.rotation.x = a;
    },
  };
}
