import * as THREE from 'three';
import { LAYER_SHADOW } from '../../engine/core.js';
import { Rng, fbm, vnoise, hash2, smoothstep, clamp } from '../../engine/noise.js';
import * as L from './layout.js';
import { GRID } from './terrain-surface.js';

// (look round 2, Nov 30) Sheets laid over the ground along a field's contour (terrain look round 2):
//   - the Obsidian Flats' glass (R2-T1): flow lobes of black glass along L.glassAt's 0.5 contour, the edge clipped
//     through the ground's triangles (a smooth rounded tongue, never the 0.5 m grid's dithered stair), standing a
//     hand proud with a rounded lip (the normals roll over it, a short skirt down to the ash), a broad soft sky sheen
//     in bands (the glassSheen ramp blended per vertex), the lips turned to the camera lit, ropey ridges in patches
//   - the geysers' sinter (R2-T2): the mound's terraces (L.geyserTerrace) in bone and cream, each rim a pale line,
//     the treads a tone under, an ochre and rust stain down the run-off side, a wet dark ring round the pit
// Both use the ground grid's own triangles (GRID, the same diagonal), so the sheets follow the drawn ground exactly.

const CAM45 = [Math.SQRT1_2, Math.SQRT1_2]; // the default view's direction towards the camera, on the ground (az 45)

/**
 * Lay a sheet over the ground where field(x, z) > 0.5, clipped along the 0.5 contour. opts: { name, material,
 * heightAt, field, box: [x0, z0, x1, z1], lift(f, x, z), normal(x, z, f, gx, gz, out), color(x, z, f, n, out),
 * skirt (metres under the ground the edge reaches, 0 = none), cell (m) }. Returns { group, tris }.
 */
export function buildSheet(o) {
  const { x0: gx0, z0: gz0, step } = GRID;
  const [bx0, bz0, bx1, bz1] = o.box;
  const i0 = Math.max(0, Math.floor((bx0 - gx0) / step)), i1 = Math.min(GRID.nx - 1, Math.ceil((bx1 - gx0) / step));
  const j0 = Math.max(0, Math.floor((bz0 - gz0) / step)), j1 = Math.min(GRID.nz - 1, Math.ceil((bz1 - gz0) / step));
  const W = i1 - i0 + 1, H = j1 - j0 + 1;
  const F = new Float32Array(W * H);
  let any = false;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = o.field(gx0 + (i0 + i) * step, gz0 + (j0 + j) * step);
    F[j * W + i] = v;
    if (v > 0.5) any = true;
  }
  const group = new THREE.Group();
  group.name = o.name;
  if (!any) return { group, tris: 0 };
  const fAt = (i, j) => F[clamp(j, 0, H - 1) * W + clamp(i, 0, W - 1)];
  // the field's gradient at a node (per metre)
  const gAt = (i, j) => [(fAt(i + 1, j) - fAt(i - 1, j)) / (2 * step), (fAt(i, j + 1) - fAt(i, j - 1)) / (2 * step)];
  const cells = new Map();
  const cellOf = (x, z) => {
    const k = `${Math.floor(x / (o.cell || 32))}:${Math.floor(z / (o.cell || 32))}`;
    if (!cells.has(k)) cells.set(k, { p: [], n: [], c: [] });
    return cells.get(k);
  };
  const nrm = [0, 1, 0], col = [0.5, 0, 0];
  const vert = (C, v) => {
    const y = o.heightAt(v.x, v.z) + o.lift(v.f, v.x, v.z);
    C.p.push(v.x, y, v.z);
    o.normal(v.x, v.z, v.f, v.gx, v.gz, nrm);
    C.n.push(nrm[0], nrm[1], nrm[2]);
    o.color(v.x, v.z, v.f, nrm, col);
    C.c.push(col[0], col[1], col[2]);
    return y;
  };
  const node = (i, j) => {
    const [gx, gz] = gAt(i, j);
    return { x: gx0 + (i0 + i) * step, z: gz0 + (j0 + j) * step, f: fAt(i, j), gx, gz };
  };
  const mix = (a, b) => {
    const t = (0.5 - a.f) / (b.f - a.f);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, f: 0.5, gx: a.gx + (b.gx - a.gx) * t, gz: a.gz + (b.gz - a.gz) * t };
  };
  let tris = 0;
  const tri = (A, B, Cv) => {
    const ins = [A.f > 0.5, B.f > 0.5, Cv.f > 0.5];
    if (!ins[0] && !ins[1] && !ins[2]) return;
    const vs = [A, B, Cv];
    const poly = [];
    const edge = [];
    for (let k = 0; k < 3; k++) {
      const p = vs[k], q = vs[(k + 1) % 3];
      const pin = p.f > 0.5, qin = q.f > 0.5;
      if (pin) poly.push(p);
      if (pin !== qin) { const m = mix(p, q); poly.push(m); edge.push(m); }
    }
    const cx = (A.x + B.x + Cv.x) / 3, cz = (A.z + B.z + Cv.z) / 3;
    const C = cellOf(cx, cz);
    for (let k = 1; k < poly.length - 1; k++) {
      vert(C, poly[0]); vert(C, poly[k]); vert(C, poly[k + 1]);
      tris++;
    }
    // the skirt: from the sheet's edge down under the ground, facing out of the sheet
    if (o.skirt > 0 && edge.length === 2) {
      const [p, q] = edge;
      const yp = o.heightAt(p.x, p.z), yq = o.heightAt(q.x, q.z);
      const lp = o.lift(0.5, p.x, p.z), lq = o.lift(0.5, q.x, q.z);
      // outward: down the field's gradient
      let ox = -(p.gx + q.gx), oz = -(p.gz + q.gz);
      const ol = Math.hypot(ox, oz) || 1;
      ox /= ol; oz /= ol;
      // winding: (q - p) x up must point outwards
      const tx = q.x - p.x, tz = q.z - p.z;
      const flip = tz * 1 * ox + -tx * 1 * oz < 0;
      const P = [[p.x, yp + lp, p.z], [q.x, yq + lq, q.z], [q.x, yq - o.skirt, q.z], [p.x, yp - o.skirt, p.z]];
      const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      const sn = [ox * 0.85, 0.5, oz * 0.85];
      const snl = Math.hypot(sn[0], sn[1], sn[2]);
      for (const k of order) {
        C.p.push(...P[k]);
        C.n.push(sn[0] / snl, sn[1] / snl, sn[2] / snl);
        o.color(P[k][0], P[k][2], 0.5, sn, col);
        C.c.push(col[0] + (o.skirtShift ?? -0.06), col[1], col[2]);
      }
      tris += 2;
    }
  };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = fAt(i, j), b = fAt(i + 1, j), c = fAt(i, j + 1), d = fAt(i + 1, j + 1);
    if (a <= 0.5 && b <= 0.5 && c <= 0.5 && d <= 0.5) continue;
    const A = node(i, j), B = node(i + 1, j), Cn = node(i, j + 1), D = node(i + 1, j + 1);
    // the ground's own split: (a, c, b) and (b, c, d)
    tri(A, Cn, B);
    tri(B, Cn, D);
  }
  for (const [k, C] of cells) {
    if (!C.p.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(C.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(C.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C.c, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, o.material);
    m.name = `${o.name}:${k}`;
    group.add(m);
  }
  return { group, tris };
}

/** the box (x0, z0, x1, z1) where field > lo, scanned on a coarse grid */
export function fieldBox(field, box, step = 2, lo = 0.3) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let z = box[1]; z <= box[3]; z += step) for (let x = box[0]; x <= box[2]; x += step) {
    if (field(x, z) > lo) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  }
  return x0 === Infinity ? null : [x0 - step * 2, z0 - step * 2, x1 + step * 2, z1 + step * 2];
}

/** (R2-T1) the Obsidian Flats' glass sheets. Returns { group, tris } */
export function buildGlass(material, heightAt) {
  const field = L.glassAt;
  const box = fieldBox(field, [L.BOUNDS.x0, 20, L.BOUNDS.x1, L.BOUNDS.z1]) || [0, 0, 0, 0];
  const _n = new THREE.Vector3();
  return buildSheet({
    name: 'terrain:glass',
    material,
    heightAt,
    field,
    box,
    skirt: 0.06,
    skirtShift: -0.22,
    // a hand proud: the lip 10 cm over the ash, the lobe's middle domed to 18 cm
    lift: (f) => 0.1 + 0.08 * smoothstep(0.5, 0.85, f),
    normal(x, z, f, gx, gz, out) {
      const n = L.normalAt(x, z, 0.5);
      _n.set(n[0], n[1], n[2]);
      // the rounded lip: the normal rolls out over the edge (down the field's gradient)
      const gl = Math.hypot(gx, gz) || 1;
      const roll = (1 - smoothstep(0.5, 0.62, f)) * 1.1 + (1 - smoothstep(0.5, 0.85, f)) * 0.12;
      _n.x -= (gx / gl) * roll;
      _n.z -= (gz / gl) * roll;
      // ropey ridges in patches (pahoehoe ropes across the sheet's run), and a broad swell
      const rope = smoothstep(0.58, 0.72, vnoise(x * 0.16 + 7, z * 0.16 - 3, 2101));
      if (rope > 0) {
        const u = x * 0.55 - z * 0.83 + fbm(x * 0.2, z * 0.2 + 3, 2, 2103) * 3.0;
        const s = Math.sin(u * 4.6) + 0.35 * Math.sin(u * 9.2 + 1.3);
        _n.x += s * 0.2 * rope * 0.55;
        _n.z -= s * 0.2 * rope * 0.83;
      }
      _n.x += (fbm(x * 0.12 - 2, z * 0.12 + 8, 2, 2105) - 0.5) * 0.28;
      _n.z += (fbm(x * 0.12 + 5, z * 0.12 - 1, 2, 2107) - 0.5) * 0.28;
      _n.normalize();
      out[0] = _n.x; out[1] = _n.y; out[2] = _n.z;
    },
    color(x, z, f, n, out) {
      // a broad soft sky sheen in bands (the glassSheen ramp), stronger on faces turned to the camera; the lips
      // turned to the camera lit a step, those turned away a step darker (the crack's shade)
      const band = smoothstep(0.52, 0.72, fbm(x * 0.07 + 3, z * 0.07 - 11, 3, 2109) + (n[0] * CAM45[0] + n[2] * CAM45[1]) * 0.9);
      const lip = 1 - smoothstep(0.5, 0.6, f);
      const face = n[0] * CAM45[0] + n[2] * CAM45[1];
      // (look round 3, R3-T6: the band two tones over the base, through the brighter glassSky ramp, its edge a step)
      const sky = smoothstep(0.62, 0.68, fbm(x * 0.06 + 3, z * 0.06 - 11, 3, 2109) + Math.max(0, n[0] * CAM45[0] + n[2] * CAM45[1]) * 1.4);
      out[0] = 0.5 + band * 0.07 + sky * 0.1 + lip * clamp(face * 0.35, -0.12, 0.14) + (hash2(Math.floor(x * 0.6), Math.floor(z * 0.6), 2111) - 0.5) * 0.03;
      out[1] = clamp(sky * 0.95 + band * 0.3 + lip * Math.max(0, face) * 0.6);
      out[2] = 0;
    },
  });
}

/** (R2-T2) the geysers' sinter terraces over their mounds. Returns { group, tris } */
export function buildSinter(material, heightAt) {
  const G = L.MOUTHS.filter((m) => m.kind === 'geyser');
  const group = new THREE.Group();
  group.name = 'terrain:sinter';
  let tris = 0;
  const _n = new THREE.Vector3();
  for (const m of G) {
    // the run-off side: one way per geyser, downhill-ish
    const ro = hash2(Math.round(m.x), Math.round(m.z), 2113) * Math.PI * 2;
    const field = (x, z) => {
      const d = Math.hypot(x - m.x, z - m.z);
      if (d > m.r * 1.3) return 0;
      const a = Math.atan2(z - m.z, x - m.x);
      // a ragged apron a little past the mound's foot, a stain tongue reaching further down the run-off side
      const tongue = Math.max(0, Math.cos(a - ro)) ** 3 * 0.9;
      const edge = m.r * (0.98 + (vnoise(Math.cos(a) * 2.4 + m.x, Math.sin(a) * 2.4 + m.z, 2115) - 0.5) * 0.3) + tongue;
      if (d < m.pit * 0.9) return 0.4; // the pit is open
      return 0.5 + (edge - d) * 0.6;
    };
    const s = buildSheet({
      name: `terrain:sinter:${Math.round(m.x)}:${Math.round(m.z)}`,
      material,
      heightAt,
      field,
      box: [m.x - m.r * 1.4, m.z - m.r * 1.4, m.x + m.r * 1.4, m.z + m.r * 1.4],
      skirt: 0.03,
      skirtShift: -0.04,
      lift: () => 0.025,
      cell: 64,
      normal(x, z, f, gx, gz, out) {
        const n = L.normalAt(x, z, 0.25);
        _n.set(n[0], n[1], n[2]);
        _n.x += (vnoise(x * 3.1, z * 3.1, 2117) - 0.5) * 0.18;
        _n.z += (vnoise(x * 3.1 + 5, z * 3.1, 2119) - 0.5) * 0.18;
        _n.normalize();
        out[0] = _n.x; out[1] = _n.y; out[2] = _n.z;
      },
      color(x, z, f, n, out) {
        const t = L.geyserTerrace(m, x, z);
        // the terrace rims: a pale line at each tread's outer edge; the treads a tone under; the wet dark ring round
        // the pit; the run-off side stained ochre to rust (sinterStain through ramp2)
        const rim = t.u > 0.03 ? smoothstep(0.0, 0.04, t.f) * (1 - smoothstep(0.12, 0.2, t.f)) : 0;
        const wet = 1 - smoothstep(m.pit * 1.05, m.pit * 1.7, t.d);
        const a = t.a;
        const stain = Math.max(0, Math.cos(a - ro)) ** 4 * smoothstep(0.45, 0.7, vnoise(x * 1.2 + 2, z * 1.2, 2121) + 0.2) + (1 - smoothstep(m.pit * 1.2, m.pit * 1.9, t.d)) * 0.5;
        const fade = smoothstep(0.5, 0.75, f); // the apron's outer edge thins into the ash
        out[0] = 0.5 + rim * 0.3 - (1 - rim) * 0.1 - wet * 0.22 - (1 - fade) * 0.1 + (t.k / t.N) * 0.04;
        out[1] = clamp(stain * (1 - rim * 0.7));
        out[2] = 0;
      },
    });
    for (const c of [...s.group.children]) group.add(c);
    tris += s.tris;
    // (look round 3, R3-T5) the terraces' rims as lines (on the 0.5 m grid the sheet's own rim tones were finer than
    // its triangles and blurred into a mottled disc): each tread's outer edge a pale line a pixel or two wide with the
    // dark riser just outside and under it, the pool's pale lip and its wet dark ring
    {
      const P = [], C = [];
      const N = m.big ? 3 : 2;
      const nA = 72;
      const ring = (dAt, w0, w1, lift, col) => {
        for (let i = 0; i < nA; i++) {
          const a0 = (i / nA) * Math.PI * 2, a1 = ((i + 1) / nA) * Math.PI * 2;
          const q = [];
          for (const [a, w] of [[a0, w0], [a1, w0], [a1, w1], [a0, w1]]) {
            const d = dAt(a) + w;
            const x = m.x + Math.cos(a) * d, z = m.z + Math.sin(a) * d;
            q.push([x, heightAt(x, z) + lift, z]);
          }
          // wound to face up (the sheet's material draws front faces only)
          const up = (A, B2, C2) => (B2[2] - A[2]) * (C2[0] - A[0]) - (B2[0] - A[0]) * (C2[2] - A[2]) > 0;
          for (const [A, B2, C2] of [[q[0], q[2], q[1]], [q[0], q[3], q[2]]]) P.push(...A, ...(up(A, B2, C2) ? [...B2, ...C2] : [...C2, ...B2]));
          for (let k = 0; k < 6; k++) C.push(col[0], col[1], 0);
        }
      };
      const nz = (a) => (vnoise(Math.cos(a) * 2.2 + m.x, Math.sin(a) * 2.2 + m.z, 2085) - 0.5) * 0.22;
      for (let k = 1; k <= N; k++) {
        // the edge between tread k-1 (outer) and tread k: u = k / N
        const dAt = (a) => m.r - (k / N - nz(a)) * (m.r - m.pit);
        if (k < N) {
          ring(dAt, -0.07, 0.0, 0.05, [0.82, 0]); // the rim: pale
          ring(dAt, 0.0, 0.16, 0.035, [0.22, 0.15]); // its riser: dark
        }
      }
      // the outermost tread's edge (u = 0): a riser into the ash
      ring((a) => m.r + nz(a) * (m.r - m.pit), -0.05, 0.1, 0.03, [0.28, 0.25]);
      // the pool: its pale lip, the wet dark ring round it
      ring(() => m.pit * 1.02, 0.0, 0.07, 0.05, [0.8, 0]);
      ring(() => m.pit * 1.09, 0.0, m.pit * 0.45, 0.04, [0.2, 0.1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.computeVertexNormals();
      // the lines lie flat: their normal is the ground's (so they take the sheet's light)
      const nr = g.attributes.normal;
      for (let v = 0; v < nr.count; v++) {
        const n = L.normalAt(g.attributes.position.getX(v), g.attributes.position.getZ(v), 0.25);
        nr.setXYZ(v, n[0], n[1], n[2]);
      }
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.name = `terrain:sinter:rims:${Math.round(m.x)}:${Math.round(m.z)}`;
      group.add(mesh);
      tris += P.length / 9;
    }
  }
  return { group, tris };
}

/**
 * (look round 2, R2-T5) the Glass Spire's shards: two leaning horns over the platform's far side (the broken point,
 * to about +10.8), a few big shards leaning off the spike's faces between the ledge's turns, small ones jutting along
 * the ledge's outer edge. Each an irregular prism of flat conchoidal facets in three tones (black, a cool sky face
 * through ramp2, a warm lava edge in the warm mesh), with a broken slanted top. Kept clear of the spiral ledge.
 * Returns { group, colliders: [{ x, z, r }], tris }
 */
export function buildSpireShards(M, heightAt, rng) {
  const S = L.SPIRE;
  const spiral = L.PATHS.find((p) => p.name === 'spiral').pts;
  const cool = { p: [], c: [] }, warm = { p: [], c: [] };
  const colliders = [];
  let tris = 0;
  const pushTri = (T, a, b, c, shade, blend) => {
    // wound to face away from the shard's axis (outwards)
    T.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) T.c.push(0.5 + shade, blend, 0);
    tris++;
  };
  const orient = (a, b, c, centre) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - centre[0], my = (a[1] + b[1] + c[1]) / 3 - centre[1], mz = (a[2] + b[2] + c[2]) / 3 - centre[2];
    return nx * mx + ny * my + nz * mz >= 0 ? [a, b, c] : [a, c, b];
  };
  const shard = (base, top, rb, sides) => {
    const ax = top[0] - base[0], ay = top[1] - base[1], az = top[2] - base[2];
    const len = Math.hypot(ax, ay, az);
    const ux = ax / len, uy = ay / len, uz = az / len;
    // a frame round the axis
    let px = -uz, pz = ux, py = 0;
    const pl = Math.hypot(px, pz) || 1;
    px /= pl; pz /= pl;
    const qx = uy * pz - uz * py, qy = uz * px - ux * pz, qz = ux * py - uy * px;
    const ring = (o, r, jit) => {
      const out = [];
      const a0 = rng.float(0, Math.PI * 2);
      for (let k = 0; k < sides; k++) {
        const a = a0 + (k / sides) * Math.PI * 2 + rng.float(-jit, jit);
        const rr = r * rng.float(0.7, 1.15);
        out.push([o[0] + (px * Math.cos(a) + qx * Math.sin(a)) * rr, o[1] + (py * Math.cos(a) + qy * Math.sin(a)) * rr, o[2] + (pz * Math.cos(a) + qz * Math.sin(a)) * rr]);
      }
      return out;
    };
    const B = ring(base, rb, 0.35);
    const mid = [base[0] + ax * 0.55 + rng.float(-0.1, 0.1) * rb, base[1] + ay * 0.55, base[2] + az * 0.55 + rng.float(-0.1, 0.1) * rb];
    const Mr = ring(mid, rb * rng.float(0.45, 0.65), 0.3);
    // the broken top: a small slanted cap, one corner standing highest
    const Tp = ring(top, rb * rng.float(0.08, 0.18), 0.4).map((v, k) => [v[0], v[1] - (k === 0 ? 0 : rng.float(0.05, 0.35) * rb), v[2]]);
    const centre = [base[0] + ax * 0.5, base[1] + ay * 0.5, base[2] + az * 0.5];
    const band = (A, Bb, upper) => {
      for (let k = 0; k < sides; k++) {
        const a = A[k], b = A[(k + 1) % sides], c = Bb[(k + 1) % sides], d = Bb[k];
        const r = rng.next();
        const T = r < 0.2 ? warm : cool;
        const shade = r < 0.2 ? 0.04 : r < 0.5 ? -0.06 : r < 0.8 ? 0.02 : 0.1;
        const blend = r < 0.2 ? 0.75 : r > 0.62 ? 0.8 : 0;
        pushTri(T, ...orient(a, b, c, centre), shade + (upper ? 0.02 : 0), blend);
        pushTri(T, ...orient(a, c, d, centre), shade + rng.float(-0.03, 0.03), blend);
      }
    };
    band(B, Mr, false);
    band(Mr, Tp, true);
    for (let k = 1; k < sides - 1; k++) pushTri(cool, ...orient(Tp[0], Tp[k], Tp[k + 1], centre), 0.08, 0.6);
  };
  const clearOfLedge = (x, z, y0, y1, m) => {
    for (const p of spiral) if (Math.hypot(p[0] - x, p[1] - z) < m && p[2] > y0 - 2.2 && p[2] < y1 + 0.6) return false;
    return true;
  };
  // (look round 3, R3-T2) the crown: the spike's top 40% is a cluster of leaning glass shards over the platform's far
  // side (away from the default view), narrowing hard to two horns about 18 and 14 m over the platform, so the spire
  // stands over twice as tall as its foot; the last turn of the ledge comes out on a shelf in front of them where the
  // wyrms nest (the platform's near half, its centre kept clear by a metre)
  // [angle from the far side, base r, base depth under the top, base radius, top r, top height over the top, sides]
  const aH = Math.atan2(-1, -1);
  // (their feet stay on the platform, r + base radius under 2.7 m: the last turn of the ledge passes the far side
  // only 1 to 3 m under it)
  const CROWN = [
    [0.1, 1.35, 1.2, 1.2, 1.3, 18.0, 6], // the first horn
    [-0.75, 1.5, 1.2, 1.05, 2.2, 14.0, 6], // the second horn
    [0.75, 1.55, 1.2, 0.95, 2.6, 9.0, 5],
    [0.45, 1.6, 1.4, 0.8, 1.9, 12.0, 5],
    [-0.3, 1.7, 1.1, 0.85, 2.9, 8.0, 5],
    [-1.5, 1.7, 1.0, 0.8, 3.4, 4.6, 5],
    [1.35, 1.8, 1.0, 0.7, 3.4, 3.6, 5],
    [-2.05, 1.9, 0.8, 0.6, 3.7, 2.4, 4],
  ];
  for (const [da, br, bd, rb, tr, th, sides] of CROWN) {
    const a = aH + da;
    const bx = S.x + Math.cos(a) * br, bz = S.z + Math.sin(a) * br;
    const ta = a + (da > 0 ? 0.12 : -0.12);
    const tx = S.x + Math.cos(ta) * tr, tz = S.z + Math.sin(ta) * tr;
    shard([bx, S.top - bd, bz], [tx, S.top + th, tz], rb, sides);
    // a collider where the shard stands on the platform (never on the ledge's last turn)
    if (Math.hypot(bx - S.x, bz - S.z) < S.platform + 0.4) colliders.push({ x: bx, z: bz, r: rb * 0.7 });
  }
  // big shards leaning off the faces, and small ones along the ledge's outer edge
  let big = 0, small = 0;
  for (let tries = 0; tries < 400 && (big < 5 || small < 16); tries++) {
    const a = rng.float(0, Math.PI * 2);
    const wantBig = big < 5 && tries % 2 === 0;
    const r = wantBig ? rng.float(3.2, 5.0) : rng.float(4.2, 7.2);
    const bx = S.x + Math.cos(a) * r, bz = S.z + Math.sin(a) * r;
    const by = heightAt(bx, bz);
    const len = wantBig ? rng.float(2.6, 4.2) : rng.float(0.9, 1.9);
    const lean = wantBig ? rng.float(0.25, 0.5) : rng.float(0.35, 0.8);
    const tx = bx + Math.cos(a) * len * lean, tz = bz + Math.sin(a) * len * lean, ty = by + len * Math.sqrt(1 - lean * lean);
    if (!clearOfLedge(bx, bz, by, ty, wantBig ? 1.9 : 1.35) || !clearOfLedge(tx, tz, by, ty, wantBig ? 1.9 : 1.35)) continue;
    if (L.isletDist(tx, tz) < 0.8) continue;
    shard([bx, by - 0.4, bz], [tx, ty, tz], wantBig ? rng.float(0.55, 0.85) : rng.float(0.18, 0.34), wantBig ? 5 : 4);
    if (wantBig) { big++; colliders.push({ x: bx, z: bz, r: 0.6 }); } else small++;
  }
  // (look round 3, R3-T2) the drums' lips broken: shards jutting from just under each turn's outer edge, leaning out
  // and up past the tread's edge, so the turns stop reading as stacked rings (off the walking line, no colliders)
  {
    const w = L.PATHS.find((p) => p.name === 'spiral').w;
    for (let k = 2; k < spiral.length - 2; k++) {
      if (rng.next() > 0.88) continue;
      const [px, pz, py] = spiral[k];
      const a = Math.atan2(pz - S.z, px - S.x);
      const r0 = Math.hypot(px - S.x, pz - S.z) + w + rng.float(0.3, 0.6);
      const bx = S.x + Math.cos(a) * r0, bz = S.z + Math.sin(a) * r0;
      const len = rng.float(1.5, 3.0), lean = rng.float(0.3, 0.55), tw = rng.float(-0.35, 0.35);
      const by = py - rng.float(0.9, 1.5);
      const tx = bx + Math.cos(a + tw) * len * lean, tz = bz + Math.sin(a + tw) * len * lean;
      shard([bx, by, bz], [tx, by + len * Math.sqrt(1 - lean * lean), tz], rng.float(0.22, 0.42), 4);
    }
  }
  const group = new THREE.Group();
  group.name = 'terrain:spireShards';
  for (const [T, mat, nm] of [[cool, M.shard, 'cool'], [warm, M.shardWarm, 'warm']]) {
    if (!T.p.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.name = `terrain:spireShards:${nm}`;
    m.layers.enable(LAYER_SHADOW);
    group.add(m);
  }
  return { group, colliders, tris };
}

/**
 * (look round 3, R3-T2) the Glass Spire's faces as flat glass facets in three tones: the spike's steep triangles taken
 * off the ground's tiles (test, as the old overlay), each given its facet's own tilted normal (spireFacet, flat across
 * the triangle) and its tone: black glass, a cool sky face where the facet turns up to the sky (M.spireSky's ramp2), a
 * warm edge where it turns to the lava's side, the heart in the east (M.spireLava). Returns { group, tris }
 */
export function buildSpireFaces(surfGroup, M, test, spireFacet) {
  const S = L.SPIRE;
  // towards the heart's lava from the spire, on the ground
  const lx = L.CENTRE.x - S.x, lz = L.CENTRE.z - S.z, ll = Math.hypot(lx, lz);
  const LAVA = [lx / ll, lz / ll];
  const cool = { p: [], n: [], c: [] }, warm = { p: [], n: [], c: [] };
  let tris = 0;
  const v = new THREE.Vector3();
  for (const tile of surfGroup.children) {
    const g0 = tile.geometry;
    const at = { s1: g0.attributes.aSplat, s2: g0.attributes.aSplat2, nrm: g0.attributes.normal, pos: g0.attributes.position };
    const idx = g0.index.array;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      if (!test(a, b, c, at)) continue;
      const P = [a, b, c].map((k) => [at.pos.getX(k), at.pos.getY(k), at.pos.getZ(k)]);
      const cx = (P[0][0] + P[1][0] + P[2][0]) / 3, cy = (P[0][1] + P[1][1] + P[2][1]) / 3, cz = (P[0][2] + P[1][2] + P[2][2]) / 3;
      // the triangle's own face normal (the spike's real slope), then the facet's tilt
      const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2];
      const wx = P[2][0] - P[0][0], wy = P[2][1] - P[0][1], wz = P[2][2] - P[0][2];
      v.set(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx).normalize();
      if (v.y < 0) v.negate();
      const f = spireFacet(cx, cz, cy);
      let h = 0.5;
      if (f) {
        v.x += f.tx * 0.8; v.z += f.tz * 0.8; v.y += f.ty * 0.8;
        v.normalize();
        h = f.h;
      }
      const hl = Math.hypot(v.x, v.z) || 1;
      const toLava = (v.x * LAVA[0] + v.z * LAVA[1]) / hl;
      // the class: warm (turned to the lava, two facets in three), cool (laid back to the sky, or one in three of the
      // rest), black
      const isWarm = toLava > 0.55 && h > 0.7;
      const sky = !isWarm && (v.y > 0.3 || h > 0.58);
      const T = isWarm ? warm : cool;
      const shade = isWarm ? 0.0 + (h - 0.5) * 0.06 : sky ? 0.12 + (h - 0.5) * 0.06 : -0.05 + (h - 0.5) * 0.08;
      const blend = isWarm ? (h > 0.86 ? 0.8 : 0.58) : sky ? 0.92 : 0;
      for (const p of P) {
        T.p.push(p[0], p[1], p[2]);
        T.n.push(v.x, v.y, v.z);
        T.c.push(0.5 + shade, blend, 0);
      }
      tris++;
    }
  }
  const group = new THREE.Group();
  group.name = 'terrain:spireFaces';
  for (const [T, mat, nm] of [[cool, M.spireSky, 'cool'], [warm, M.spireLava, 'warm']]) {
    if (!T.p.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(T.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.name = `terrain:spireFaces:${nm}`;
    m.layers.enable(LAYER_SHADOW);
    group.add(m);
  }
  return { group, tris };
}

/**
 * (look round 3, R3-T6) the Flats' glass seams: the engine's 'stones' pattern drew the plates as long straight polygon
 * edges (slate tiles). Here seams are walked like the glass actually breaks: from scattered starts (denser in some
 * patches, so the plates come in mixed sizes) two walkers run out opposite ways in short straight runs with sharp kinks,
 * stop at the sheet's lip or where they meet another seam (a T), and break off in short gaps along their length.
 * Drawn as a dark ribbon a pixel or so wide just over the sheet. Returns { group, tris }
 */
export function buildGlassSeams(material, heightAt, seed = 2161) {
  const rng = new Rng(seed);
  const field = L.glassAt;
  const box = fieldBox(field, [L.BOUNDS.x0, 20, L.BOUNDS.x1, L.BOUNDS.z1]);
  const group = new THREE.Group();
  group.name = 'terrain:glassSeams';
  if (!box) return { group, tris: 0 };
  const lift = (f) => 0.1 + 0.08 * smoothstep(0.5, 0.85, f) + 0.012;
  // every seam point so far, in a 1 m hash
  const H = new Map();
  const hk = (x, z) => `${Math.floor(x)}:${Math.floor(z)}`;
  const near = (x, z, r, id) => {
    for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) for (let j = Math.floor(z - r); j <= Math.floor(z + r); j++) {
      const c = H.get(`${i}:${j}`);
      if (c) for (const [px, pz, o] of c) if (o !== id && Math.hypot(px - x, pz - z) < r) return true;
    }
    return false;
  };
  const addPt = (x, z, id) => { const k = hk(x, z); if (!H.has(k)) H.set(k, []); H.get(k).push([x, z, id]); };
  const runs = [];
  let id = 0;
  const walk = (x, z, a, n) => {
    const me = id++;
    const pts = [[x, z]];
    let run = rng.int(2, 5);
    for (let k = 0; k < n; k++) {
      if (--run <= 0) { a += rng.float(0.35, 0.9) * (rng.next() < 0.5 ? -1 : 1); run = rng.int(2, 6); }
      const nx = x + Math.cos(a) * 0.32, nz = z + Math.sin(a) * 0.32;
      if (field(nx, nz) < 0.57) break;
      const hit = near(nx, nz, 0.42, me);
      x = nx; z = nz;
      pts.push([x, z]);
      if (hit) break; // a T into the other seam
    }
    for (const [px, pz] of pts) addPt(px, pz, me);
    if (pts.length >= 3) runs.push(pts);
  };
  const [x0, z0, x1, z1] = box;
  for (let z = z0; z < z1; z += 1.25) {
    for (let x = x0; x < x1; x += 1.25) {
      const px = x + rng.float(0, 1.25), pz = z + rng.float(0, 1.25);
      const dens = 0.08 + 0.3 * smoothstep(0.45, 0.75, vnoise(px * 0.09 + 3, pz * 0.09 - 7, 2163));
      if (rng.next() > dens) continue;
      if (field(px, pz) < 0.62 || near(px, pz, 1.1, -1)) continue;
      const a = rng.float(0, Math.PI * 2), n = rng.int(8, 26);
      walk(px, pz, a, n);
      walk(px, pz, a + Math.PI + rng.float(-0.4, 0.4), rng.int(6, 22));
    }
  }
  // the ribbons, by 32 m cell; a short gap now and then
  const cells = new Map();
  const W = 0.045;
  let tris = 0;
  for (const pts of runs) {
    const m = pts[Math.floor(pts.length / 2)];
    const k = `${Math.floor(m[0] / 32)}:${Math.floor(m[1] / 32)}`;
    if (!cells.has(k)) cells.set(k, { p: [], c: [] });
    const C = cells.get(k);
    for (let i = 0; i < pts.length - 1; i++) {
      if (rng.next() < 0.1) continue;
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const dx = bx - ax, dz = bz - az, dl = Math.hypot(dx, dz) || 1;
      const ox = (-dz / dl) * W, oz = (dx / dl) * W;
      const ya = heightAt(ax, az) + lift(field(ax, az)), yb = heightAt(bx, bz) + lift(field(bx, bz));
      const q = [[ax - ox, ya, az - oz], [bx - ox, yb, bz - oz], [bx + ox, yb, bz + oz], [ax + ox, ya, az + oz]];
      const up = (A, B2, C2) => (B2[2] - A[2]) * (C2[0] - A[0]) - (B2[0] - A[0]) * (C2[2] - A[2]) > 0;
      for (const [A, B2, C2] of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) C.p.push(...A, ...(up(A, B2, C2) ? [...B2, ...C2] : [...C2, ...B2]));
      for (let v = 0; v < 6; v++) C.c.push(0.5, 0, 0);
      tris += 2;
    }
  }
  for (const [k, C] of cells) {
    if (!C.p.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(C.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C.c, 3));
    const n = new Float32Array(C.p.length);
    for (let v = 1; v < n.length; v += 3) n[v] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.name = `terrain:glassSeams:${k}`;
    group.add(mesh);
  }
  return { group, tris };
}
