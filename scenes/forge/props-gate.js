import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { PBuilder } from './props-mat.js';
import { A, at, box, boxC, cyl, cone, blob, rock, vary, beam, litTop, rivet, signpost, web, chain } from './props-shapes.js';

// The Breach Gate (props): two square piers of dressed basalt on the plan's spots, and between them the big old iron
// gate: its west leaf hangs open on its one top hinge (the bottom one snapped), swung out towards the bridge and sagging
// so its free corner digs into the cinders; the east leaf was torn off and lies in the ash beside the road. One lantern
// on the hinge pier still gutters (someone kept it); its twin on the east pier is dark. The road's signpost (pictures
// only: the town, the pools, the mine, the Great Forge) stands up the road by the Gate Forge.
//
//   buildGate(ctx, M, R, kit, lamps) -> { anchors: { piers, leaf, fallen, sign, hinge }, lamps }

const TAU = Math.PI * 2;

/**
 * a gate leaf in its own frame: the hinge stile at x 0, the leaf along +x (w), from y 0 to h, the face at z 0. Flat
 * iron frame, bars with spear points, a middle and a bottom rail, scrolls in the top panel, rivets at the joints.
 */
function leaf(b, M, P, w, h, seed, opts = {}) {
  // (look round 1, P3: every bar, rail and rivet about twice as thick as before, so they hold 2 px at play zoom)
  const rng = new Rng(seed);
  const rusty = (k) => (rng.chance(k) ? M.rust : M.iron);
  const arch = opts.arch ?? 0.35; // the top rail rises towards the meeting stile
  const topAt = (x) => h - arch + arch * Math.sin((x / w) * (Math.PI / 2));
  // stiles
  b.add(litTop(box(0.17, h + 0.05, 0.12), 0.2), M.iron, A(P, 0.085, 0, 0));
  b.add(litTop(box(0.14, topAt(w) + 0.05, 0.11), 0.2), rusty(0.4), A(P, w - 0.07, 0, 0));
  // rails: bottom, middle, under-top, and the arched top rail in segments
  for (const y of [0.18, h * 0.42]) b.add(litTop(boxC(w, 0.13, 0.1), 0.2), rusty(0.3), A(P, w / 2, y, 0));
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x0 = (w * i) / n, x1 = (w * (i + 1)) / n;
    b.add(litTop(beam([x0, topAt(x0), 0], [x1, topAt(x1), 0], 0.12, 0.14), 0.22), M.iron, P);
    b.add(beam([x0, topAt(x0) - 0.5, 0], [x1, topAt(x1) - 0.5, 0], 0.09, 0.1), rusty(0.35), P);
  }
  // bars every 0.2 m with a spear point (a few bent or gone)
  for (let x = 0.3; x < w - 0.14; x += 0.26) {
    if (rng.chance(0.06)) continue;
    const top = topAt(x) + 0.2;
    const bent = rng.chance(0.12) ? rng.float(-0.18, 0.18) : 0;
    b.add(litTop(box(0.085, top - 0.1, 0.085), 0.18), rusty(0.25), A(P, x, 0.1, 0, 0, 1, bent * 0.3, bent));
    b.add(new THREE.ConeGeometry(0.085, 0.22, 4), M.iron, A(P, x + bent * (top - 0.1) * 0.9, top + 0.02, 0, Math.PI / 4));
  }
  // scrolls in the band under the top rail (pairs of C-curls)
  for (let x = 0.4; x < w - 0.3; x += 0.55) {
    const y = topAt(x) - 0.25;
    for (const s of [-1, 1]) b.add(new THREE.TorusGeometry(0.11, 0.035, 4, 10, Math.PI * 1.3), M.iron, A(P, x + s * 0.11, y, 0, 0, 1, 0, s > 0 ? 0.4 : Math.PI - 0.4 + Math.PI * 0.3));
  }
  // a round boss in the lower panel (no symbol: a plain studded disc)
  b.add(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 12).rotateX(Math.PI / 2), rusty(0.5), A(P, w * 0.55, h * 0.26 + 0.1, 0.04));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    b.add(rivet(0.085), M.iron, A(P, w * 0.55 + Math.cos(a) * 0.17, h * 0.26 + 0.1 + Math.sin(a) * 0.17, 0.08, 0, 1, Math.PI / 2, 0));
  }
  // rivets where the rails meet the stiles and along the rails
  for (const y of [0.18, h * 0.42, h - arch - 0.1]) for (const x of [0.085, w - 0.07]) b.add(rivet(0.095), M.iron, A(P, x, y, 0.07, 0, 1, Math.PI / 2, 0));
  for (const y of [0.18, h * 0.42]) for (let x = 0.56; x < w - 0.3; x += 0.52) b.add(rivet(0.08), M.iron, A(P, x, y, 0.06, 0, 1, Math.PI / 2, 0));
}

export function buildGate(ctx, M, R, kit, lamps) {
  const L = ctx.layout;
  const S = L.SITES;
  const rng = new Rng(7301);
  const pw = S.gatePierW, pe = S.gatePierE;
  if (!pw || !pe) return null;
  const b = R.get(R.at((pw.x + pe.x) / 2, (pw.z + pe.z) / 2));
  // the gate's frame: x from the west pier to the east pier, z out (towards the bridge, south-east)
  const ax = pe.x - pw.x, az = pe.z - pw.z, span = Math.hypot(ax, az);
  const ux = ax / span, uz = az / span; // along the gate
  let ox = uz, oz = -ux; // out of the gate (one of the two normals)
  const road = L.PATHS.find((p) => p.name === 'road');
  {
    // out = towards the bridge (the road's earlier points)
    const mx = (pw.x + pe.x) / 2, mz = (pw.z + pe.z) / 2;
    const br = L.BRIDGE?.gate?.b || { x: 34.7, z: 29.4 };
    if ((br.x - mx) * ox + (br.z - mz) * oz < 0) {
      ox = -ox;
      oz = -oz;
    }
  }
  const ry = Math.atan2(ox, oz); // local +z out, local +x... along -u or +u
  const lx = Math.cos(ry), lz = -Math.sin(ry); // local +x in the world
  const xSign = lx * ux + lz * uz > 0 ? 1 : -1; // +1 when local +x runs west to east
  // (look round 1, P3: the piers a third wider and a little taller, under a heavy cap stone)
  const PW = 1.46, PH = 4.55;
  const piers = [];
  for (const [i, p] of [pw, pe].entries()) {
    const y = kit.H(p.x, p.z);
    const P = at(p.x, y, p.z, ry);
    // a stepped plinth, the shaft in courses, a cornice, a pyramid cap and an iron flame finial
    b.add(vary(box(PW + 0.36, 0.34, PW + 0.36), -0.04), M.stone, A(P, 0, -0.12, 0));
    b.add(vary(box(PW + 0.16, 0.3, PW + 0.16), 0.0), M.blocks, A(P, 0, 0.2, 0));
    b.add(vary(box(PW, PH - 0.85, PW), rng.float(-0.04, 0.02)), M.blocks, A(P, 0, 0.5, 0));
    b.add(litTop(box(PW + 0.2, 0.16, PW + 0.2), 0.14), M.stone, A(P, 0, PH - 0.35, 0));
    b.add(vary(box(PW - 0.1, 0.22, PW - 0.1), 0.02), M.blocks, A(P, 0, PH - 0.2, 0));
    // the cap stone: a thick slab standing well proud of the shaft, its edge chamfered, then the pyramid
    b.add(litTop(box(PW + 0.46, 0.26, PW + 0.46), 0.16), M.stone, A(P, 0, PH + 0.02, 0));
    b.add(litTop(box(PW + 0.3, 0.1, PW + 0.3), 0.18), M.stone, A(P, 0, PH + 0.28, 0));
    b.add(cone((PW + 0.22) * 0.72, 0.5, 4), M.stone, A(P, 0, PH + 0.38, 0, Math.PI / 4));
    // the finial: a squat iron flame on a ball
    const fy = PH + 0.88;
    b.add(blob(0.12, { detail: 0 }), M.iron, A(P, 0, fy - 0.02, 0));
    b.add(new THREE.ConeGeometry(0.12, 0.4, 5), i ? M.rust : M.iron, A(P, 0, fy + 0.26, 0));
    b.add(new THREE.ConeGeometry(0.06, 0.22, 4), M.iron, A(P, 0.08, fy + 0.12, 0, 0, 1, 0, -0.5));
    b.add(new THREE.ConeGeometry(0.06, 0.22, 4), M.iron, A(P, -0.08, fy + 0.12, 0, 0, 1, 0, 0.5));
    // soot streaks down the faces under the cornice (darker blocks), ash heaped at the foot
    for (let k = 0; k < 3; k++) b.add(vary(box(0.24, rng.float(0.8, 1.6), 0.03), -0.22), M.blocks, A(P, rng.float(-0.35, 0.35), PH - 1.9, (PW / 2 + 0.01) * (k % 2 ? 1 : -1)));
    kit.collide({ x: p.x, z: p.z, hw: (PW + 0.36) / 2, hd: (PW + 0.36) / 2, ry: -ry });
    kit.pool({ x: p.x, z: p.z, rx: PW / 2 + 0.45, rz: PW / 2 + 0.45, ry, box: true, lean: 0.3, strength: 0.9 });
    kit.drift(p.x, p.z, 0.75, { k: 1.1 });
    piers.push({ x: p.x, y, z: p.z, top: y + PH + 1.3 });
  }
  // the hinges: straps on each pier's inner face (the west pier's bottom one snapped, its pin still in the stone)
  const inner = (p, s) => [p.x + ux * s * (PW / 2 + 0.02), p.z + uz * s * (PW / 2 + 0.02)];
  const yW = piers[0].y;
  const [hx, hz] = inner(pw, 1);
  for (const [y, broken] of [[0.55, true], [2.85, false]]) {
    b.add(cyl(0.05, 0.05, 0.22, 6), M.iron, at(hx, yW + y - 0.11, hz));
    b.add(boxC(0.22, 0.1, 0.18), M.iron, at(hx - ux * 0.08, yW + y, hz - uz * 0.08, ry));
    if (broken) b.add(boxC(0.3, 0.07, 0.06), M.rust, at(hx + ux * 0.18, yW + y - 0.32, hz + uz * 0.18, ry, 1, 0.3, 0.9));
  }
  // (look round 1, P3) the chain that braced the leaf, hanging off the snapped bottom hinge: from an eye under the
  // top hinge down in a slack loop past the broken strap, its last links in a heap in the cinders
  {
    const e0 = [hx + ux * 0.05, yW + 2.45, hz + uz * 0.05];
    b.add(new THREE.TorusGeometry(0.07, 0.025, 4, 8), M.iron, at(e0[0], e0[1], e0[2], ry + Math.PI / 2));
    const lo = [hx + ux * 0.5 + ox * 0.4, yW + 0.7, hz + uz * 0.5 + oz * 0.4];
    const end = [hx + ux * 0.75 + ox * 0.7, yW + 0.07, hz + uz * 0.75 + oz * 0.7];
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      pts.push([e0[0] + (lo[0] - e0[0]) * t + ox * 0.18 * Math.sin(t * Math.PI), e0[1] + (lo[1] - e0[1]) * t, e0[2] + (lo[2] - e0[2]) * t + oz * 0.18 * Math.sin(t * Math.PI)]);
    }
    pts.push(end, [end[0] + ux * 0.25, yW + 0.05, end[2] + uz * 0.25], [end[0] + ux * 0.1 - ox * 0.18, yW + 0.09, end[2] + uz * 0.1 - oz * 0.18]);
    chain(b, M, pts, 0.2, 7351, M.rust);
    kit.heap(end[0] + ux * 0.1, end[2] + uz * 0.1, 0.3, 0.4);
  }
  const [ex, ez] = inner(pe, -1);
  for (const y of [0.55, 2.85]) {
    b.add(cyl(0.05, 0.05, 0.22, 6), M.rust, at(ex, piers[1].y + y - 0.11, ez));
    b.add(boxC(0.16, 0.08, 0.14), M.rust, at(ex + ux * 0.06, piers[1].y + y, ez + uz * 0.06, ry));
  }

  // ---- the west leaf: hung from its top hinge, swung out towards the bridge, sagging ----
  const gap = span - PW - 0.06;
  const LW = gap / 2 + 0.04, LH = 3.05;
  // (swung 78 degrees out: clear of the road, and turned enough from the default camera's line to show its face; its
  // bottom kicked out away from the road on the one top hinge, the free end sagging)
  const swing = 1.36;
  const sag = 0.11; // the free end's drop (a turn about the leaf's face normal, at the top hinge)
  const roll = -0.3; // the bottom kicked out (a turn about the leaf's long axis, at the top hinge)
  let leafM = null;
  {
    const cs = Math.cos(swing), sn = Math.sin(swing);
    const wx = ux * cs + ox * sn, wz = uz * cs + oz * sn;
    const yaw = Math.atan2(-wz, wx); // local +x along (wx, wz)
    leafM = at(hx, yW + 2.85, hz, yaw, 1, roll, -sag).multiply(at(0, -2.85, 0));
    leaf(b, M, leafM, LW, LH, 7321);
    // the free corner: dug into the cinders, a little heap of ash pushed up against it
    const fc = new THREE.Vector3(LW, 0, 0).applyMatrix4(leafM);
    kit.heap(fc.x, fc.z, 0.35, 0.5);
    // a collider along the leaf
    const mid = new THREE.Vector3(LW / 2, 1, 0).applyMatrix4(leafM);
    kit.collide({ x: mid.x, z: mid.z, hw: LW / 2, hd: 0.12, ry: -yaw });
  }
  const leafAt = (lxl, ly) => new THREE.Vector3(lxl, ly, 0).applyMatrix4(leafM).toArray();
  const leafFree = leafAt(LW, 0);

  // ---- the east leaf: torn off its hinges, thrown out past the road's east side, lying face up in the ash ----
  let fallen = null;
  {
    // the nearest free bed for it outside the gate (2.4 x 3.1 m; it lies flat, so only off the road, the cart track,
    // the egg's crater, the piers and the lava)
    const ct = S.cartTrack;
    const okAt = (x, z) => {
      if (kit.gap(x, z) < 0.15 || L.stairAt(x, z) !== null || L.buildingAt(x, z, 0.4)) return false;
      if (L.lavaAt(x, z) !== null || L.lavaDist(x, z) < 0.3 || L.edgeDist(x, z) < 1.5) return false;
      if (Math.hypot(x - S.eggCrater.x, z - S.eggCrater.z) < 2.2 || (ct && segDist(x, z, ct.a, ct.b) < 1.2)) return false;
      return Math.hypot(x - pw.x, z - pw.z) > 1.2 && Math.hypot(x - pe.x, z - pe.z) > 1.2;
    };
    const mx = (pw.x + pe.x) / 2, mz = (pw.z + pe.z) / 2;
    const cands = [];
    for (let x = mx - 2; x <= mx + 8; x += 0.5) for (let z = mz - 2; z <= mz + 8; z += 0.5) {
      if ((x - mx) * ox + (z - mz) * oz < 1.5) continue;
      cands.push([x, z, Math.hypot(x - mx, z - mz)]);
    }
    cands.sort((a, c) => a[2] - c[2]);
    outer: for (const [cx, cz] of cands) {
      for (const yaw of [0.8, 0.4, 1.2, 2.0, 2.4, 0]) {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        let ok = true;
        for (const [a, d] of [[0, 0], [-1.2, -1.6], [1.2, -1.6], [-1.2, 1.6], [1.2, 1.6], [0, 1.6], [0, -1.6], [1.2, 0], [-1.2, 0]]) {
          if (!okAt(cx + a * c + d * s, cz - a * s + d * c)) { ok = false; break; }
        }
        if (ok) {
          fallen = { x: cx, z: cz, yaw };
          break outer;
        }
      }
    }
    if (fallen) {
      const y = kit.H(fallen.x, fallen.z);
      // lying face up (its face, local z, turned up), tipped a little where it lies on a lump
      // (its top end propped up on a boulder it fell across, so it reads as a gate leaf, not a grate in the ground)
      const P = at(fallen.x, y + 0.34, fallen.z, fallen.yaw, 1, -Math.PI / 2 + 0.24, 0.07).multiply(at(-LW / 2, -LH / 2, 0));
      leaf(b, M, P, LW, LH, 7333, { arch: 0.3 });
      const hi = new THREE.Vector3(LW * 0.55, LH * 0.86, 0).applyMatrix4(P);
      b.add(vary(rock(0.42, 7345, 0.75), -0.04), M.stone, at(hi.x, kit.H(hi.x, hi.z) - 0.02, hi.z, 0.6));
      kit.collide({ x: hi.x, z: hi.z, r: 0.4 });
      // half buried: ash heaped over its foot and along one side
      const c = Math.cos(fallen.yaw), s = Math.sin(fallen.yaw);
      for (let k = 0; k < 4; k++) {
        const t = -0.6 + k * 0.4;
        kit.heap(fallen.x + c * (LW * 0.55) + s * t * LH * 0.5, fallen.z - s * (LW * 0.55) + c * t * LH * 0.5, rng.float(0.32, 0.5), 0.35);
      }
      kit.heap(fallen.x - s * LH * 0.5, fallen.z - c * LH * 0.5, 0.55, 0.3);
      kit.pool({ x: fallen.x, z: fallen.z, rx: LW / 2 + 0.2, rz: LH / 2 + 0.2, ry: fallen.yaw, box: true, lean: 0.1, strength: 0.45 });
      fallen.y = y;
    }
  }

  // ---- the lanterns on the piers' outer faces: the hinge pier's gutters (kept), the east one is dark ----
  // (look round 1, P3: each hangs on a short chain from a scrolled iron bracket, high on the face, the light larger)
  const lampsOut = [];
  for (const [i, p] of [pw, pe].entries()) {
    const x = p.x + ox * (PW / 2 + 0.01), z = p.z + oz * (PW / 2 + 0.01);
    const yb = piers[i].y + 3.25, reach = 0.62;
    const Pb = at(x, yb, z, ry);
    // the bracket: a wall plate, an arm out, a scrolled brace under it, a curl at its end
    b.add(litTop(boxC(0.18, 0.5, 0.06), 0.16), M.iron, A(Pb, 0, -0.12, 0.03));
    b.add(litTop(boxC(0.07, 0.07, reach + 0.04), 0.2), M.iron, A(Pb, 0, 0.08, reach / 2));
    b.add(beam([0, -0.34, 0.05], [0, 0.04, reach * 0.72], 0.05, 0.05), M.iron, Pb);
    b.add(new THREE.TorusGeometry(0.1, 0.022, 3, 10, Math.PI * 1.4), M.iron, A(Pb, 0, -0.05, 0.2, Math.PI / 2, 1, 0, 0.6));
    b.add(new THREE.TorusGeometry(0.05, 0.02, 3, 8, Math.PI * 1.5), M.iron, A(Pb, 0, 0.13, reach + 0.02, Math.PI / 2));
    const hk = [x + ox * (reach - 0.04), yb + 0.04, z + oz * (reach - 0.04)];
    const lamp = lamps?.add({ kind: 'hang', x: hk[0], y: hk[1], z: hk[2], ry, group: 'gate', name: i ? 'gate-east' : 'gate-west', state: i ? false : 'weak', light: { radius: 4.0, intensity: 3.0 }, drop: 0.26, scale: 1.05 });
    if (lamp) lampsOut.push(lamp);
    if (i === 1) web(b, M, at(x, piers[i].y + 2.6, z, ry + Math.PI / 2), 0.34, 9);
  }

  // ---- the road's signpost (pictures only), up the road on its west side by the Gate Forge ----
  let sign = null;
  {
    const f1 = S.forge1;
    // a metre off the road's edge, between the gate and the Gate Forge, on the forge's side
    let [sx, sz] = [f1.x + 3.4, f1.z + 4.2];
    [sx, sz] = kit.clear(sx, sz, 0.75);
    if (L.buildingAt(sx, sz, 0.5)) [sx, sz] = kit.clear(f1.x + 4.2, f1.z + 5.0, 0.75);
    const y = kit.H(sx, sz);
    const to = (q) => {
      const dx = q.x - sx, dz = q.z - sz, d = Math.hypot(dx, dz) || 1;
      return [dx / d, dz / d];
    };
    const bs = R.get(R.at(sx, sz));
    const top = signpost(bs, M, sx, y, sz, [
      { dir: to(S.square), kind: 'anvil' },
      { dir: to(S.quench), kind: 'pools' },
      { dir: to(S.mine), kind: 'cart' },
      { dir: to(S.greatForge), kind: 'flame' },
    ], 7341);
    kit.collide({ x: sx, z: sz, r: 0.22 });
    kit.pool({ x: sx, z: sz, rx: 0.3, rz: 0.28, lean: 0.15, strength: 0.7 });
    kit.drift(sx, sz, 0.25, { k: 0.8 });
    sign = { x: sx, y, z: sz, top };
  }
  return {
    anchors: {
      piers,
      hinge: { x: hx, y: yW + 2.85, z: hz },
      leaf: { free: { x: leafFree[0], y: leafFree[1], z: leafFree[2] }, top: (() => { const p = leafAt(LW * 0.6, LH); return { x: p[0], y: p[1], z: p[2] }; })() },
      fallen,
      sign,
    },
    lamps: lampsOut,
  };
}

function segDist(x, z, a, b) {
  const vx = b[0] - a[0], vz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t);
}
