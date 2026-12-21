import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { instances } from '../../engine/geo.js';
import { Rng, vnoise, hash2, smoothstep, clamp, lerp } from '../../engine/noise.js';
import * as L from './layout.js';

// The Lowlands' built and cut ground (DESIGN 12, Nov 30):
//   - the Old Lava Tube's roof: where the spur stands over the tube, spans of rock arch over the plan's cut (an arched
//     underside, a top that follows the spur as it stood before the cut), broken by skylights so the camera at az 45
//     sees the floor (cut-away, like the Crypt's rooms); a dark inner face, the roof's rock outside
//   - the quays' kerbs: big basalt blocks along the quays' edges over the lagoon and the harbour river (like the
//     causeway's), a bollard-sized block now and then left proud for the props to dress
// Both are instanced or merged per lobe and culled with their bounds.

/**
 * (look round 2, R2-T3) the Old Lava Tube's roof: one lumpy basalt half-pipe from portal to portal (where the spur
 * stands 2 m over the floor, a metre on), 0.6 to 1 m thick over the arch and proud of the spur where the spur is low,
 * broken by ragged skylights (holes with lit rims: the rock's cut face between the roof's top and its underside).
 * { s0, s1, holes: [{ s, u, ls, lu }] } in metres along the tube (s) and across it (u, -1..1 over the arch)
 */
export const TUBE_ROOF = (() => {
  const T = L.TUBE;
  const len = L.polylineLength(T.pts);
  const P2 = T.pts.map(([x, z]) => [x, z]);
  let a = null, b = null;
  for (let s = 0; s <= len; s += 0.25) {
    const p = L.pointAlong(T.pts, s);
    if (L.tubeRoofAt(p[0], p[1]) - p[2] >= 2.0) { if (a === null) a = s; b = s; }
  }
  const s0 = Math.max(0.6, (a ?? len * 0.4) - 1.2), s1 = Math.min(len - 0.6, (b ?? len * 0.6) + 1.2);
  const n = Math.max(2, Math.round((s1 - s0) / 6.5));
  const holes = [];
  for (let k = 0; k < n; k++) {
    const c = s0 + ((k + 0.5) / n) * (s1 - s0) + (hash2(k, 3, 1411) - 0.5) * 1.2;
    holes.push({ s: c, u: (hash2(k, 5, 1413) - 0.5) * 0.5, ls: 1.1 + hash2(k, 7, 1415) * 0.7, lu: 0.5 + hash2(k, 9, 1417) * 0.3 });
  }
  return { s0, s1, holes, P2, len };
})();
/**
 * the tube's roof spans: [{ s0, s1 }] (metres along the tube) between the portals, minus the skylights (look round 2:
 * one roof from portal to portal, the skylights ragged holes in it; flora hangs its roots from these spans' rims)
 */
export function planTubeRoof() {
  const R = TUBE_ROOF;
  const cuts = R.holes.map((h) => [h.s - h.ls * 0.8, h.s + h.ls * 0.8]).sort((a, b) => a[0] - b[0]);
  const spans = [];
  let a = R.s0;
  for (const [c0, c1] of cuts) { if (c0 - a >= 1.0) spans.push({ s0: a, s1: c0 }); a = Math.max(a, c1); }
  if (R.s1 - a >= 1.0) spans.push({ s0: a, s1: R.s1 });
  return spans;
}
/** (R2-T3) over 0.5 inside one of the roof's skylights (s along the tube, u across, -1..1 over the arch) */
export function tubeHoleAt(s, u) {
  let best = 0;
  for (const h of TUBE_ROOF.holes) {
    const e = Math.hypot((s - h.s) / h.ls, (u - h.u) / h.lu);
    if (e > 1.8) continue;
    const a = Math.atan2(u - h.u, s - h.s);
    const v = 0.5 + (1 - e) * 0.7 + (vnoise(Math.cos(a) * 1.8 + h.s, Math.sin(a) * 1.8 + 3, 1419) - 0.5) * 0.45 + (vnoise(s * 3.1, u * 4.3, 1421) - 0.5) * 0.12;
    best = Math.max(best, v);
  }
  return best;
}
/** (R2-T3) how much of the day reaches the tube's floor at (x, z): 1 open, 0 deep under the roof (the floor's shade) */
export function tubeShadeAt(x, z) {
  const R = TUBE_ROOF;
  const q = L.nearestOnPolyline(R.P2, x, z);
  if (q.d > L.TUBE.hw + 0.8) return 1;
  const under = smoothstep(R.s0 - 1.5, R.s0 + 1.5, q.s) * (1 - smoothstep(R.s1 - 1.5, R.s1 + 1.5, q.s));
  if (under <= 0) return 1;
  // under a skylight the day falls in (offset a little down the light, the floor being 3.4 m under the hole)
  const u = ((x - L.pointAlong(L.TUBE.pts, q.s)[0]) * -q.dz + (z - L.pointAlong(L.TUBE.pts, q.s)[1]) * q.dx) / (L.TUBE.hw + 0.5);
  const lit = smoothstep(0.35, 0.7, tubeHoleAt(q.s, u * 0.8));
  return 1 - under * (1 - lit * 0.8);
}

/** the roof's meshes: the rock (top, flanks, the skylights' rims, the portals' faces) and the dark inside; roots */
export function buildTubeRoof(M) {
  const T = L.TUBE;
  const R = TUBE_ROOF;
  const W = T.hw + 0.5;
  const out = [], inn = [];
  const outC = [], innC = [];
  const DS = 0.4;
  const US = [-1.5, -1.25, -1.0, -0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.25, 1.5];
  const rows = [];
  for (let s = R.s0; s <= R.s1 + 1e-6; s += DS) rows.push(Math.min(s, R.s1));
  const frame = (s) => {
    const p = L.pointAlong(T.pts, s);
    const q = L.nearestOnPolyline(R.P2, p[0], p[1]);
    return { x: p[0], z: p[1], fy: p[2], nx: -q.dz, nz: q.dx, tx: q.dx, tz: q.dz };
  };
  // a vertex at (s, u): its top and its underside (null off the arch), the portals' rows ragged along the tube
  const at = (s, u, end) => {
    const F = frame(s);
    let ds = 0;
    if (end) ds = end * (0.25 + vnoise(u * 2.7 + end * 5, s, 1423) * 0.9);
    const x = F.x + F.nx * u * W + F.tx * ds, z = F.z + F.nz * u * W + F.tz * ds;
    const au = Math.min(1, Math.abs(u));
    const lump = (vnoise(x * 0.9 + 3, z * 0.9 - 1, 1425) - 0.5) * 0.45 + (vnoise(x * 2.4, z * 2.4 + 7, 1427) - 0.5) * 0.16;
    const thick = 0.65 + 0.35 * vnoise(x * 0.5, z * 0.5, 1429);
    const arch = F.fy + T.h - au * au * 1.1;
    const ground = L.height(x, z);
    let top = Math.max(L.tubeRoofAt(x, z), arch + thick) + lump;
    if (Math.abs(u) > 1) top = Math.max(ground - 0.15, top + (ground - 0.15 - top) * smoothstep(1.0, 1.5, Math.abs(u)));
    const under = Math.abs(u) <= 1 ? arch + (vnoise(s * 0.9, u * 3 + 1, 1401) - 0.5) * 0.3 : null;
    return { x, z, top, under, s, u };
  };
  // a triangle wound so its face points the wanted way (want(nx, ny, nz) true), with its light shift
  const face = (arr, C, P, want, sh) => {
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2];
    const vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ord = want(nx, ny, nz) ? [0, 1, 2] : [0, 2, 1];
    for (const o of ord) { arr.push(P[o][0], P[o][1], P[o][2]); C.push(0.5 + sh, 0, 0); }
  };
  const UP = (nx, ny) => ny >= 0, DOWN = (nx, ny) => ny <= 0;
  const tri = (arr, C, a, b, c, ya, yb, yc, sh) => face(arr, C, [[a.x, ya, a.z], [b.x, yb, b.z], [c.x, yc, c.z]], arr === inn ? DOWN : UP, sh);
  // the arch's surfaces, clipped round the skylights (a hole's field over 0.5 is open)
  const holeF = (v) => (Math.abs(v.u) <= 1.0 ? tubeHoleAt(v.s, v.u) : 0);
  const mix = (a, b) => {
    const fa = holeF(a), fb = holeF(b);
    const t = clamp((0.5 - fa) / (fb - fa || 1e-6));
    const s = a.s + (b.s - a.s) * t, u = a.u + (b.u - a.u) * t;
    return at(s, u, 0);
  };
  const grid = rows.map((s, i) => US.map((u) => at(s, u, i === 0 ? -1 : i === rows.length - 1 ? 1 : 0)));
  const rimSeg = [];
  const clipTri = (A, B, Cc) => {
    const vs = [A, B, Cc];
    const keep = vs.map((v) => holeF(v) <= 0.5);
    if (!keep[0] && !keep[1] && !keep[2]) return;
    const poly = [], edge = [];
    for (let k = 0; k < 3; k++) {
      const p = vs[k], q = vs[(k + 1) % 3];
      const pk = holeF(p) <= 0.5, qk = holeF(q) <= 0.5;
      if (pk) poly.push(p);
      if (pk !== qk) { const m = mix(p, q); poly.push(m); edge.push(m); }
    }
    for (let k = 1; k < poly.length - 1; k++) {
      const a = poly[0], b = poly[k], c = poly[k + 1];
      tri(out, outC, a, c, b, a.top, c.top, b.top, (hash2(Math.round(a.s * 3), Math.round(a.u * 5), 1431) - 0.5) * 0.05);
      if (a.under !== null && b.under !== null && c.under !== null) tri(inn, innC, a, b, c, a.under, b.under, c.under, 0);
    }
    if (edge.length === 2) rimSeg.push(edge);
  };
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < US.length - 1; k++) {
      const a = grid[i][k], b = grid[i + 1][k], c = grid[i][k + 1], d = grid[i + 1][k + 1];
      if (Math.abs(US[k]) < 1 - 1e-6 || Math.abs(US[k + 1]) < 1 - 1e-6) {
        clipTri(a, b, c);
        clipTri(b, d, c);
      } else {
        // the flanks: the roof's sides falling to the spur's ground (no underside, no holes)
        tri(out, outC, a, c, b, a.top, c.top, b.top, -0.03);
        tri(out, outC, b, c, d, b.top, c.top, d.top, -0.03);
      }
    }
  }
  // the skylights' rims: the rock's cut face from the top down to the underside, lit a step (they catch the sun)
  for (const [p, q] of rimSeg) {
    if (p.under === null || q.under === null) continue;
    // facing into the skylight (towards the nearest hole's middle)
    const ms = (p.s + q.s) / 2, mu = (p.u + q.u) / 2;
    let hb = R.holes[0];
    for (const h of R.holes) if (Math.abs(h.s - ms) < Math.abs(hb.s - ms)) hb = h;
    const c = at(hb.s, hb.u, 0);
    const mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
    const toward = (nx, ny, nz) => nx * (c.x - mx) + nz * (c.z - mz) >= 0;
    face(out, outC, [[p.x, p.top, p.z], [q.x, q.under, q.z], [q.x, q.top, q.z]], toward, 0.09);
    face(out, outC, [[p.x, p.top, p.z], [p.x, p.under, p.z], [q.x, q.under, q.z]], toward, 0.09);
    void mu;
  }
  // the portals: the arch's rough faces at both ends (facing out of the tube), the dark inside behind them
  for (const [R0, sgn] of [[grid[0], -1], [grid[grid.length - 1], 1]]) {
    const F = frame(R0[0].s);
    const outw = (nx, ny, nz) => (nx * F.tx + nz * F.tz) * sgn >= 0;
    for (let k = 0; k < US.length - 1; k++) {
      const a = R0[k], b = R0[k + 1];
      if (a.under === null || b.under === null) continue;
      face(out, outC, [[a.x, a.under, a.z], [b.x, b.under, b.z], [b.x, b.top, b.z]], outw, -0.03);
      face(out, outC, [[a.x, a.under, a.z], [b.x, b.top, b.z], [a.x, a.top, a.z]], outw, -0.03);
    }
  }
  const group = new THREE.Group();
  group.name = 'terrain:tubeRoof';
  const mk = (arr, C, mat, name, both) => {
    if (!arr.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.layers.enable(LAYER_SHADOW);
    group.add(m);
    return m;
  };
  mk(out, outC, M.hood, 'terrain:tubeRoof:rock');
  mk(inn, innC, M.mineIn, 'terrain:tubeRoof:inside');
  // (the roots hanging through the skylights are flora's: flora-lowlands.js reads planTubeRoof)
  return { group, tris: (out.length + inn.length) / 9, holes: R.holes };
}

/**
 * The geysers' and ember vents' mouths (L.MOUTHS, cut into the ground by the plan): a rough lip of stones round each
 * (sinter-pale knobs round a geyser, scorched basalt round a vent), a disc deep in each pit (a vent's breathes an
 * ember glow; a geyser's is wet and dark). Returns { group, mouths: [{ kind, x, y (the mouth's rim), z, r (the pit),
 * floor (the pit's bottom), big }] }: the lava builder's jets and the folk builder's cinderlings come out of these.
 */
export function buildMouths(M, heightAt, geoStone) {
  const rng = new Rng(151);
  const group = new THREE.Group();
  group.name = 'terrain:mouths';
  const lips = { geyser: [], vent: [] };
  const spatter = [];
  const discs = { glow: [], dark: [] };
  const mouths = [];
  // (look round 2, R2-T2) the vents' inner lips glow: a band draped down the pit's wall just under the rim (the
  // brightest at its top), so a pixel or two of ember shows round the dark hole from any side
  const lipP = [], lipC = [];
  for (const m of L.MOUTHS) {
    const rimY = heightAt(m.x + m.pit * 1.4, m.z);
    const floor = heightAt(m.x, m.z) + 0.05;
    mouths.push({ kind: m.kind, x: m.x, y: +rimY.toFixed(2), z: m.z, r: m.pit, floor: +floor.toFixed(2), big: !!m.big });
    if (m.kind === 'vent') {
      // a lumpy rim of scoria clumps, spatter bombs strewn down the cone's flanks and past its foot
      for (let k = 0; k < 11; k++) {
        const a = (k / 11) * Math.PI * 2 + rng.float(-0.2, 0.2);
        const rr = m.pit * rng.float(1.2, 1.75);
        const x = m.x + Math.cos(a) * rr, z = m.z + Math.sin(a) * rr;
        const sz = rng.float(0.16, 0.34);
        lips.vent.push({ x, y: heightAt(x, z) - sz * 0.35, z, ry: rng.float(0, Math.PI * 2), s: [sz, sz * rng.float(0.5, 0.9), sz * rng.float(0.8, 1.3)], light: rng.float(-0.08, 0.04) });
      }
      for (let k = 0; k < 16; k++) {
        const a = rng.float(0, Math.PI * 2);
        const rr = m.pit * 2 + Math.pow(rng.next(), 0.7) * (m.r * 1.5 - m.pit * 2);
        const x = m.x + Math.cos(a) * rr, z = m.z + Math.sin(a) * rr;
        const sz = rng.float(0.06, 0.2) * (1.2 - rr / (m.r * 1.6));
        spatter.push({ x, y: heightAt(x, z) - sz * 0.3, z, ry: rng.float(0, Math.PI * 2), s: [sz, sz * rng.float(0.45, 0.8), sz * rng.float(0.9, 1.4)], light: rng.float(-0.06, 0.06) });
      }
      const N = 18;
      const ring = [];
      for (let k = 0; k <= N; k++) {
        const a = (k / N) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const r1 = m.pit * 1.0, r0 = m.pit * 0.86;
        const x1 = m.x + ca * r1, z1 = m.z + sa * r1, x0 = m.x + ca * r0, z0 = m.z + sa * r0;
        ring.push([[x1, heightAt(x1, z1) + 0.02, z1], [x0, heightAt(x0, z0) + 0.02, z0]]);
      }
      for (let k = 0; k < N; k++) {
        const [a1, a0] = ring[k], [b1, b0] = ring[k + 1];
        // facing up and in (towards the pit's middle)
        lipP.push(...a1, ...b0, ...b1, ...a1, ...a0, ...b0);
        for (let q = 0; q < 6; q++) lipC.push(0.5, 0, 0);
      }
    } else {
      // the geyser: pale sinter knobs round the pool's rim
      const n = m.big ? 12 : 8;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + rng.float(-0.2, 0.2);
        const rr = m.pit * rng.float(1.1, 1.4);
        const x = m.x + Math.cos(a) * rr, z = m.z + Math.sin(a) * rr;
        const sz = rng.float(0.1, 0.2);
        lips.geyser.push({ x, y: heightAt(x, z) - sz * 0.35, z, ry: rng.float(0, Math.PI * 2), s: [sz, sz * rng.float(0.5, 0.8), sz * rng.float(0.8, 1.2)], light: rng.float(0.0, 0.1) });
      }
    }
    // the vent's ember deep in its pit; the geyser's pool of dark water a little under its rim
    if (m.kind === 'vent') discs.glow.push({ x: m.x, y: floor + 0.08, z: m.z, rx: -Math.PI / 2, s: m.pit * 1.05 });
    else discs.dark.push({ x: m.x, y: floor + (rimY - floor) * 0.72, z: m.z, rx: -Math.PI / 2, s: m.pit * 1.12 });
  }
  if (lips.vent.length) group.add(cellInstances(geoStone, M.bomb, lips.vent, { name: 'terrain:ventLips' }, 60));
  if (spatter.length) group.add(cellInstances(geoStone, M.bomb, spatter, { name: 'terrain:ventSpatter', castShadow: false }, 60));
  if (lips.geyser.length) group.add(cellInstances(geoStone, M.sinter, lips.geyser, { name: 'terrain:geyserLips' }, 60));
  const disc = new THREE.CircleGeometry(1, 12);
  if (discs.glow.length) group.add(cellInstances(disc, M.tubeGlow, discs.glow, { name: 'terrain:ventGlow', castShadow: false }, 60));
  if (discs.dark.length) group.add(cellInstances(disc, M.pool || M.tubeDark, discs.dark, { name: 'terrain:geyserPits', castShadow: false }, 60));
  if (lipP.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lipP, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const lm = new THREE.Mesh(g, M.ventLip || M.tubeGlow);
    lm.name = 'terrain:ventLip';
    group.add(lm);
  }
  return { group, mouths };
}

/**
 * (look round 2, R2-T7) the chain bridge's landing on the Ashwood's rim: an anchor ledge of rough basalt blocks either
 * side of the track's end (the props' posts stand in it), stepping down over the rim's edge, and rubble along the
 * notch the track cuts, so the rim there is broken rock, not a flat panel. [{ x, y, z, ry, s, light }]
 */
export function planLanding(heightAt, seed = 157) {
  const rng = new Rng(seed);
  const B = L.BRIDGES.find((b) => b.name === 'chain');
  const out = [];
  if (!B) return out;
  const P = L.PATHS.find((p) => p.name === 'ashwoodWalk');
  const last = P.pts[P.pts.length - 1], prev = P.pts[P.pts.length - 2];
  let dx = last[0] - prev[0], dz = last[1] - prev[1];
  const dl = Math.hypot(dx, dz) || 1;
  dx /= dl; dz /= dl;
  const nx = -dz, nz = dx;
  for (let k = 0; k < 34; k++) {
    // along the last 5 m of the track and a metre past its end, either side, out from its edge
    const t = rng.float(-5.5, 1.2), side = rng.next() < 0.5 ? -1 : 1;
    const off = P.w + 0.45 + Math.pow(rng.next(), 1.6) * 2.4;
    const x = last[0] + dx * t + nx * off * side, z = last[1] + dz * t + nz * off * side;
    if (L.edgeDist(x, z) < -0.3) continue;
    const p = L.pathAt(x, z);
    if (p.d < p.w + 0.4) continue;
    const big = rng.next() < 0.45;
    const sx = big ? rng.float(0.6, 1.0) : rng.float(0.3, 0.55);
    const sy = big ? rng.float(0.5, 0.9) : rng.float(0.25, 0.45);
    const y = heightAt(x, z) - sy * 0.35 - (L.edgeDist(x, z) < 1 ? 0.4 : 0);
    out.push({ x, y, z, ry: Math.atan2(dx, dz) + rng.float(-0.4, 0.4), s: [sx, sy, rng.float(0.45, 0.8) * sx * 1.3], light: rng.float(-0.08, 0.04), big });
  }
  // (look round 3, R3-T3) the anchor ledge steps down into the rim's face: rough blocks below the rim's lip, each row
  // lower and further out, either side of the bridge's end (never under its deck)
  {
    const a0 = Math.atan2(B.a.z - L.CENTRE.z, B.a.x - L.CENTRE.x);
    const R = L.rimRadius(a0);
    for (let k = 0; k < 16; k++) {
      const along = rng.float(1.4, 5.5) * (rng.next() < 0.5 ? -1 : 1);
      const a = a0 + along / R;
      const [rx, rz] = L.rimPoint(a);
      const [nx2, nz2] = L.rimNormal(a);
      const row = rng.int(0, 2);
      const sx = rng.float(0.5, 1.0), sy = rng.float(0.5, 0.9);
      const o = 0.1 + row * 0.22 + rng.float(-0.05, 0.1);
      const y = heightAt(rx - nx2 * 0.6, rz - nz2 * 0.6) - 0.35 - row * rng.float(0.55, 0.8);
      out.push({ x: rx + nx2 * o, y, z: rz + nz2 * o, ry: Math.atan2(nx2, nz2) + rng.float(-0.3, 0.3), s: [sx, sy, rng.float(0.5, 0.8)], light: rng.float(-0.1, 0.0), big: false });
    }
  }
  // (look round 3, R3-T3) the straight step north and south of the landing (where the Ashwood's ground meets the spire
  // islet's, x -102, the plan's box edge: a layout fix is asked of the plan's owner): its lip broken by rough blocks
  // of uneven length and height, some rows stepping down the face, gaps between, so neither the top edge nor the face
  // reads as one ruled panel
  {
    const X = L.SPIRE.x + 22;
    for (let z = L.SPIRE.z - 21; z < L.SPIRE.z + 21; z += rng.float(0.7, 1.5)) {
      if (Math.abs(z - B.a.z) < 2.2) continue;
      const hi = heightAt(X + 1.2, z), lo = heightAt(X - 1.4, z);
      if (hi - lo < 1.2 || L.edgeDist(X + 1.2, z) < 0.5) continue;
      if (rng.next() < 0.18) continue; // a gap
      const sx = rng.float(0.6, 1.4), sy = rng.float(0.6, 1.2);
      const lip = { x: X + rng.float(-0.15, 0.35), y: hi + rng.float(-0.35, 0.3), z, ry: Math.PI / 2 + rng.float(-0.25, 0.25), s: [sx, sy, rng.float(0.6, 1.0)], light: rng.float(-0.08, 0.03), big: false };
      out.push(lip);
      // a block or two stepping down the face under it
      const n = rng.int(0, 2);
      for (let k = 1; k <= n; k++) {
        const yy = hi - k * (hi - lo) / (n + 1) + rng.float(-0.2, 0.2);
        out.push({ x: X - 0.25 * k - rng.float(0, 0.3), y: yy, z: z + rng.float(-0.3, 0.3), ry: Math.PI / 2 + rng.float(-0.35, 0.35), s: [rng.float(0.5, 1.1), rng.float(0.5, 0.9), rng.float(0.5, 0.9)], light: rng.float(-0.1, 0.0), big: false });
      }
    }
  }
  return out;
}

/** the quays' kerbs: [{ x, y, z, ry, s, light }] along every quay edge that meets lava */
export function planQuayKerbs(seed = 131) {
  const rng = new Rng(seed);
  const out = [];
  for (const l of L.LOWLAND_LOTS) {
    if (l.kind !== 'quay') continue;
    // the four edges in the lot's frame: (along x at z = +-d/2, along z at x = +-w/2)
    const edges = [
      { a: [-l.w / 2, l.d / 2], b: [l.w / 2, l.d / 2], n: [0, 1] },
      { a: [-l.w / 2, -l.d / 2], b: [l.w / 2, -l.d / 2], n: [0, -1] },
      { a: [l.w / 2, -l.d / 2], b: [l.w / 2, l.d / 2], n: [1, 0] },
      { a: [-l.w / 2, -l.d / 2], b: [-l.w / 2, l.d / 2], n: [-1, 0] },
    ];
    for (const e of edges) {
      const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
      const ux = (e.b[0] - e.a[0]) / len, uz = (e.b[1] - e.a[1]) / len;
      let s = 0;
      while (s < len - 0.2) {
        const bl = Math.min(len - s, rng.next() < 0.2 ? rng.float(0.8, 1.0) : rng.float(0.5, 0.72));
        const cs = s + bl / 2;
        const lx = e.a[0] + ux * cs + e.n[0] * 0.25, lz = e.a[1] + uz * cs + e.n[1] * 0.25;
        const [x, z] = L.toWorld(l, lx, lz);
        // only where the edge meets lava (or falls to lower ground): the landward edges stay open
        const [ox, oz] = L.toWorld(l, lx + e.n[0] * 1.2, lz + e.n[1] * 1.2);
        const wet = L.lavaDist(ox, oz) < 1.4 || L.height(ox, oz) < l.y - 0.8;
        if (wet) {
          const top = l.y + 0.08 + rng.float(-0.03, 0.04);
          const ry = l.ry + Math.atan2(-uz, ux) + rng.float(-0.03, 0.03);
          out.push({ x, y: top, z, ry, s: [bl - 0.05, top - (L.LAVA.lagoon.y - 0.6), rng.float(0.45, 0.6)], light: rng.float(-0.1, 0.0) });
        }
        s += bl;
      }
    }
  }
  return out;
}

/**
 * (perf, Nov 30) instances split into square cells (cell metres) so the camera culls them: one InstancedMesh's bounds
 * span all its instances, so a land-wide list was drawn from every view. Returns a Group named `name`.
 */
export function cellInstances(geo, material, items, opts = {}, cell = 40) {
  const g = new THREE.Group();
  g.name = opts.name || 'terrain:cells';
  const cells = new Map();
  for (const it of items) {
    const k = `${Math.floor(it.x / cell)}:${Math.floor(it.z / cell)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  for (const [k, list] of cells) g.add(instances(geo, material, list, { ...opts, name: `${g.name}:${k}` }));
  return g;
}

export { clamp, lerp, smoothstep, instances };
