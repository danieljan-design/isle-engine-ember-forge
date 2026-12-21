import { clamp } from '../../engine/noise.js';

// What the forge's sky needs to know about the volcano, worked out once at build from the plan (layout.js: height,
// edgeDist, BOUNDS; surfaceAt and lavaAt when there): the rim's radius by angle, the ground's range, a 1 m landing grid
// (ground, lava, or the cloud sea off the rim), a coarse map of the highest ground (clouds float clear of it), the
// crests that the Fire blizzard's sparks blow off, and the summit's top points. The Monastery's SkyGround
// (scenes/monastery/sky-ground.js), copied and changed: crests on any rock, ash or cinder, lava instead of water. Works
// with any plan that has height and edgeDist (the lab's volcano and the forge's plan).

export const SEA_Y = -60; // what the landing grid holds off the island (below the composite's -46)

export class SkyGround {
  constructor(L) {
    this.L = L;
    const B = (this.B = L.BOUNDS || { x0: -70, x1: 70, z0: -66, z1: 66 });
    const inside = (x, z) => (L.edgeDist ? L.edgeDist(x, z) : 1);
    this.inside = inside;

    // the rim by angle (from the plan's centre of mass), 180 steps
    let cx = 0, cz = 0, n = 0;
    for (let z = B.z0; z <= B.z1; z += 4) for (let x = B.x0; x <= B.x1; x += 4) if (inside(x, z) > 0) { cx += x; cz += z; n++; }
    // (the plan's origin when it lies on the island, as Homestead's clouds assume; else the centre of mass)
    this.cx = inside(0, 0) > 0 ? 0 : n ? cx / n : 0;
    this.cz = inside(0, 0) > 0 ? 0 : n ? cz / n : 0;
    const NA = 180;
    this.rim = new Float32Array(NA);
    const far = Math.hypot(B.x1 - B.x0, B.z1 - B.z0);
    for (let i = 0; i < NA; i++) {
      const a = (i / NA) * Math.PI * 2;
      const ux = Math.cos(a), uz = Math.sin(a);
      let r = 0;
      for (let d = 0; d < far; d += 0.5) if (inside(this.cx + ux * d, this.cz + uz * d) > 0) r = d;
      this.rim[i] = r;
    }

    // the landing grid (1 m): ground height, water, off the island
    const G = (this.top = { x0: Math.floor(B.x0), z0: Math.floor(B.z0), nx: 0, nz: 0, h: null, water: null });
    G.nx = Math.ceil(B.x1) - G.x0 + 1;
    G.nz = Math.ceil(B.z1) - G.z0 + 1;
    G.h = new Float32Array(G.nx * G.nz);
    G.water = new Uint8Array(G.nx * G.nz);
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
      const x = G.x0 + i, z = G.z0 + j, k = j * G.nx + i;
      if (inside(x, z) < 0.3) { G.h[k] = SEA_Y; continue; }
      const gh = L.height(x, z);
      G.h[k] = gh;
      lo = Math.min(lo, gh);
      hi = Math.max(hi, gh);
      // (lava, and the quench pools' water: what lands there is gone, it never rests)
      const wd = L.waterDepthAt ? L.waterDepthAt(x, z) : 0;
      const lv = L.lavaAt ? L.lavaAt(x, z) : null;
      if (wd > 0.05 || (lv !== null && lv !== undefined)) G.water[k] = 1;
    }
    // lo: the walking level of the lowest terrace (the 3rd percentile of the ground: a runnel or the rim's lip dipping
    // under it does not count); min: the very lowest ground
    this.min = Number.isFinite(lo) ? lo : 0;
    this.hi = Number.isFinite(hi) ? hi : 30;
    {
      const hs = [];
      for (let k = 0; k < G.h.length; k += 3) if (G.h[k] > SEA_Y + 1) hs.push(G.h[k]);
      hs.sort((a, b) => a - b);
      this.lo = hs.length ? hs[Math.floor(hs.length * 0.03)] : this.min;
    }

    // highest ground near each point (6 m cells, 3 m taps), for clouds
    const H = (this.hiGrid = { x0: B.x0 - 30, z0: B.z0 - 30, step: 6, nx: 0, nz: 0, data: null });
    H.nx = Math.ceil((B.x1 - B.x0 + 60) / 6) + 1;
    H.nz = Math.ceil((B.z1 - B.z0 + 60) / 6) + 1;
    H.data = new Float32Array(H.nx * H.nz);
    for (let j = 0; j < H.nz; j++) for (let i = 0; i < H.nx; i++) {
      let m = -60;
      const x0 = H.x0 + i * 6, z0 = H.z0 + j * 6;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) m = Math.max(m, this.surfaceAt(x0 + a * 3, z0 + b * 3));
      H.data[j * H.nx + i] = m;
    }

    // crests: snow points higher than the ground 3 m away on both sides along an axis (a ridge across x, z or a
    // diagonal), or on the rim's lip, above the landing; and the summit's highest points
    const crests = [];
    const surf = L.surfaceAt;
    for (let z = G.z0 + 3; z < G.z0 + G.nz - 3; z += 2) for (let x = G.x0 + 3; x < G.x0 + G.nx - 3; x += 2) {
      const h = this.surfaceAt(x, z);
      if (h < this.lo + 2.5) continue;
      if (surf) {
        const s = surf(x, z);
        if (s !== 'rock' && s !== 'ash' && s !== 'cinder' && s !== 'crust') continue;
      }
      if (this.water(x, z)) continue;
      const d = 3;
      const ridge = (ax, az) => h > this.surfaceAt(x + ax, z + az) + 0.45 && h > this.surfaceAt(x - ax, z - az) + 0.45;
      const lip = inside(x, z) < 2.5;
      if (lip || ridge(d, 0) || ridge(0, d) || ridge(d * 0.7, d * 0.7) || ridge(d * 0.7, -d * 0.7)) crests.push({ x, y: h, z, lip });
    }
    this.crests = crests;
    const tops = [];
    for (let z = G.z0; z < G.z0 + G.nz; z += 1) for (let x = G.x0; x < G.x0 + G.nx; x += 1) {
      const h = this.surfaceAt(x, z);
      if (h > this.hi - 2.5) tops.push({ x, y: h, z });
    }
    tops.sort((a, b) => b.y - a.y);
    this.summit = tops.slice(0, 24);
  }

  /** the rim's radius towards angle a (radians, from the plan's centre) */
  rimRadius(a) {
    const NA = this.rim.length;
    const f = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * NA;
    const i = Math.floor(f), t = f - i;
    return this.rim[i % NA] * (1 - t) + this.rim[(i + 1) % NA] * t;
  }

  /** what a flake lands on: ground (or water) height, SEA_Y off the island */
  surfaceAt(x, z) {
    const G = this.top;
    const i = Math.round(x - G.x0), j = Math.round(z - G.z0);
    if (i < 0 || j < 0 || i >= G.nx || j >= G.nz) return SEA_Y;
    return G.h[j * G.nx + i];
  }
  water(x, z) {
    const G = this.top;
    const i = Math.round(x - G.x0), j = Math.round(z - G.z0);
    if (i < 0 || j < 0 || i >= G.nx || j >= G.nz) return false;
    return G.water[j * G.nx + i] === 1;
  }
  /** the highest ground near (x, z) (-60 off the island) */
  hiAt(x, z) {
    const H = this.hiGrid;
    const i = clamp(Math.round((x - H.x0) / H.step), 0, H.nx - 1);
    const j = clamp(Math.round((z - H.z0) / H.step), 0, H.nz - 1);
    return H.data[j * H.nx + i];
  }
}
