import * as THREE from 'three';
import { ramp } from '../../engine/palette.js';
import { Rng } from '../../engine/noise.js';
import { CLOUD_FRAG, CLOUD_VERT } from './sky-cloudfrag.js';
import { shared } from '../homestead/sky-glsl.js';
import '../homestead/sky-ramps.js'; // (Homestead's cloud material looks its default ramps up at build; we swap them below)
import { IslandClouds, CloudSea, CLOUD_U } from '../homestead/sky-clouds.js';
import './sky-ramps.js';

// The forge's clouds: Homestead's sphere-impostor clouds and cloud sea (scenes/homestead/sky-clouds.js, imported read
// only) as the Monastery fitted them to its peak (scenes/monastery/sky-clouds.js, copied here and changed), recoloured
// smoky and warm (sky-ramps.js) and drawn with the forge's copy of the cloud shaders (sky-cloudfrag.js: glow points,
// the lava's underlight, a violet flash):
//   - the cloud sea sits low (its floor y -58, its billows topping out about y -51.5, clear of the underside's tip at
//     about y -45), with a heap that stays put under each lava fall (glowing orange there: the sky's glow points);
//   - the ring clouds drift past beside the volcano at its own height, kept off the rim;
//   - plumeMaterial(): the same shader for the vent's smoke plume (sky-plume.js).

export { CLOUD_U };

/** (the forge) the cloud shaders' shared extra uniforms: glow points, the underlight, the flash's colour (sky.js writes them) */
export const FG_CLOUD_U = {
  uFgGlowN: { value: 0 },
  uFgGlowP: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
  uFgGlowC: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
  uFgUnder: { value: new THREE.Vector4(0, 0, 0, 80) },
  uFgUnderC: { value: new THREE.Vector3(0.3, 0.06, 0.02) },
  uFgFlashC: { value: new THREE.Vector3(0.62, 0.52, 0.86) },
};

const RAMPS = () => [ramp('fg.sky.cloud'), ramp('fg.sky.cloudGrey'), ramp('fg.sky.cloudStorm'), ramp('fg.sky.cloudNight')];

function recolour(material) {
  material.uniforms.uRamps.value.set(...RAMPS());
  material.uniforms.uRampLow.value = ramp('fg.sky.cloudLow');
}

/** (look round 2) the monastery's cloud shaders (sky-cloudfrag.js): lumpy dithered heaps. uMod x on, y how much of a
 *  lobe's lit side catches a broken highlight patch, z the belly's depth in the heap's shade (tones), w the dithered
 *  seams' half width (tone units) */
function modelled(material, mod = [1, 0.42, 2, 0.3]) {
  material.vertexShader = CLOUD_VERT;
  material.fragmentShader = CLOUD_FRAG;
  material.uniforms.uMod = { value: new THREE.Vector4(...mod) };
  Object.assign(material.uniforms, FG_CLOUD_U);
  material.needsUpdate = true;
}

/** (the forge) a cloud material for the vent's smoke plume (sky-plume.js): Homestead's island-cloud settings, the
 *  forge's cloud shaders, the smoke ramps (day, Smoke, the Fire blizzard, night) and its own gain */
export function plumeMaterial(ramps) {
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
    uniforms: {
      ...shared('uTime', 'uPass', 'uPalette', 'uSeason', 'uSunDir', 'uSunTint', 'uShadeTint', 'uPixOrigin', 'uPPU', 'uShadowMap', 'uShadowMatrix', 'uShadowOn', 'uShadowTexel'),
      ...CLOUD_U,
      ...FG_CLOUD_U,
      uRamps: { value: new THREE.Vector4(...ramps.map((n) => ramp(n))) },
      uRampLow: { value: ramp(ramps[0]) },
      uOutlineW: { value: 0.6 },
      uMass: { value: 0.55 },
      uShadowK: { value: 0 },
      uTone: { value: new THREE.Vector4(3, 1, 1, 0) },
      uShape: { value: new THREE.Vector4(0, 0.3, 0, 0) },
      uShade: { value: new THREE.Vector4(0.3, 0.2, 0.3, 0.12) },
      uHl: { value: new THREE.Vector4(0.885, 9, 0.55, 0.35) },
      uSea: { value: 0 },
      uMod: { value: new THREE.Vector4(1, 0.36, 2, 0.3) },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
    },
  });
  return m;
}

/** (look round 2) a ring cloud's lobes as one lumpy mass, [x, y, z, r] in metres for a cloud `len` long: a long low
 *  base of overlapping lobes of mixed sizes, lobes in front and behind, two or three crowning lobes spread along the
 *  top (never stacked over the middle) and a few small bumps; at most 12 (Homestead's slots). Homestead's cumulus
 *  crowns a short row with round puffs over its middle, which from above reads as three balls stacked (critic R2-S1) */
function lumpyCumulus(rng, len) {
  const L = [];
  const n = rng.int(4, 5);
  const lean = rng.float(-0.12, 0.12);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1) - 0.5;
    const r = len * (0.15 + 0.08 * (1 - Math.abs(u) * 1.7)) * rng.float(0.8, 1.2);
    L.push([u * len * 0.82 + rng.float(-0.04, 0.04) * len, r * 0.1 + rng.float(-0.03, 0.03) * len, (rng.float(-0.12, 0.12) + u * lean) * len, r]);
  }
  for (const s of [-1, 1]) L.push([rng.float(-0.25, 0.25) * len, len * rng.float(0.0, 0.05), s * len * rng.float(0.1, 0.17), len * rng.float(0.15, 0.2)]);
  const tops = rng.int(2, 3);
  const off = rng.float(-0.18, 0.18);
  for (let i = 0; i < tops; i++) {
    const u = (i + 0.5) / tops - 0.5;
    L.push([(off + u * 0.62 + rng.float(-0.06, 0.06)) * len, len * rng.float(0.1, 0.17), rng.float(-0.08, 0.08) * len, len * rng.float(0.13, 0.18)]);
  }
  while (L.length < 12) {
    const a = rng.float(0, Math.PI * 2);
    const top = rng.chance(0.6);
    L.push([Math.cos(a) * len * rng.float(0.18, 0.4), len * (top ? rng.float(0.12, 0.22) : rng.float(-0.02, 0.06)), Math.sin(a) * len * 0.15, len * rng.float(0.07, 0.11)]);
    if (L.length >= 11 && rng.chance(0.5)) break;
  }
  return L;
}

/** the plan as Homestead's clouds read it: height, edgeDist and rimRadius (from SkyGround) */
// (look round 4, R4-S3) a ring cloud keeps off the rim's lip on screen: its half height on screen (x its length) plus a
// margin (m), seen from the camera's fixed 30 degrees; and it always drifts at least minDrift of the wind's pace
const RIM_CLEAR = { half: 0.5, margin: 2.5, sinE: Math.sin(Math.PI / 6), cosE: Math.cos(Math.PI / 6), minDrift: 0.45, deep: [8, 22] };
// the underside's tip (world y, terrain's)
const UNDER_TIP = -45;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function planFor(G) {
  const L = G.L;
  return { height: (x, z) => G.surfaceAt(x, z), edgeDist: (x, z) => (L.edgeDist ? L.edgeDist(x, z) : -1), rimRadius: (a) => G.rimRadius(a) };
}

export class PeakClouds extends IslandClouds {
  constructor({ scene, G, seed = 31, count = 46 }) {
    super({ scene, L: planFor(G), seed, count });
    this.G = G;
    recolour(this.material);
    modelled(this.material);
    // the highest ground near each point, from the peak's own grid (Homestead's covers -90..90 at 6 m: the same, but
    // with the cloud sea at -60 off the rim)
    const H = this.hiGrid;
    for (let j = 0; j < H.n; j++) for (let i = 0; i < H.n; i++) H.data[j * H.n + i] = G.hiAt(H.x0 + i * H.step, H.z0 + j * H.step);
    // (look round 4, R4-S3) the rim's lip by angle (from the plan's centre): the highest ground in the last 6 m inside
    // the rim, for keepOffRim
    const NA = G.rim.length;
    this.lip = new Float32Array(NA);
    this.deep = new Float32Array(NA);
    for (let i = 0; i < NA; i++) {
      const a = (i / NA) * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a), r = G.rim[i];
      let m = G.lo;
      for (let d = Math.max(0, r - 6); d <= r; d += 0.5) {
        const h = G.surfaceAt(G.cx + ux * d, G.cz + uz * d);
        if (h > -40) m = Math.max(m, h);
      }
      this.lip[i] = m;
      // how far under the lip's line the underside reaches on screen (m), seen from the rim's side: the underside read
      // as a cone from the rim at the lip down to its tip (about y -45) under the plan's centre
      this.deep[i] = clamp((m - UNDER_TIP) * RIM_CLEAR.cosE - r * RIM_CLEAR.sinE, RIM_CLEAR.deep[0], RIM_CLEAR.deep[1]);
    }
    this.scaleNow = 1;
    this._prev = new Float32Array(this.clouds.length * 2);
  }

  /** the rim's lip height towards angle a (from the plan's centre) */
  lipAt(a, arr = this.lip) {
    const NA = arr.length;
    const f = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * NA;
    const i = Math.floor(f), t = f - i;
    return arr[i % NA] * (1 - t) + arr[(i + 1) % NA] * t;
  }

  /** (look round 4, R4-S3) a ring cloud never straddles the rim's lip on screen. A puff drifting by at the lip's
   *  height a few metres out sat over the Landing's lip in the opening frame and read as a cotton ball stuck to the
   *  island (critic: crop-start-cloud). Seen from the camera's 30 degrees, a cloud d metres out from the rim and h
   *  metres under the lip sits d sin(30) + h cos(30) from the lip's line on screen whichever side of the peak it is on
   *  (in front of the rim it is under the line, behind it over it); keep that over the cloud's half height on screen,
   *  the underside's own depth under the line (a puff in front of the dark underside read as the same cotton ball one
   *  step lower) and a margin, by moving it out from the rim (rate 1 at once, else eased). So puffs pass under the
   *  underside or well out beyond the rim, and the condition never depends on the azimuth (a turning camera never
   *  moves a cloud) */
  keepOffRim(c, rate) {
    const G = this.G;
    const dx = c.pos.x - G.cx, dz = c.pos.z - G.cz;
    const rr = Math.hypot(dx, dz);
    if (rr < 1e-3) return;
    const a = Math.atan2(dz, dx);
    const len = c.len * this.scaleNow;
    const need = (RIM_CLEAR.half * len + RIM_CLEAR.margin + this.lipAt(a, this.deep) - (this.lipAt(a) - c.pos.y) * RIM_CLEAR.cosE) / RIM_CLEAR.sinE;
    if (need <= 0) return;
    const want = G.rimRadius(a) + need;
    if (rr >= want) return;
    const k = rate * (want - rr);
    c.pos.x += (dx / rr) * k;
    c.pos.z += (dz / rr) * k;
  }

  respawn(c, view, prewarm) {
    super.respawn(c, view, prewarm);
    c.lobes = lumpyCumulus(this.rng, c.len);
    if (c.kind === 'ring') {
      // beside the peak at its own height: from below the landing up to about the summit's level
      const G = this.G;
      const k = this.rng.next();
      c.pos.y = G.lo - 24 + (G.hi + 22) * k * k * 0.6 + (G.hi + 22) * 0.4 * k;
      // a ring cloud at the peak's own height stays a little further out (it would sit on the rim or the terraces)
      if (c.pos.y > G.lo - 8) {
        const a = Math.atan2(c.pos.z / 0.92, c.pos.x);
        const rr = Math.hypot(c.pos.x, c.pos.z / 0.92);
        const min = G.rimRadius(a) + 16 + c.len;
        if (rr < min) c.pos.set(Math.cos(a) * min, c.pos.y, Math.sin(a) * min * 0.92);
      }
      this.keepOffRim(c, 1);
    }
  }

  /** after Homestead's drift: ring clouds at the peak's height flow round it (Homestead's flow round the island only
   *  acts below y 14; the peak stands 32 m tall), so none parks on the summit or the terraces */
  update(dt, ctx) {
    this.scaleNow = ctx.scale || 1;
    const P = this._prev;
    this.clouds.forEach((c, i) => { P[i * 2] = c.pos.x; P[i * 2 + 1] = c.pos.z; });
    super.update(dt, ctx);
    const G = this.G;
    // (look round 4, R4-S3) Homestead's flow round the island stalls at its two stagnation points (up- and downwind of
    // the cylinder), where a ring cloud hung still beside the rim: keep every ring cloud drifting at least at RIM_CLEAR.
    // minDrift of the wind's pace, the missing part along the rim in the wind's sense; then keep it off the lip
    if (dt > 0) {
      const sp = 0.35 + 1.15 * (ctx.windStrength || 0);
      const wx = ctx.wind?.x || 0, wz = ctx.wind?.y || 0;
      this.clouds.forEach((c, i) => {
        if (c.kind !== 'ring' || !c.placed) return;
        const v = Math.hypot(c.pos.x - P[i * 2], c.pos.z - P[i * 2 + 1]) / dt;
        const lack = RIM_CLEAR.minDrift * sp - v;
        if (lack <= 0 || Math.abs(c.pos.x - P[i * 2]) > 20) return; // (a respawn jumps)
        const dx = c.pos.x - G.cx, dz = c.pos.z - G.cz;
        const rr = Math.hypot(dx, dz) || 1;
        let tx = -dz / rr, tz = dx / rr;
        if (tx * wx + tz * wz < 0) { tx = -tx; tz = -tz; }
        c.pos.x += tx * lack * dt;
        c.pos.z += tz * lack * dt;
      });
    }
    for (const c of this.clouds) if (c.kind === 'ring') this.keepOffRim(c, Math.min(1, dt * 0.8));
    for (const c of this.clouds) {
      if (c.kind !== 'ring' || c.pos.y < 14 || c.pos.y > G.hi + 14) continue;
      const a = Math.atan2(c.pos.z / 0.92, c.pos.x);
      const rr = Math.hypot(c.pos.x, c.pos.z / 0.92);
      const min = G.rimRadius(a) + 10 + c.len * 0.6;
      if (rr < min) {
        const k = Math.min(1, dt * 0.8) * (min - rr);
        c.pos.x += Math.cos(a) * k;
        c.pos.z += Math.sin(a) * k * 0.92;
      }
    }
  }
}

/** the cloud sea under and round the volcano; anchors: [{ x, z }] heaps that stay put (under the lava falls) */
export function peakSea({ scene, anchors = [], y = -58 }) {
  const sea = new CloudSea({ scene, anchors, y });
  recolour(sea.material);
  // (the forge: two runs of columns where the sea may show, so a view whose two lower corners look past the rim
  // does not draw the sea across the whole width)
  sea.material.uniforms.uSeaClip = { value: new THREE.Vector4(-1e9, 1e9, 0, -1) };
  modelled(sea.material, [1, 0.4, 2, 0.3]);
  splitSea(sea);
  return sea;
}

// (look round 3, R3-S1) The sea's lobes were laid out for the whole-peak view: heap lobes up to about 10 m round and
// the deep floor's flat puffs 19 to 26 m. At play zoom (ppu 13) one of those is half the frame or more, a flat fill
// with long smooth arcs and one giant disc edge (critic: crop-sky-disc-hermit, crop-sky-spur-day). Every big lobe now
// carries a heap of children: as the view zooms in (uSplit, set by sky.js) and only where the lobe is big on screen,
// the lobe shrinks to a core and its children grow out of it (a heap lobe's on its sphere, towards the top and the
// outside; a floor puff's in a ring round its rim and a few over its middle, shaded as billows of a low flat heap),
// so no lobe is wider than about a fifth of a play frame and every seam inside the heap is a lumpy rim. The
// whole-peak view (uSplit 0) is exactly as before: the children are culled in the vertex shader.
const SPLIT = {
  heapMin: 3.6, // heap lobes from this radius (m) get children
  heapKid: 5.2, // a heap child's largest radius (m): about 135 art px across at ppu 13
  floorKid: [4.4, 6.2], // a floor child's radius range (m)
};

const hashXZ = (x, z) => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

function splitSea(sea, seed = 913) {
  const rng = new Rng(seed);
  const names = ['aLobe', 'aCloud', 'aInfo', 'aShape', 'aAnim'];
  const A = sea.attrs;
  const src = Object.fromEntries(names.map((k) => [k, A[k].array]));
  const out = Object.fromEntries([...names, 'aSplit'].map((k) => [k, []]));
  const get = (k, i) => Array.from(src[k].subarray(i * 4, i * 4 + 4));
  const put = (lobe, cl, info, shape, anim, split) => {
    out.aLobe.push(...lobe);
    out.aCloud.push(...cl);
    out.aInfo.push(...info);
    out.aShape.push(...shape);
    out.aAnim.push(...anim);
    out.aSplit.push(...split);
  };
  // a child's own phase (its own bob and its own lumpy rim: the sea's lobes are seeded from aAnim)
  const kidAnim = (anim) => [rng.float(0, 6.28), anim[1] * rng.float(0.5, 0.9), anim[2], anim[3] * rng.float(0.85, 1.15)];
  let kids = 0;
  for (let i = 0; i < sea.count; i++) {
    const lobe = get('aLobe', i), cl = get('aCloud', i), info = get('aInfo', i), shape = get('aShape', i), anim = get('aAnim', i);
    const r = lobe[3];
    const flat = shape[2] > 0.5;
    if (flat) {
      // the deep floor's flat puff: a ring of billows round its rim and a filled disc of them over its middle, those a
      // little higher (a low dome); the flat core that is left shrinks to 0.3 of its radius under them. The billows are shaded as one low flat heap (a mass ellipsoid as
      // wide as the puff and 4 m tall, its top at the floor's level), so they keep the floor's tone and its broad light
      const top = cl[1];
      put(lobe, cl, info, shape, anim, [0, 0, 0, 0.3]);
      const kr = Math.min(SPLIT.floorKid[1], Math.max(SPLIT.floorKid[0], r * 0.27));
      const ring = 0.8;
      const n = Math.max(6, Math.round((Math.PI * 2 * ring * r) / (kr * 1.45)));
      const a0 = rng.float(0, Math.PI * 2);
      // (their base 16 m under the floor's top, under their round bottoms: a flat cut there drew a long straight edge
      // across the bank wherever a lower billow showed under it; their bellies dither down a tone over the lowest metres)
      const kidCl = [cl[0], top - 2.5, cl[2], top - 16];
      const kidInfo = [info[0], info[1], info[2], 11];
      const kidShape = [r * 1.02, 4, 0, shape[3]];
      const addKid = (a, d, kk, up = 0) => {
        const cr = kk * rng.float(0.85, 1.12);
        const ky = top - cr * rng.float(0.35, 0.6) + up;
        const off = [Math.cos(a) * d, (ky - lobe[1]) / r, Math.sin(a) * d];
        kidShape[2] = -(sea.count + kids + 1);
        // (w < -1: a floor puff's child, its radius -w - 1 of the puff's; the vertex shader shrinks it towards the
        // horizon as it does the puff)
        put(lobe, kidCl, kidInfo, kidShape.slice(), kidAnim(anim), [...off, -1 - cr / r]);
        kids++;
      };
      for (let k = 0; k < n; k++) addKid(a0 + ((k + rng.float(-0.25, 0.25)) / n) * Math.PI * 2, ring + rng.float(-0.06, 0.04), kr);
      const inner = r > 21 ? 7 : 6;
      const b0 = rng.float(0, Math.PI * 2);
      for (let k = 0; k < inner; k++) {
        const d = Math.sqrt((k + 0.5) / inner) * 0.55;
        addKid(b0 + k * 2.39996 + rng.float(-0.3, 0.3), d, kr * 0.95, (0.6 - d) * rng.float(1.5, 3));
      }
    } else if (r > SPLIT.heapMin) {
      // a heap lobe: a core of about half its radius and three to five children on its sphere, spread over its top and
      // its outside (away from the heap's centre), their outer edges about where the lobe's was. Each heap its own
      // billow size (0.75 to 1.2 of SPLIT.heapKid), the ones near a lobe's top a little smaller
      const hk = 0.75 + 0.45 * hashXZ(cl[0], cl[2]);
      const kr = Math.min(SPLIT.heapKid * hk, r * 0.56);
      const n = r < 5.5 ? 3 : r < 8 ? 4 : 5;
      put(lobe, cl, info, shape, anim, [0, 0, 0, Math.max(0.45, Math.min(0.62, kr / r + 0.04))]);
      // the outward direction in xz (from the heap's centre)
      let ox = lobe[0] - cl[0], oz = lobe[2] - cl[2];
      const ol = Math.hypot(ox, oz);
      if (ol > 1e-3) { ox /= ol; oz /= ol; } else { const a = rng.float(0, Math.PI * 2); ox = Math.cos(a); oz = Math.sin(a); }
      const a0 = rng.float(0, Math.PI * 2);
      for (let k = 0; k < n; k++) {
        // spread round the lobe (golden angle), heights from a little under the middle to near the top, leaning out
        const a = a0 + k * 2.39996;
        const yk = -0.15 + 0.85 * ((k + 0.5) / n) + rng.float(-0.08, 0.08);
        const h = Math.sqrt(Math.max(0, 1 - yk * yk));
        let dx = Math.cos(a) * h + ox * 0.45, dz = Math.sin(a) * h + oz * 0.45;
        const dl = Math.hypot(dx, dz) || 1;
        dx = (dx / dl) * h;
        dz = (dz / dl) * h;
        const cr = kr * (rng.float(0.82, 1.08) - 0.3 * Math.max(0, yk - 0.35));
        const d = Math.max(0.3, 1.02 - cr / r);
        put(lobe, cl, info, shape, kidAnim(anim), [dx * d, yk * d, dz * d, -cr / r]);
        kids++;
      }
    } else {
      put(lobe, cl, info, shape, anim, [0, 0, 0, 0]);
    }
  }
  const n = out.aLobe.length / 4;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attrs = {};
  for (const k of [...names, 'aSplit']) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(out[k]), 4);
    geo.setAttribute(k, a);
    attrs[k] = a;
  }
  geo.instanceCount = n;
  sea.mesh.geometry.dispose();
  sea.mesh.geometry = geo;
  sea.attrs = attrs;
  sea.count = n;
  sea.restCount = n;
  sea.grey = -1;
  sea.material.uniforms.uSplit = { value: 0 };
  sea.kids = kids;
}
