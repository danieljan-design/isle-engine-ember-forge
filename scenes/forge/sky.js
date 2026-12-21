import * as THREE from 'three';
import { U, makeMaterial } from '../../engine/material.js';
import { hexToLinear } from '../../engine/palette.js';
import { MOUNTAIN_U, FORGE_U, FORGE_HEAT_U, FORGE_HEAT_COLUMNS, SQUALL_WRAP, mountainFrontAir } from '../../engine/shaders.js';
import { FORGE_MOOD_NAMES, FORGE_WEATHER_NAMES } from '../../engine/env.js';
import { smoothstep, clamp, vnoise, lerp } from '../../engine/noise.js';
import { SkyGround, SEA_Y } from './sky-ground.js';
import { PeakClouds, peakSea, CLOUD_U, FG_CLOUD_U } from './sky-clouds.js';
import { ForgeAir } from './sky-air.js';
import { VentPlume } from './sky-plume.js';
import { VolcanicBolt } from './sky-bolt.js';
import { Eruptions } from './sky-erupt.js';
import { VentThroat } from './sky-throat.js';
import { TownWarm, TOWN } from './sky-town.js';
import './sky-ramps.js';

// Ember Forge's sky, volcano and weathers (docs/forge/DESIGN.md section 6; docs/forge/sky.md;
// docs/forge/notes/engine-ready.md):
//   - the forge profile (engine/env.js: the hours, the weathers' numbers, the mood, the lava heat, the ash cover) and
//     the forge composite (engine/shaders.js: the heat shimmer, the pale sun, the stepped lights in the air);
//   - the cloud sea below, smoky and warm, glowing orange where the lava falls pour into it; ring clouds at the
//     island's level; the lava's red underlight on the clouds at night;
//   - the vent's smoke plume (sky-plume.js) and its glowing throat;
//   - the small eruptions on a seeded schedule (sky-erupt.js): rumble, smoke, a spark fountain, lava bombs that arc,
//     land, glow and cool; sky.erupt(size) for the finale and the capture tool;
//   - the six weathers renamed (Clear, Smoke, Ember rain, Ash fall, Steam, the Fire blizzard: env's ids stay), the
//     Fire blizzard the star: burning ash and embers in streaks, a red-black sky, a red glow veil swallowing the far
//     walls, spark spindrift off the ridges, violet-white volcanic lightning over the vent (sky-bolt.js), the lava
//     brightening, eruptions more often, a clearing round the smith's ember pot;
//   - the season slot as the volcano's mood (Asleep, Stirring, Awake, Rumbling);
//   - one wind for everyone: sky.wind (also world.wind), the Monastery's API.
// Everything that flies spawns round the view (sky-air.js), so the cost stays flat wherever the camera goes.

const DEG = Math.PI / 180;
const lin = (hex) => new THREE.Vector3(...hexToLinear(hex));

// the Fire blizzard's air: the glow veil (the fog colour the far walls fade into), the sky, the fronts' streaks
// (look round 1, S1: darker and ashier from far out, black and ash with ember streaks, not a red soup)
const FIRE_DAY = { fog: lin('#4a2a26'), top: lin('#120809'), mid: lin('#28100f'), bot: lin('#5a2a22'), front: lin('#c8582a') };
const FIRE_NIGHT = { fog: lin('#2e1a1c'), top: lin('#0a0506'), mid: lin('#170909'), bot: lin('#3a1614'), front: lin('#c84a18') };
// Smoke: a dark lid
// (look round 1, S2: a darker sky under the lid)
const SMOKE_DAY = { fog: lin('#54463f'), top: lin('#1e191b'), mid: lin('#342c2c'), bot: lin('#544640') };
const SMOKE_NIGHT = { fog: lin('#1c1416'), top: lin('#0a0709'), mid: lin('#130d10'), bot: lin('#2a1517') };
// Smoke's lid (the forge composite's fgSmoke): its banks' colour by day and at night, its height over the crater's
// highest ground, its drift (m/s per unit of wind) and the field's scale
// (look round 4, R4-W4: the banks read as flat brown fog cards: smaller, more solid heaps with lit tops and darker
// bellies, and deeper shadows with clear gaps; scale was 0.022 / 0.042, the banks' share a level 0.26)
// (look round 4, finisher: the composite's fgSmoke is two layers of heaped banks now, three flat tones each. bank: a
// bank's cover (its body's alpha, was a 0.36 wash per level), shadow: the ground shadow per level (two levels), top: how
// much lighter the lit top, belly: how much darker the lower layer (it lies in the upper one's shade), drop: how far
// under the lid the lower layer drifts (m), mid: how much the banks thin in the middle of the screen)
const LID = { day: lin('#372e2e'), night: lin('#150e10'), over: 8, drift: 1.6, scale: 0.034, scaleClose: 0.062, bank: 0.88, shadow: 0.2, top: 1.7, belly: 0.25, drop: 12, mid: 0.35 };
// (R4-W2) Ember rain by day: a warm cast on the light and a little glow in the air, so the embers have something to burn in
const EMBER_DAY = { sun: [1.03, 0.92, 0.82], shade: [1.1, 0.92, 0.86], air: [0.014, 0.004, 0.001] };
// Ash fall: a grey ash sky
const ASH_DAY = { fog: lin('#786d68'), top: lin('#4a4447'), mid: lin('#6a6262'), bot: lin('#8c817c') };
// Steam: the vapour layer's colour by day (lit) and at night (the lava's red on it)
const STEAM_DAY = lin('#b3a8a4');
const STEAM_NIGHT = lin('#3a2427');
// the clear day's ash haze sky (the composite's mtSky bands) and the pale sun
// (look round 4: a cleaner day with a cool note, a hazy blue over a pale warm horizon; it was a grey-mauve smog,
// top #5b586a, mid #736c77, low #93867f, haze #b4a292, streak #a7988e)
const DAY_SKY = { top: lin('#526488'), mid: lin('#7586a2'), low: lin('#a6abb5'), haze: lin('#e0d0b4'), streak: lin('#cfc8c0') };
const DAY_SKY_SPAN = { perPPU: 18, min: 120, max: 300 };
const SUN_C = lin('#f2e4c6');
// the dusk rim catching the last light: blood-orange above the line, violet shade below
const RIM_WARM = new THREE.Vector3(1.34, 0.84, 0.7);
const RIM_COOL = new THREE.Vector3(0.84, 0.78, 0.92);
// the morning's warm smoky light on the upper rim, the crater still in shade
const RIM_COOL_DAWN = new THREE.Vector3(0.86, 0.82, 0.9);
// the lava's light: on the cloud sea under a fall, on the plume's foot, an eruption's burst, the underlight
const FALL_GLOW = lin('#ff7a26').multiplyScalar(0.55);
const THROAT_GLOW = lin('#ff6a20').multiplyScalar(0.5);
const BURST_GLOW = lin('#ff8a30').multiplyScalar(0.8);
const UNDER = lin('#6e1a0c').multiplyScalar(0.9);
const BURST_LIGHT = new THREE.Vector3(1.1, 0.48, 0.16);
const BOLT_LIGHT = new THREE.Vector3(0.7, 0.62, 1.15);
// (S8) a firework burst's light: gold on the plume and the clouds, warm on the crater's walls
const FW_GLOW = lin('#ffc65a').multiplyScalar(0.9);
const FW_LIGHT = new THREE.Vector3(1.15, 0.78, 0.36);
const BOLT_FLASH = new THREE.Vector3(0.62, 0.5, 0.9);
// (look round 1) the glow by zoom (FORGE_U.uFgGlow): a tight 3 x 3 glow under ppu `tight`, the blurred one from
// `full`, the wide quarter-res halo only from wide[0] to wide[1]; far out, emitters under `small` lend no halo
const GLOW_ZOOM = { tight: 5, full: 11, gain: 1.6, small: 0.3, wide: [8, 13] };
// the gust fronts' spacing (m)
const FRONT_SPACING = 120;
// (look round 2, R2-S1) the warm bounce round the Lowlands' ember vents and hot pools (engine/material.js U.uFgWarm*):
// how far it reaches from the mouth's rim (m) and how strong, for a vent, a geyser's pool (the big one), the Ashwood's
// hot spring and its pool; its strength by day and at night; the colours (linear, on the albedo like the lava's)
const WARM = { fall: [6.5, 1.8], shore: [5.5, 1.7], lift: 1.2, vent: [4.2, 1], geyser: [3.4, 0.7], geyserBig: [4.4, 0.8], spring: [3.2, 0.55], day: 0.16, night: 0.95, rise: 2.6, ventC: [0.5, 0.15, 0.035], poolC: [0.24, 0.15, 0.07] };
// (look round 2, R2-S2) the Fire blizzard far out (ppu 4 to 8): the veil (day, night), the fog, and the light on the
// land (the key up, the shade down a little, so the far frame has its blacks and its lit tops through the storm)
const FIRE_FAR = { veil: [0.04, 0.028], veilPlay: [0.026, 0.034], fog: [0.14, 0.3], key: 1.15, shade: 0.93, keyN: 1.1 };
// (look round 2, R2-S3) the moods read at dusk: Awake the sky's foot and the clouds under the island glowing red, a
// warm fill on the land, embers in the air from dusk; Rumbling (as round 1) an ash haze, a grey sea, a dimmer light;
// Asleep a calm, cool mauve dusk, more stars, the clouds' bellies dark, the ash cover on the rim and roofs
const MOOD = {
  awake: { bot: lin('#ff4e22'), botN: lin('#6a1a14'), mid: lin('#8e2234'), midN: lin('#2c0c14'), k: 0.6, sea: lin('#ff5a1e').multiplyScalar(0.8), fill: [1.08, 0.97, 0.92], cloud: [1.16, 0.9, 0.8] },
  asleep: { bot: lin('#b47078'), botN: lin('#2a1a2c'), mid: lin('#4c2e58'), midN: lin('#140c1c'), k: 0.55, light: [0.95, 0.97, 1.04], cloud: [0.86, 0.88, 1.0] },
  rumbling: { light: 0.93, sea: 0.55 },
};
// (look round 2) the light cap: the finale's wide frame shows 56 lights (the town's lamps lit in a wave); the cap is
// baked at 56 once at build and held at the plan's 48 except while the finale's heat is up (sky.heatBoost)
const LIGHTS = { bake: 56, finale: 56 };
// (look round 4, R4-W1) an eruption from far out read as a firework ball over the vent. Now: the finale's firework
// shells only fly in the finale (while the lava's heat boost is up; fireworks.on true forces them, false never); an
// eruption of `from` or more throws a column of big black ash puffs for a few seconds, lit orange from below by a
// wide glow at the vent, more and bigger bombs, the sky's top going dark and its foot red, the cloud sea under the
// island glowing. Rumbling: a steady dark column and a glow at the vent that swells and sinks every few seconds.
const ERUPT = {
  from: 0.45,
  // (look round 4, finisher) the big one's column: longer (5.4 s of puffs at up to 14 m/s, was 4.6 s at 16; faster and the head leaves the top of the whole-land frame), wider (puffs from 8 m growing to 26, was 4 to 18, from a 2.6 m mouth), for
  // longer, and with a rolling head: the first `head` seconds' puffs are `headR` times the size and every puff drifts
  // out from the axis at up to `out` m/s as its push is spent, so the top spreads into a cauliflower crown
  column: { dur: [1.6, 5.4], every: 0.07, vy: [8, 14], r0: [3.5, 8], r1: [12, 26], life: [18, 30], spread: 2.6, dark: 1.5, head: 0.8, headR: 1.25, out: [3, 9], hold: 0.85 },
  // (the glow sits low in the column and reaches far up it: orange at the foot, stepping to black ash at the head)
  glow: { r: [12, 70], up: 4, k: 12, hold: [3.4, 5.2] },
  bombs: 9, // more bombs in a big one (times how far over `from` it is)
  skyTop: lin('#150a0d'), skyTopK: 0.8, skyTopN: lin('#0c0507'), dayMid: lin('#55241f'), dayLow: lin('#b0452a'), dayFoot: lin('#f08a48'),
  air: [0.05, 0.014, 0.003], airN: [0.03, 0.008, 0.002],
  sea: 1.8, seaDay: 0.9,
  rumble: { dark: 0.6, rise: 0.85, wide: 1.45, glow: [0.5, 0.9], r: 8, beat: 1.9, light: 0.8 },
};

export async function build(ctx) {
  const { scene, rig, env, engine, world, layout: L } = ctx;
  const t0 = performance.now();
  if (!L || typeof L.height !== 'function') throw new Error('[sky] needs the plan (ctx.layout with height and edgeDist)');
  if (env.profile !== 'forge') env.setProfile('forge', { engine });
  const F = env.forge;

  const G = new SkyGround(L);
  // ---- the vent (the plan's VENT: its throat pit, else SITES.vent or the summit, else the plan's highest point) ----
  const VT = L.VENT;
  const vs = VT || L.SITES?.vent || L.SITES?.summit || G.summit[0] || { x: 0, z: 0 };
  const vent = new THREE.Vector3(vs.x, 0, vs.z);
  vent.y = Number.isFinite(VT?.throatY) ? VT.throatY : Number.isFinite(vs.y) ? vs.y : L.height(vs.x, vs.z);
  // (look round 1: if the drawn cone's pit floor stands higher than the plan's throatY, the throat sits on the floor)
  {
    const th = ctx.modules?.terrain?.heightAt?.(vs.x, vs.z) ?? L.height(vs.x, vs.z);
    if (Number.isFinite(th) && th > vent.y + 0.3 && th < vent.y + 30) vent.y = th - 0.1;
  }
  const throatR = Number.isFinite(VT?.throat) ? VT.throat : 1.9;
  // the throat's mouth: a little over the throat pit's floor (the plume starts there)
  const mouth = vent.clone();
  mouth.y += 0.4;

  // ---- the lava falls into the cloud sea (the plan's LAVA.falls that pour off the rim): a heap of cloud stays put
  // under each, glowing orange ----
  const falls = [];
  for (const f of L.LAVA?.falls || []) {
    const fx = f?.x ?? f?.foot?.x ?? f?.lip?.x ?? (Array.isArray(f) ? f[0] : undefined);
    const fz = f?.z ?? f?.foot?.z ?? f?.lip?.z ?? (Array.isArray(f) ? f[1] : undefined);
    if (!Number.isFinite(fx) || !Number.isFinite(fz)) continue;
    // (a fall inside the crater, into a pool, does not reach the sea)
    if (Number.isFinite(f.bottom) && f.bottom > -15) continue;
    let nx = f.nx, nz = f.nz;
    if (!Number.isFinite(nx) || !Number.isFinite(nz)) {
      const a = Math.atan2(fz - G.cz, fx - G.cx);
      nx = Math.cos(a);
      nz = Math.sin(a);
    }
    // (look round 3: the north-west and harbour falls drift off sideways as they fall, so the heap and the glow sit
    // under the lava module's drawn foot when it has one, not under the plan's lip)
    const foot = f.name && ctx.modules?.lava?.falls?.[f.name]?.bottom;
    if (foot && Number.isFinite(foot.x) && Number.isFinite(foot.z)) falls.push({ x: foot.x + nx * 2, z: foot.z + nz * 2, k: 1 });
    else falls.push({ x: fx + nx * 6, z: fz + nz * 6, k: 1 });
  }
  const clouds = new PeakClouds({ scene, G });
  const sea = peakSea({ scene, anchors: falls });
  const air = new ForgeAir({ scene, G });
  const plume = new VentPlume({ scene, vent: mouth, slots: 170 });
  const bolt = new VolcanicBolt({ scene });
  const erupt = new Eruptions({ seed: 4242 });

  // steam rises off the lava (every 3 m of it), and off the falls' lips
  {
    const B = L.BOUNDS || { x0: -70, x1: 70, z0: -66, z1: 66 };
    if (typeof L.lavaAt === 'function') {
      for (let z = B.z0; z <= B.z1; z += 3) for (let x = B.x0; x <= B.x1; x += 3) {
        const y = L.lavaAt(x, z);
        if (y !== null && y !== undefined && Number.isFinite(y)) air.steamSrc.push({ x, y, z });
      }
    }
  }

  // ---- (look round 1) the lava's red bounce: a map of the lava round the island for the materials (engine/material.js
  // ISLE_FGLAVA): the distance to the nearest lava, its height and the direction to it, 1 m a texel ----
  if (typeof L.lavaAt === 'function') {
    const B = L.BOUNDS || { x0: -70, x1: 70, z0: -66, z1: 66 };
    const cell = 1, R = 10;
    const nx = Math.ceil((B.x1 - B.x0) / cell) + 1, nz = Math.ceil((B.z1 - B.z0) / cell) + 1;
    const ly = new Float32Array(nx * nz).fill(NaN);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const y = L.lavaAt(B.x0 + i * cell, B.z0 + j * cell);
      if (y !== null && y !== undefined && Number.isFinite(y)) ly[j * nx + i] = y;
    }
    const dist = new Float32Array(nx * nz).fill(R), dy = new Float32Array(nx * nz), dxv = new Float32Array(nx * nz), dzv = new Float32Array(nx * nz);
    const r = Math.ceil(R / cell);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const y = ly[j * nx + i];
      if (Number.isNaN(y)) continue;
      dist[j * nx + i] = 0;
      dy[j * nx + i] = y;
      // (only lava texels on the lava's edge reach out)
      let edge = false;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + a, jj = j + b;
        if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && Number.isNaN(ly[jj * nx + ii])) edge = true;
      }
      if (!edge) continue;
      for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
        const ii = i + a, jj = j + b;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
        const k = jj * nx + ii;
        if (!Number.isNaN(ly[k])) continue;
        const d = Math.hypot(a, b) * cell;
        if (d < dist[k]) {
          dist[k] = d;
          dy[k] = y;
          dxv[k] = -a / (d || 1);
          dzv[k] = -b / (d || 1);
        }
      }
    }
    const px = new Uint8Array(nx * nz * 4);
    for (let k = 0; k < nx * nz; k++) {
      px[k * 4] = Math.round(clamp(dist[k] / R) * 255);
      px[k * 4 + 1] = Math.round(clamp((dy[k] + 20) / 80) * 255);
      px[k * 4 + 2] = Math.round((dxv[k] * 0.5 + 0.5) * 255);
      px[k * 4 + 3] = Math.round((dzv[k] * 0.5 + 0.5) * 255);
    }
    const tex = new THREE.DataTexture(px, nx, nz);
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    tex.userData.forge = true;
    U.uFgLava.value = tex;
    U.uFgLavaB.value.set(B.x0 - cell / 2, B.z0 - cell / 2, 1 / (nx * cell), 1 / (nz * cell));
    U.uFgLavaK.value.w = R;
  }

  // ---- (look round 2, R2-S1) the warm bounce round the ember vents, the geysers' pools and the Ashwood's hot spring:
  // a map of the pools (0.5 m a texel over the sources' box), strength with its falloff baked in, the ground's height,
  // vent (0) or hot water (1) ----
  // (look round 4, R4-L5) the same map carries the lit town's warm fill (sky-town.js), so it covers the whole land
  let townWarm = null;
  {
    const src = [];
    const gy = (x, z) => ctx.modules?.terrain?.heightAt?.(x, z) ?? L.height(x, z);
    for (const m of L.MOUTHS || []) {
      if (!Number.isFinite(m.x) || !Number.isFinite(m.z)) continue;
      const [R, k] = m.kind === 'vent' ? WARM.vent : m.big ? WARM.geyserBig : WARM.geyser;
      src.push({ x: m.x, z: m.z, r0: m.pit ?? 0.5, R: R + (m.r ?? 1.5) * 0.35, k, kind: m.kind === 'vent' ? 0 : 1 });
    }
    const S0 = L.STREAM;
    if (S0?.source) src.push({ x: S0.source.x, z: S0.source.z, r0: 0.6, R: WARM.spring[0], k: WARM.spring[1], kind: 1 });
    if (S0?.pool) src.push({ x: S0.pool.x, z: S0.pool.z, r0: S0.pool.r ?? 1, R: (S0.pool.r ?? 1) + WARM.spring[0] * 0.8, k: WARM.spring[1] * 0.8, kind: 1 });
    // (look round 3, R3-S1) the main fall's foot in the lagoon: its warm bounce reaches out over the harbour's quay
    // (WARM.fall m past the churn), so the quay's ash by night carries the fall's light, not one flat lavender
    const mf = ctx.modules?.lava?.falls?.main;
    if (mf?.lagoon && mf.bottom) src.push({ x: mf.bottom.x, z: mf.bottom.z, y: mf.bottom.y + WARM.lift, r0: 1.6, R: 1.6 + WARM.fall[0], k: WARM.fall[1], kind: 0 });
    // the lagoon's shore and the harbour river's banks past the quays: the lava's glow carried WARM.shore m up onto the
    // quay and the open ash beside the river, in the same dithered steps (the lava's own red light keeps to a narrow
    // band at its edge on flat ground); their height is the lava's plus WARM.lift, so the banks over it take the light
    const LG = L.LAVA?.lagoon;
    if (LG && Number.isFinite(LG.r)) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        src.push({ x: LG.x + Math.cos(a) * LG.r * 0.9, z: LG.z + Math.sin(a) * LG.r * 0.9, y: LG.y + WARM.lift, r0: 0.4, R: 0.4 + WARM.shore[0], k: WARM.shore[1], kind: 0 });
      }
    }
    const HR = (L.LAVA?.rivers || []).find((r) => r.name === 'harbour');
    if (HR?.pts?.length > 1) {
      let acc = 99;
      for (let i = 1; i < HR.pts.length; i++) {
        const [ax, az] = HR.pts[i - 1], [bx, bz, by, bw] = HR.pts[i];
        acc += Math.hypot(bx - ax, bz - az);
        if (acc < 2.5) continue;
        acc = 0;
        src.push({ x: bx, z: bz, y: by + WARM.lift, r0: (bw ?? 1.5) * 0.8, R: (bw ?? 1.5) * 0.8 + WARM.shore[0] * 0.85, k: WARM.shore[1] * 0.85, kind: 0 });
      }
    }
    {
      const B = L.BOUNDS || { x0: -70, x1: 70, z0: -66, z1: 66 };
      let x0 = B.x0, x1 = B.x1, z0 = B.z0, z1 = B.z1;
      for (const q of src) {
        q.y = q.y ?? gy(q.x, q.z);
        x0 = Math.min(x0, q.x - q.R - 1); x1 = Math.max(x1, q.x + q.R + 1);
        z0 = Math.min(z0, q.z - q.R - 1); z1 = Math.max(z1, q.z + q.R + 1);
      }
      const cell = 0.5;
      const nx = Math.ceil((x1 - x0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1;
      const px = new Uint8Array(nx * nz * 4);
      for (const q of src) {
        const i0 = Math.max(0, Math.floor((q.x - q.R - x0) / cell)), i1 = Math.min(nx - 1, Math.ceil((q.x + q.R - x0) / cell));
        const j0 = Math.max(0, Math.floor((q.z - q.R - z0) / cell)), j1 = Math.min(nz - 1, Math.ceil((q.z + q.R - z0) / cell));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(x0 + i * cell - q.x, z0 + j * cell - q.z);
          const f = clamp(1 - (d - q.r0) / (q.R - q.r0));
          const v = Math.min(1, q.k * f * f * (3 - 2 * f));
          const o = (j * nx + i) * 4;
          if (v * 255 > px[o]) {
            px[o] = Math.round(v * 255);
            px[o + 1] = Math.round(clamp((q.y + 20) / 80) * 255);
            px[o + 2] = q.kind * 255;
          }
        }
      }
      for (let k = 3; k < px.length; k += 4) px[k] = 255;
      const tex = new THREE.DataTexture(px, nx, nz);
      tex.magFilter = tex.minFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      U.uFgWarm.value = tex;
      U.uFgWarmB.value.set(x0 - cell / 2, z0 - cell / 2, 1 / (nx * cell), 1 / (nz * cell));
      U.uFgWarmC.value.set(...WARM.ventC);
      U.uFgWarmD.value.set(...WARM.poolC);
      townWarm = new TownWarm({ px, nx, nz, x0, z0, cell, tex }, gy);
    }
  }

  // ---- (the Lowlands) the low ground the Steam weather lies on: the crater's floor and the lobes below it, 2 m a texel
  // (the lowest ground within about 6 m, blurred), and where the land is ----
  {
    const B = L.BOUNDS || { x0: -70, x1: 70, z0: -66, z1: 66 };
    const cell = 2;
    const nx = Math.ceil((B.x1 - B.x0) / cell) + 1, nz = Math.ceil((B.z1 - B.z0) / cell) + 1;
    const lowG = new Float32Array(nx * nz), land = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = B.x0 + i * cell, z = B.z0 + j * cell;
      let m = Infinity, on = 0;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
        const h = G.surfaceAt(x + a * 2, z + b * 2);
        if (h > SEA_Y + 1) { m = Math.min(m, h); on++; }
      }
      lowG[j * nx + i] = Number.isFinite(m) ? m : G.lo;
      land[j * nx + i] = G.surfaceAt(x, z) > SEA_Y + 1 ? 1 : on > 20 ? 0.5 : 0;
    }
    const px = new Uint8Array(nx * nz * 4);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let sh = 0, sl = 0, n = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const ii = Math.min(nx - 1, Math.max(0, i + a)), jj = Math.min(nz - 1, Math.max(0, j + b));
        sh += lowG[jj * nx + ii]; sl += land[jj * nx + ii]; n++;
      }
      const k = (j * nx + i) * 4;
      px[k] = Math.round(clamp((sh / n + 60) / 120) * 255);
      px[k + 1] = Math.round(clamp(sl / n) * 255);
      px[k + 3] = 255;
    }
    const tex = new THREE.DataTexture(px, nx, nz);
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    FORGE_U.uFgFloor.value = tex;
    FORGE_U.uFgFloorB.value.set(B.x0 - cell / 2, B.z0 - cell / 2, 1 / (nx * cell), 1 / (nz * cell));
  }
  // the land's widest reach from its centre (the Smoke lid covers it all)
  let rimMax = 0;
  for (let i = 0; i < G.rim.length; i++) rimMax = Math.max(rimMax, G.rim[i]);
  // the crater's floor (the fireworks burst over it)
  const craterY = L.height(G.cx, G.cz);

  // ---- the vent's glowing throat: a disc of glow in the cone's mouth, a warm light, a column of hot air ----
  // (look round 1, S5: stepped rings from a hot heart to dark walls, crust plates riding on it, by day a third of the
  // night's glow: sky-throat.js)
  const ventThroat = new VentThroat({ scene, at: vent.clone().add(new THREE.Vector3(0, 0.15, 0)), r: throatR });
  const throat = ventThroat.mesh;
  // (look round 1, E2) far out (under ppu 6) the small lights are carried by emissive alone (engine/core.js farLights)
  engine.farLights = { ppu: 6, radius: 5.5 };
  // (look round 2) the cap baked at 56 once (no recompile mid-finale), held at the plan's cap except in the finale
  const capBase = engine.lightCap;
  if (engine._lx && capBase < LIGHTS.bake && typeof engine.setLightCap === 'function') {
    engine.setLightCap(LIGHTS.bake);
    engine.lightLimit = capBase;
  }
  const throatLight = engine.addLight({ pos: vent.clone().add(new THREE.Vector3(0, 2.2, 0)), radius: 6, color: '#ff6a24', intensity: 1.1, night: false, flicker: 'brazier' });

  // ---- the heat columns (engine-ready.md (a)): the air over things with no hot surface in view under it ----
  const heat = {
    list: [],
    /** column({ x, y, z, r, h, k }): a vertical column of hot air (base y, radius r, height h, strength k 0..1) */
    column(o = {}) {
      const c = { x: 0, y: 0, z: 0, r: 1, h: 3, k: 0.7, ...o };
      c.set = (p) => Object.assign(c, p);
      c.remove = () => {
        const i = heat.list.indexOf(c);
        if (i >= 0) heat.list.splice(i, 1);
      };
      heat.list.push(c);
      return c;
    },
  };
  const ventCol = heat.column({ x: vent.x, y: vent.y, z: vent.z, r: throatR + 0.9, h: 7, k: 0.85 });

  // ---- the cloud sea's glow points (engine-ready.md: sky.seaGlow), one per fall to start with ----
  const glows = [];
  const seaGlow = (o = {}) => {
    const g = { x: 0, z: 0, y: -47, r: 15, k: 1, ...o };
    g.set = (p) => Object.assign(g, p);
    g.remove = () => {
      const i = glows.indexOf(g);
      if (i >= 0) glows.splice(i, 1);
    };
    glows.push(g);
    return g;
  };
  for (const f of falls) seaGlow({ x: f.x, z: f.z });

  // ---- the lights on landed lava bombs (a small pool of engine lights, handed out in turn) ----
  const crustLights = Array.from({ length: 6 }, () => ({ l: engine.addLight({ pos: new THREE.Vector3(0, -100, 0), radius: 2.6, color: '#ff6a24', intensity: 0, night: false, on: false }), t: 0, k: 0 }));
  let crustNext = 0;

  // ---- per-frame view and weather state (reused, no allocations per frame) ----
  const view = { T: new THREE.Vector3(), right: new THREE.Vector3(), fg: new THREE.Vector3(), HW: 20, HH: 12, ppu: 18, wind: new THREE.Vector2(1, 0), active: true, sinE: 0.5, cosE: 0.866 };
  const W = { clear: 1, smoke: 0, ember: 0, storm: 0, steam: 0, ash: 0, day: 1, night: 0, coverage: 0.3, grey: 0, scale: 1 };

  // ---- the wind: one for everyone (the Monastery's API) ----
  const wind = {
    dir: new THREE.Vector3(1, 0, 0),
    base: 0.3,
    gust: 0,
    storm: 0,
    heavy: 0,
    strength(y = 0) {
      const t = clamp((y - G.lo + 4) / (G.hi - G.lo + 4));
      return this.base * (0.6 + 0.7 * t * t * (3 - 2 * t)) * (1 + 0.5 * this.gust);
    },
    at(x, y, z, out = new THREE.Vector3()) {
      const k = this.strength(y) * (0.82 + 0.36 * vnoise(x * 0.05 + env.time * 0.4 * this.dir.x, z * 0.05 + env.time * 0.4 * this.dir.z, 17));
      return out.set(this.dir.x * k, 0, this.dir.z * k);
    },
  };
  if (world) world.wind = wind;
  let gustWas = 0;

  function readView() {
    const a = rig.azimuth * DEG;
    const e = rig.elevation * DEG;
    view.T.copy(rig.target);
    view.right.set(Math.cos(a), 0, -Math.sin(a));
    view.fg.set(-Math.sin(a), 0, -Math.cos(a));
    view.sinE = Math.sin(e);
    view.cosE = Math.cos(e);
    view.ppu = rig.ppu;
    view.HW = engine.low.w / 2 / rig.ppu;
    view.HH = engine.low.h / 2 / rig.ppu;
    view.active = rig.ppu > 7;
    view.wind.copy(env.wind);
  }
  function readWeather() {
    const w = env.weights;
    W.clear = w.clear; W.smoke = w.cloudy; W.ember = w.rain; W.storm = w.storm; W.steam = w.fog; W.ash = w.snow;
    W.coverage = 0.3 * w.clear + 0.65 * w.cloudy + 0.45 * w.rain + 0.2 * w.storm + 0.15 * w.fog + 0.55 * w.snow;
    W.grey = 0.2 * w.clear + 1.0 * w.cloudy + 0.5 * w.rain + 2.0 * w.storm + 0.45 * w.fog + 0.85 * w.snow;
    W.scale = 1 + 0.12 * w.cloudy + 0.2 * w.storm + 0.08 * w.snow;
    const h = env.hour;
    W.day = smoothstep(5.6, 7.2, h) * (1 - smoothstep(18.4, 19.8, h));
    W.night = clamp(1 - smoothstep(4.9, 6.5, h) + smoothstep(19.0, 20.6, h));
  }
  readView();
  readWeather();
  const lastT = new THREE.Vector3().copy(rig.target);
  let lastPPU = rig.ppu, lastAz = rig.azimuth;
  const shadowDrift = new THREE.Vector2(U.uCloudOffset.value.x, U.uCloudOffset.value.y);
  env.cloudOffsetOwned = true;
  let gustDrift = 0, cloudDrift = 0, frontDrift = 0, sheetDrift = 0;
  const lidDrift = new THREE.Vector2();
  const AIR = { view, wind, time: 0, area: 1, ash: 0, ember: 0, emberLite: 0, storm: 0, steam: 0, drift: 0, squall: 0, front: 0, frontSpacing: FRONT_SPACING, crests: null };
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();

  // the sea skip (the Monastery's): from ppu 7 the sea is not drawn where the island covers the view
  const SEA_SLACK = 0.5;
  const seaKey = { x: NaN, z: NaN, y: NaN, ppu: 0, az: 0, w: 0, h: 0, hidden: false, lo: 0, hi: 0 };
  const rayTop = G.hi + 14, rayBot = G.min - 2;
  function rayLands(sx, sy) {
    const { T, right, fg, sinE, cosE } = view;
    for (let y = rayTop; y >= rayBot; y -= 0.75) {
      const D = (sy - cosE * (y - T.y)) / sinE;
      const x = T.x + right.x * sx + fg.x * D, z = T.z + right.z * sx + fg.z * D;
      const gy = G.surfaceAt(x, z);
      if (gy >= y) return gy > -40 && G.inside(x, z) > 1.5;
    }
    return false;
  }
  function seaHidden(clip) {
    clip.set(-1e9, 1e9, 0, -1);
    if (rig.ppu < 7) return false;
    const k = seaKey, T = rig.target;
    const slid = Math.hypot(T.x - k.x, T.y - k.y, T.z - k.z);
    if (!(slid < SEA_SLACK && k.ppu === rig.ppu && k.az === rig.azimuth && k.w === engine.low.w && k.h === engine.low.h)) {
      k.x = T.x; k.z = T.z; k.y = T.y; k.ppu = rig.ppu; k.az = rig.azimuth; k.w = engine.low.w; k.h = engine.low.h;
      const hw = view.HW + 2, hh = view.HH + 2;
      const n = Math.max(8, Math.ceil((2 * hw) / 2));
      // the failing columns in runs: the first run, and the span of all the others (a view whose two lower corners
      // look past the rim gets two narrow runs instead of the whole width)
      let lo1 = Infinity, hi1 = -Infinity, lo2 = Infinity, hi2 = -Infinity, prev = false;
      let runs = 0;
      for (let i = 0; i <= n; i++) {
        const sx = -hw + (2 * hw * i) / n;
        const fail = !rayLands(sx, hh) || !rayLands(sx, -hh);
        if (fail && !prev) runs++;
        if (fail) {
          if (runs === 1) { lo1 = Math.min(lo1, sx); hi1 = sx; }
          else { lo2 = Math.min(lo2, sx); hi2 = sx; }
        }
        prev = fail;
      }
      k.hidden = runs === 0;
      const st = (2 * hw) / n;
      k.lo = lo1 - st; k.hi = hi1 + st;
      k.lo2 = runs > 1 ? lo2 - st : 0; k.hi2 = runs > 1 ? hi2 + st : -1;
    }
    if (k.hidden) return true;
    const dx = (T.x - k.x) * view.right.x + (T.z - k.z) * view.right.z;
    const c = engine.low.w / 2;
    const px = (v) => c + (v - dx) * rig.ppu;
    clip.set(px(k.lo - SEA_SLACK) - 2, px(k.hi + SEA_SLACK) + 2, k.hi2 > k.lo2 ? px(k.lo2 - SEA_SLACK) - 2 : 0, k.hi2 > k.lo2 ? px(k.hi2 + SEA_SLACK) + 2 : -1);
    return false;
  }
  // where the cloud bank's top lies on the screen (the Monastery's bankTop, for the day sky's bands)
  const BANK_Y = -56;
  const bankKey = { x: NaN, z: NaN, y: NaN, ppu: 0, az: 0, h: 0, v: 0.6 };
  function bankTop() {
    const k = bankKey, T = rig.target;
    if (k.x === T.x && k.z === T.z && k.y === T.y && k.ppu === rig.ppu && k.az === rig.azimuth && k.h === engine.low.h) return k.v;
    k.x = T.x; k.z = T.z; k.y = T.y; k.ppu = rig.ppu; k.az = rig.azimuth; k.h = engine.low.h;
    const R = sea.R || 265;
    const { fg, sinE, cosE } = view;
    let best = -Infinity;
    for (let t = -R; t <= 2 * R; t += 4) {
      const x = T.x + fg.x * t, z = T.z + fg.z * t;
      const d = Math.hypot(x, z);
      if (d > R * 0.98) continue;
      const far = smoothstep(R * 0.7, R * 0.98, d);
      const u = t * sinE + (BANK_Y - 40 * far - T.y) * cosE;
      if (u > best) best = u;
    }
    k.v = Number.isFinite(best) ? 0.5 + (best * rig.ppu) / engine.low.h : 0.5;
    return k.v;
  }

  // ---- the eruptions: the timeline's hooks ----
  const burst = { k: 0, size: 0, y: 0 };
  const rng = erupt.rng;
  // bombs fly out over the outer slopes: away from the island's middle through the vent (one in five falls inwards)
  const outA = Math.atan2(vent.z - G.cz, vent.x - G.cx);
  // (the Lowlands) where far bombs may land: round the Flats and the Ashwood (the plan's sites), if the plan has them
  const lobeTargets = [];
  for (const [k, r] of [['flats', 18], ['ashwood', 14]]) {
    const st = L.SITES?.[k];
    if (st && Number.isFinite(st.x) && G.surfaceAt(st.x, st.z) > SEA_Y + 1) lobeTargets.push({ x: st.x, z: st.z, r });
  }
  const hooks = {
    rumble(e) {
      world?.emit?.('rumble', { size: e.size, t: env.time });
    },
    burst(e) {
      plume.burst(e.size);
      F.pulse = Math.max(F.pulse, 0.45 + 0.55 * e.size);
      burst.k = 1;
      burst.size = e.size;
      world?.emit?.('erupt', { size: e.size, x: vent.x, y: vent.y, z: vent.z });
    },
    tick(e, dt) {
      const s = e.size;
      // (look round 1, S8) the finale's fireworks: a big one (over 0.8) also fires shells that burst high over the
      // crater's middle (sky.fireworks): three for erupt(1), each 150 to 250 stars, 14 to 18 m across
      if (s > 0.8 && (api.fireworks.on === true || (api.fireworks.on === 'finale' && (F.boostGoal > 0.001 || F.boost > 0.05)))) {
        const FW = api.fireworks;
        const nShell = Math.max(1, Math.min(FW.max, 1 + Math.round((s - 0.8) * 10)));
        e.shells = e.shells || 0;
        while (e.shells < nShell && e.t >= FW.first + e.shells * FW.every) {
          const k = e.shells++;
          const c = FW.at || fwCentre;
          const side = (k % 3 === 0 ? 0 : k % 3 === 1 ? -1 : 1) * FW.spread + rng.float(-3, 3);
          const ax = Math.cos(rig.azimuth * DEG), az = -Math.sin(rig.azimuth * DEG);
          const bx = c.x + ax * side + rng.float(-3, 3), bz = c.z + az * side + rng.float(-3, 3);
          const by = craterY + rng.float(FW.height[0], FW.height[1]);
          air.shell(mouth.x, mouth.y + 0.5, mouth.z, bx, by, bz, FW.flight * rng.float(0.9, 1.1), Math.round(rng.float(FW.stars[0], FW.stars[1]) * (0.8 + 0.2 * s)), rng.float(FW.across[0], FW.across[1]));
        }
      }
      // the spark fountain: for about 1.4 s (longer in a big one)
      const dur = 1.2 + 1.6 * s;
      if (e.t < dur) {
        const rate = (70 + 330 * s) * (1 - 0.5 * (e.t / dur));
        e.sparks += rate * dt;
        while (e.sparks >= 1) {
          e.sparks -= 1;
          const a = rng.float(0, Math.PI * 2), h = rng.float(1.5, 4.5) * (0.7 + 0.8 * s);
          // (look round 1, S8: the fountain twice as high, so it reads at ppu 7)
          const vy = rng.float(10, 17) * (0.75 + 0.6 * s) * 1.42;
          const glit = s > 0.85 && rng.chance(0.18) ? s : 0;
          air.spark(mouth.x + rng.float(-0.6, 0.6), mouth.y + 0.3, mouth.z + rng.float(-0.6, 0.6), Math.cos(a) * h, vy, Math.sin(a) * h, rng.float(1.3, 2.6) * 1.42 * (glit ? 1.1 : 1), rng.chance(0.15), glit);
        }
      }
      // (look round 4, R4-W1) a big one: a column of black ash pouring up for a few seconds
      if (s >= ERUPT.from) {
        const C = ERUPT.column, u = clamp((s - ERUPT.from) / (1 - ERUPT.from));
        if (e.t < lerp(C.dur[0], C.dur[1], u)) {
          // (finisher) while the column pours, the eruption's light on the land and sky holds (it used to fade from the
          // first second, so the frame was back to plain day before the column stood)
          F.pulse = Math.max(F.pulse, (0.45 + 0.55 * s) * C.hold);
          e.col = (e.col || 0) + dt / C.every;
          while (e.col >= 1) {
            e.col -= 1;
            const hd = e.t < C.head ? C.headR : 1;
            const pf = plume.puff(lerp(C.vy[0], C.vy[1], u) * rng.float(0.6, 1) * (hd > 1 ? 1.08 : 1), lerp(C.r0[0], C.r0[1], u) * hd, lerp(C.r1[0], C.r1[1], u) * hd, lerp(C.life[0], C.life[1], u), C.dark, false, C.spread);
            const oa = rng.float(0, Math.PI * 2), ov = lerp(C.out[0], C.out[1], u) * rng.float(0.5, 1);
            pf.ox = Math.cos(oa) * ov;
            pf.oz = Math.sin(oa) * ov;
            pf.vy0 = pf.vy;
          }
        }
      }
      // the bombs: thrown over the first 0.9 s, aimed to land on the outer slopes (one in six into the lava lake when
      // the plan has one: never into the town)
      const nb = Math.round(2 + 6 * s + (s > 0.85 ? 4 : 0) + ERUPT.bombs * clamp((s - ERUPT.from) / (1 - ERUPT.from)));
      const due = Math.min(nb, Math.floor((e.t / 0.9) * nb) + 1);
      while (e.bombs < due) {
        e.bombs++;
        let tx, tz;
        const lake = L.LAVA?.lake;
        // (the Lowlands) a share of a bigger eruption's bombs fly far out onto the lobes: the Obsidian Flats and the
        // Ashwood (never the harbour's quays and buildings), on open ground
        const lobe = s > 0.35 && lobeTargets.length && rng.chance(0.28) ? lobeTargets[rng.int(0, lobeTargets.length - 1)] : null;
        if (lobe) {
          let ok = false;
          for (let k = 0; k < 6 && !ok; k++) {
            const a = rng.float(0, Math.PI * 2), d = Math.sqrt(rng.next()) * lobe.r;
            tx = lobe.x + Math.cos(a) * d;
            tz = lobe.z + Math.sin(a) * d;
            ok = G.surfaceAt(tx, tz) > SEA_Y + 1 && !G.water(tx, tz) && (!L.zones?.reserved || !(L.zones.reserved(tx, tz) > 0.5));
          }
          if (!ok) { tx = lobe.x; tz = lobe.z; }
        } else if (lake && Number.isFinite(lake.x) && rng.chance(0.16)) {
          const a = rng.float(0, Math.PI * 2), d = Math.sqrt(rng.next()) * (lake.r || 6) * 0.7;
          tx = lake.x + Math.cos(a) * d;
          tz = lake.z + Math.sin(a) * d;
        } else {
          const a = outA + rng.float(-1.1, 1.1);
          const d = rng.float(10, 26) * (0.8 + 0.5 * s);
          tx = mouth.x + Math.cos(a) * d;
          tz = mouth.z + Math.sin(a) * d;
        }
        let ty = G.surfaceAt(tx, tz);
        if (ty < -40) ty = -40;
        const vy = rng.float(11, 16) * (0.85 + 0.35 * s);
        const g = 9.8;
        const y0 = mouth.y + 0.4;
        const T = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * (y0 - ty)))) / g;
        air.bomb(mouth.x, y0, mouth.z, (tx - mouth.x) / T, vy, (tz - mouth.z) / T, rng.float(0.26, 0.42) * (0.9 + 0.3 * s));
      }
    },
    bolt() {
      api.lightning();
    },
  };
  // (S8) the firework bursts now: each lights the plume's underside and the clouds (a glow point) and the crater's
  // walls (a stepped light) for about a second
  const shells = [];
  air.onShell = (x, y, z, k) => {
    shells.push({ x, y, z, k: Math.min(1.4, 0.6 + k), t: 0 });
    if (shells.length > 4) shells.shift();
  };
  // where the shells burst by default: over the crater's middle
  const fwCentre = { x: G.cx, z: G.cz };
  air.onLand = (x, y, z, size, lava) => {
    world?.emit?.('bomb', { x, y, z, size, lava });
    try {
      ctx.modules?.lava?.splash?.(x, z, size);
    } catch (e) {
      if (!air._splashWarn) console.warn('[sky] lava.splash failed', e);
      air._splashWarn = true;
    }
    if (!lava && y > -40) {
      const c = crustLights[crustNext];
      crustNext = (crustNext + 1) % crustLights.length;
      c.l.pos.set(x, y + 0.6, z);
      c.l.on = true;
      c.t = 0;
      c.k = 0.6 + size;
    }
  };

  const api = {
    wind,
    ground: G,
    clouds,
    cloudSea: sea,
    particles: air,
    plume,
    bolt,
    eruptions: erupt,
    throat,
    vent,
    heat,
    state: W,
    names: { weather: FORGE_WEATHER_NAMES, mood: FORGE_MOOD_NAMES },
    /**
     * (look round 1, S8) the finale's fireworks (erupt over 0.8): at (xz, null = over the crater's middle), heights over
     * the crater floor (m), the bursts' spread across the view (m), stars per shell, burst size (m across), the shells'
     * flight (s), the first shell's and the next ones' delay after the burst (s), at most this many per eruption
     */
    fireworks: { on: 'finale', at: null, height: [25, 35], spread: 13, stars: [150, 250], across: [20, 26], flight: 2.4, first: 0.1, every: 0.5, max: 3 },
    /** an eruption now (size 0..1: 0.2 a cough, 1 the finale's fireworks); the rumble runs `lead` seconds before the burst */
    erupt(size = 0.5, lead = 1.2) {
      const e = erupt.start(size, lead);
      hooks.rumble(e);
      return e;
    },
    /** a volcanic bolt now (over the vent, in the ash cloud) */
    lightning() {
      // from a high puff of the plume (the ash cloud) when there is one, down to the cone or across the cloud
      let top = null, best = -1;
      for (const p of plume.puffs) {
        if (!p.live || p.age < 4 || p.ring) continue;
        const sc = p.y - vent.y + erupt.rng.float(0, 8);
        if (sc > best) { best = sc; top = p; }
      }
      // (its main channel two art pixels wide: the copy one pixel to the screen's right)
      const side = tmpV.set(Math.cos(rig.azimuth * DEG), 0, -Math.sin(rig.azimuth * DEG)).multiplyScalar(1 / Math.max(rig.ppu, 1));
      // (look round 1, S1: far out the vent sits at the top of the frame and a bolt high in the ash cloud fell off it,
      // so there it strikes lower: from the plume's foot downwind, down onto the cone's flank, inside the frame)
      if (rig.ppu < 7.5) {
        const rr = erupt.rng;
        const up = clamp(view.HH * 0.9 - (view.sinE * ((vent.x - rig.target.x) * view.fg.x + (vent.z - rig.target.z) * view.fg.z) + view.cosE * (vent.y - rig.target.y)), 0, 60) / view.cosE;
        const lean = rr.float(6, 16);
        tmpV2.set(vent.x + wind.dir.x * lean + rr.float(-5, 5), vent.y + Math.max(6, Math.min(26, up * 0.85)) * rr.float(0.7, 1), vent.z + wind.dir.z * lean + rr.float(-5, 5));
        const a = Math.atan2(wind.dir.z, wind.dir.x) + rr.float(-1.2, 1.2), d = rr.float(9, 22);
        const bx = vent.x + Math.cos(a) * d, bz = vent.z + Math.sin(a) * d;
        const bottom = new THREE.Vector3(bx, Math.max(G.surfaceAt(bx, bz), vent.y - 22), bz);
        bolt.strike(vent.x, vent.y, vent.z, wind.dir, tmpV2.clone(), side.clone(), bottom);
      } else bolt.strike(vent.x, vent.y, vent.z, wind.dir, top && best > 12 ? tmpV2.set(top.x, top.y, top.z) : null, side.clone());
      F.flashNow = 1;
      env.emit('lightning', 1);
      world?.emit?.('lightning', { x: bolt.hit.x, y: bolt.hit.y, z: bolt.hit.z, k: 1 });
    },
    /** one perfect smoke ring from the vent (the midnight egg) */
    smokeRing() {
      return plume.ring();
    },
    /** the cloud sea's glow under a lava fall: seaGlow({ x, z, r, k }) returns a handle (set, remove) */
    seaGlow,
    /** the lava heat's boost (the finale): ease to k (0..1) over seconds */
    heatBoost(k, seconds = 3) {
      F.boostGoal = clamp(k);
      F.boostRate = seconds > 0 ? 1 / seconds : 1e6;
    },
    /** the volcano's mood: 0 Stirring, 1 Awake, 2 Rumbling, 3 Asleep (the season slot); instant for stills */
    setMood(i, instant = false) {
      env.setSeason(i, instant);
      // (look round 2, R2-S3: an instant mood for a still brings its ash cover with it, as env.settle does)
      if (instant) {
        F.ashNow = Math.max(env.seasonWeight(3) * F.ashWinter, env.mixWeather().snowFall > 0.3 ? F.ashFall : 0);
        env.snowCover = F.ashNow;
      }
    },
    mood() {
      return FORGE_MOOD_NAMES[env.seasonIndex];
    },
    /** skip drawing the cloud sea while the island covers the whole view (false draws it always, for A/B checks) */
    seaSkip: true,
    /** the storm thins round the smith's ember pot in the Fire blizzard (false: off, for A/B checks) */
    lampClear: true,
    /** (look round 2) the light limit follows the finale (56 while its heat is up, else the plan's cap); false leaves
     * engine.lightLimit to whoever sets it (A/B checks, or a quest that drives it itself) */
    lightsAuto: true,
    perf(n = 60) {
      const gl = engine.renderer.getContext();
      const px = new Uint8Array(4);
      const draw = () => globalThis.__isle?.render?.();
      draw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t = performance.now();
      for (let i = 0; i < n; i++) {
        draw();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      }
      return { ms: (performance.now() - t) / n, calls: engine.stats.calls, tris: engine.stats.tris, particles: air.n, puffs: plume.alive };
    },
    update(dt) {
      readView();
      readWeather();
      const moved = Math.hypot(rig.target.x - lastT.x, rig.target.z - lastT.z);
      const cut = moved > view.HW * 0.3 || Math.abs(Math.log(rig.ppu / lastPPU)) > 0.2 || Math.abs(rig.azimuth - lastAz) > 20;
      lastT.copy(rig.target);
      lastPPU = rig.ppu;
      lastAz = rig.azimuth;

      // the wind (a gale with gust fronts in the Fire blizzard)
      wind.dir.set(env.wind.x, 0, env.wind.y);
      wind.base = env.windStrength;
      wind.storm = W.storm;
      wind.heavy = W.storm;
      const t = env.time;
      const swell = 0.5 + 0.5 * Math.sin(t * 0.41) * Math.sin(t * 0.173 + 1.3) + 0.18 * Math.sin(t * 1.13 + 0.4);
      wind.gust = smoothstep(0.5, 0.95, swell) * (0.35 + 0.65 * W.storm);
      if (W.storm > 0.001) {
        const T = rig.target;
        const fr = mountainFrontAir(T.x, T.y, T.z, T.y + 2, view.fg.x * view.cosE, view.fg.z * view.cosE, view.sinE, wind.dir.x, wind.dir.z, frontDrift, FRONT_SPACING);
        wind.gust = Math.max(wind.gust, W.storm * (0.4 + 0.55 * smoothstep(0.15, 0.7, fr)));
      }
      if (world?.emit && W.storm > 0.5 && wind.gust > 0.6 && gustWas <= 0.6) world.emit('gust', wind.gust);
      gustWas = wind.gust;
      gustDrift = (gustDrift + dt * (6 + 9 * wind.gust) * (0.4 + 0.6 * W.storm)) % SQUALL_WRAP;
      frontDrift = (frontDrift + dt * (16 + 6 * wind.gust)) % FRONT_SPACING;
      cloudDrift += dt * (0.5 + 1.2 * wind.base);
      // the smoke lid drifts with the wind (wrapped, so the composite's noise never sees a huge argument)
      lidDrift.x = (lidDrift.x + wind.dir.x * LID.drift * (0.6 + wind.base) * dt) % 4096;
      lidDrift.y = (lidDrift.y + wind.dir.z * LID.drift * (0.6 + wind.base) * dt) % 4096;

      // the eruptions and the lightning
      erupt.update(dt, env.time, env, hooks);
      burst.k = Math.max(0, burst.k - dt / (burst.size >= ERUPT.from ? lerp(ERUPT.glow.hold[0], ERUPT.glow.hold[1], burst.size) + 2.4 * burst.size : 1.6 + 1.6 * burst.size));
      for (let i = 0; i < shells.length; i++) if ((shells[i].t += dt) > 1.6) shells.splice(i--, 1);
      bolt.update(dt);
      for (const c of crustLights) {
        if (!c.l.on) continue;
        c.t += dt;
        const cool = c.t / 18;
        c.l.intensity = c.k * Math.max(0, 1 - cool) * (1.2 - 0.2 * Math.sin(c.t * 9));
        if (cool >= 1) c.l.on = false;
      }

      clouds.update(dt, { wind: env.wind, windStrength: env.windStrength, view, cut, scale: W.scale, land: 0, viewOn: 0 });
      sea.update(dt, { wind: env.wind, windStrength: env.windStrength });

      // the plume: thicker when Awake or Rumbling and in Smoke, thin when Asleep, torn by the Fire blizzard
      const moodK = 0.55 * env.seasonWeight(0) + 0.85 * env.seasonWeight(1) + 1.0 * env.seasonWeight(2) + 0.2 * env.seasonWeight(3);
      plume.k = clamp(moodK + 0.25 * W.smoke + 0.15 * W.storm + 0.1 * W.ash);
      plume.dark = clamp(ERUPT.rumble.dark * env.seasonWeight(2) + 0.3 * W.smoke + 0.3 * W.storm);
      // (look round 1, S7: Awake a taller plume, Rumbling a dark, low, wide one)
      // (look round 4: Rumbling a steady dark column, not a low heap)
      plume.rise = 1 + 0.5 * env.seasonWeight(1) + (ERUPT.rumble.rise - 1) * env.seasonWeight(2);
      plume.wide = 1 + (ERUPT.rumble.wide - 1) * env.seasonWeight(2) - 0.2 * env.seasonWeight(3);
      // in Smoke the plume rises into the lid and spreads out along it
      plume.lid.y = G.hi + LID.over;
      plume.lid.k = W.smoke;
      plume.update(dt, { wind, cut });

      // the air
      AIR.time = env.time;
      AIR.area = (engine.low.w * engine.low.h) / (804 * 454);
      AIR.ash = W.ash;
      AIR.ember = W.ember;
      // (a few embers drift on a still night when the volcano is awake)
      // (look round 2, R2-S3: Awake from dusk)
      AIR.emberLite = Math.max(W.night, env.seasonWeight(1) * (1 - W.day) * 0.8) * W.clear * (env.seasonWeight(1) + 0.5 * env.seasonWeight(2));
      AIR.storm = W.storm;
      AIR.steam = W.steam;
      AIR.drift = smoothstep(0.35, 0.8, W.storm);
      AIR.night = W.night;
      AIR.squall = gustDrift;
      AIR.front = frontDrift;
      // the buildings' roof ridges join the crests once they are there
      if (!AIR.crests) {
        const rid = ctx.modules?.buildings?.ridges;
        AIR.crests = Array.isArray(rid) && rid.length ? G.crests.concat(rid) : null;
      }
      air.update(dt, AIR);
      sheetDrift = (sheetDrift + dt * (air.speed || 0)) % 65536;
      townWarm?.update(dt);
      const cs = (0.35 + 1.15 * env.windStrength) * U.uCloudScale.value;
      shadowDrift.x -= env.wind.x * cs * dt;
      shadowDrift.y -= env.wind.y * cs * dt;
    },
    post(post) {
      readView();
      readWeather();
      const h = env.hour;
      const night = W.night;
      const st = U.uSunTint.value, sh = U.uShadeTint.value;
      const storm = W.storm;
      // (look round 2, R2-S3) the moods' weights, and how much of their look shows by the hour (most at dusk and night)
      const mAwake = env.seasonWeight(1), mRumble = env.seasonWeight(2), mAsleep = env.seasonWeight(3);
      const moodH = (1 - 0.6 * W.day) * (1 - storm);

      // ---- the clouds: the hour's light, the weather's ramp, the sea skip ----
      CLOUD_U.uNight.value = night;
      CLOUD_U.uNightLift.value = 0;
      CLOUD_U.uSunset.value = Math.max(smoothstep(16.9, 18.3, h) * (1 - smoothstep(19.0, 19.9, h)), smoothstep(5.0, 5.9, h) * (1 - smoothstep(6.8, 7.8, h)));
      CLOUD_U.uFlash.value = bolt.on * 0.07;
      const dim = 1 - 0.08 * storm;
      const nd = 1 - 0.12 * night;
      CLOUD_U.uGain.value.set(dim * nd, dim * nd, dim * nd);
      clouds.gain.set(dim * nd, dim * nd, dim * nd);
      // (look round 1, S1: in the Fire blizzard the cloud sea goes dark with ash, the frame's blacks)
      CLOUD_U.uSeaGain.value.setScalar(1 - (0.74 - 0.3 * smoothstep(6.5, 10, rig.ppu)) * storm);
      // (look round 2, R2-S3) the moods on the clouds: Awake lit red from the island, Asleep a cool mauve
      {
        const aw = mAwake * moodH, as = mAsleep * moodH;
        if (aw + as > 0.001) {
          for (let i = 0; i < 3; i++) {
            const g = 1 + (MOOD.awake.cloud[i] - 1) * aw + (MOOD.asleep.cloud[i] - 1) * as;
            CLOUD_U.uGain.value.setComponent(i, CLOUD_U.uGain.value.getComponent(i) * g);
            clouds.gain.setComponent(i, clouds.gain.getComponent(i) * g);
            CLOUD_U.uSeaGain.value.setComponent(i, CLOUD_U.uSeaGain.value.getComponent(i) * g);
          }
        }
      }
      U.uCloudOffset.value.copy(shadowDrift);
      const seaClip = sea.material.uniforms.uSeaClip.value;
      // (look round 1, perf: in the Fire blizzard at play zoom the storm's air all but swallows the sea, so it is not
      // drawn and the composite puts the storm's air where it showed: about 0.7 ms at the town at night)
      const swallowed = api.seaSkip && storm > 0.85 && rig.ppu > 9.5;
      FORGE_U.uFgSea.value.y = swallowed ? 0.9 : 0;
      sea.mesh.visible = !swallowed && !(api.seaSkip && seaHidden(seaClip));
      if (!api.seaSkip) seaClip.set(-1e9, 1e9, 0, -1);
      sea.material.uniforms.uSplit.value = smoothstep(6, 10, rig.ppu);
      clouds.sync({ view, coverage: W.coverage, land: 0, grey: W.grey, scale: W.scale, viewOn: 0 });
      sea.setGrey(W.grey * 0.85 + MOOD.rumbling.sea * mRumble * (1 - storm));
      plume.grey = clamp(0.9 * W.smoke + 2 * storm + 0.4 * W.ash);
      plume.gain.setScalar(1 - 0.1 * night);
      plume.sync();

      // ---- the lava's light on the clouds: under each fall, on the plume's foot, an eruption's burst; the red
      // underlight on the bellies over the island at night ----
      {
        const hk = 0.6 + 0.6 * F.heat;
        let n = 0;
        const P = FG_CLOUD_U.uFgGlowP.value, C = FG_CLOUD_U.uFgGlowC.value;
        for (const g of glows) {
          if (n >= 7) break;
          P[n].set(g.x, g.y, g.z, g.r);
          C[n].set(FALL_GLOW.x, FALL_GLOW.y, FALL_GLOW.z, g.k * hk * (0.55 + 0.45 * night));
          n++;
        }
        // (look round 4, R4-W1) a big eruption's glow reaches far up its ash column, so the column is lit orange from
        // below; Rumbling's glow swells and sinks
        const big = burst.size >= ERUPT.from ? burst.k : 0;
        const rb = mRumble * (1 - storm) * (ERUPT.rumble.glow[0] + ERUPT.rumble.glow[1] * (0.5 + 0.5 * Math.sin(env.time * ERUPT.rumble.beat)));
        P[n].set(mouth.x, mouth.y + 5 + ERUPT.glow.up * big * burst.size, mouth.z, (9 + 14 * burst.k * burst.size + (ERUPT.glow.r[1] - 23) * (big > 0 ? 0.55 + 0.45 * big : 0) * burst.size + ERUPT.rumble.r * rb) * (1 + 0.5 * mAwake * moodH));
        tmpV2.copy(THROAT_GLOW).lerp(BURST_GLOW, Math.max(burst.k, 0.5 * rb));
        C[n].set(tmpV2.x, tmpV2.y, tmpV2.z, (0.5 + 0.5 * night) * hk * (1 + 0.9 * mAwake * moodH - 0.45 * mAsleep + rb) + 1.2 * burst.k + (ERUPT.glow.k - 1.2) * big);
        n++;
        // (R2-S3) Awake: the clouds under the island glow red with the lava's light
        if (mAwake * moodH > 0.01 && n < 8) {
          P[n].set(G.cx, -47, G.cz, Math.max(60, rimMax * 0.95));
          C[n].set(MOOD.awake.sea.x, MOOD.awake.sea.y, MOOD.awake.sea.z, 1.6 * mAwake * moodH * hk);
          n++;
        }
        // (S8) each firework burst lights the plume's underside and the clouds round it
        for (const b of shells) {
          if (n >= 8) break;
          const f = Math.max(0, 1 - b.t / 1.4);
          P[n].set(b.x, b.y, b.z, 22);
          C[n].set(FW_GLOW.x, FW_GLOW.y, FW_GLOW.z, 1.6 * b.k * f * f);
          n++;
        }
        FG_CLOUD_U.uFgGlowN.value = n;
        // (R4-W1) an eruption lights the cloud sea under the island, by day too
        const pe = F.pulse * (2 - F.pulse);
        FG_CLOUD_U.uFgUnder.value.set((0.85 * night + 0.5 * storm * (1 - night) + 0.7 * mAwake * moodH * (1 - night)) * (0.7 + 0.5 * F.heat) * (1 - 0.7 * mAsleep) * (1 + ERUPT.sea * pe) + ERUPT.seaDay * pe * (1 - night), G.cx, G.cz, 95);
        FG_CLOUD_U.uFgUnderC.value.copy(UNDER);
        FG_CLOUD_U.uFgFlashC.value.copy(BOLT_FLASH);
      }

      // ---- the sky by weather (env's forge hours already set the clear sky) ----
      const sk = (D, N, k) => {
        if (!post.skyTop || k < 0.001) return;
        post.skyTop.lerp(tmpV.copy(D.top).lerp(N.top, night), k);
        post.skyMid.lerp(tmpV.copy(D.mid).lerp(N.mid, night), k);
        post.skyBottom.lerp(tmpV.copy(D.bot).lerp(N.bot, night), k);
        post.fogColor?.lerp(tmpV.copy(D.fog).lerp(N.fog, night), k);
      };
      sk(SMOKE_DAY, SMOKE_NIGHT, 0.85 * W.smoke);
      // (look round 1, S7: Rumbling hangs an ash haze over the island: a dimmer, greyer sky and a thin veil)
      {
        const rum = env.seasonWeight(2) * (1 - storm);
        if (rum > 0.001 && post.fogColor) {
          sk(ASH_DAY, SMOKE_NIGHT, 0.35 * rum * (1 - 0.5 * night));
          post.veil = (post.veil ?? 0) + 0.035 * rum;
          post.fog = Math.max(post.fog ?? 0, 0.16 * rum);
        }
      }
      sk(ASH_DAY, SMOKE_NIGHT, 0.7 * W.ash * (1 - 0.5 * night));
      // (look round 2, R2-S3) the moods at dusk and night: Awake a red sky's foot and a warm fill, Asleep a calm cool
      // mauve dusk with more stars, Rumbling (its haze above) a dimmer light and a greyer sea
      if (post.skyTop) {
        const aw = mAwake * moodH * (1 - W.smoke), as = mAsleep * moodH * (1 - W.smoke);
        if (aw > 0.001) {
          post.skyBottom.lerp(tmpV.copy(MOOD.awake.bot).lerp(MOOD.awake.botN, night), MOOD.awake.k * aw);
          post.skyMid.lerp(tmpV.copy(MOOD.awake.mid).lerp(MOOD.awake.midN, night), MOOD.awake.k * 0.7 * aw);
          for (let i = 0; i < 3; i++) sh.setComponent(i, sh.getComponent(i) * (1 + (MOOD.awake.fill[i] - 1) * aw));
        }
        if (as > 0.001) {
          post.skyBottom.lerp(tmpV.copy(MOOD.asleep.bot).lerp(MOOD.asleep.botN, night), MOOD.asleep.k * as);
          post.skyMid.lerp(tmpV.copy(MOOD.asleep.mid).lerp(MOOD.asleep.midN, night), MOOD.asleep.k * 0.8 * as);
          post.stars = (post.stars ?? 0) + 0.25 * as;
          for (let i = 0; i < 3; i++) {
            st.setComponent(i, st.getComponent(i) * (1 + (MOOD.asleep.light[i] - 1) * as));
            sh.setComponent(i, sh.getComponent(i) * (1 + (MOOD.asleep.light[i] - 1) * as));
          }
        }
        const rm = mRumble * (1 - storm);
        if (rm > 0.001) {
          st.multiplyScalar(1 + (MOOD.rumbling.light - 1) * rm);
          sh.multiplyScalar(1 + (MOOD.rumbling.light - 1) * rm);
        }
      }

      // ---- (look round 4, R4-W2) Ember rain by day: a warm cast and a little glow in the air ----
      {
        const ek = W.ember * (1 - night);
        if (ek > 0.001) {
          for (let i = 0; i < 3; i++) {
            st.setComponent(i, st.getComponent(i) * (1 + (EMBER_DAY.sun[i] - 1) * ek));
            sh.setComponent(i, sh.getComponent(i) * (1 + (EMBER_DAY.shade[i] - 1) * ek));
            FORGE_U.uFgAir.value.setComponent(i, FORGE_U.uFgAir.value.getComponent(i) + EMBER_DAY.air[i] * ek);
          }
        }
      }

      // ---- (look round 4, R4-W1) an eruption: the sky's top goes dark with ash over its red foot (env's applyForge
      // turns the mid and the foot), the air glows ----
      {
        const pe = F.pulse * (2 - F.pulse);
        if (pe > 0.001 && post.skyTop) {
          post.skyTop.lerp(tmpV.copy(ERUPT.skyTop).lerp(ERUPT.skyTopN, night), ERUPT.skyTopK * pe);
          const A = FORGE_U.uFgAir.value;
          for (let i = 0; i < 3; i++) A.setComponent(i, A.getComponent(i) + lerp(ERUPT.air[i], ERUPT.airN[i], night) * pe);
        }
      }

      // ---- Smoke: the lid of dark smoke over the crater (drifting banks and their shadows: the forge composite) ----
      {
        const L0 = FORGE_U.uFgLid.value;
        L0.set(W.smoke * (1 - 0.35 * night), G.hi + LID.over, lidDrift.x, lidDrift.y);
        FORGE_U.uFgLidC.value.copy(LID.day).lerp(LID.night, night);
        // (the banks' share a level, the shadows' a level, the field's scale, how much they thin in the middle)
        // (look round 1, S2: deeper shadows with sunlit gaps between them, the banks' bellies darker far out)
        FORGE_U.uFgLidS.value.set(LID.bank, LID.shadow * (1 - 0.6 * night), lerp(LID.scale, LID.scaleClose, smoothstep(5, 11, rig.ppu)), LID.mid * smoothstep(6, 10, rig.ppu));
        FORGE_U.uFgLidG.value.set(0.24 * W.day * W.smoke, LID.belly, LID.top, LID.drop);
        FORGE_U.uFgLidL.value.copy(U.uSunDir.value);
        FORGE_U.uFgLidO.value.set(G.cx, G.cz, Math.max(66, rimMax * 0.9), Math.max(118, rimMax + 40));
      }

      // ---- the Fire blizzard: a red-black sky, the far walls into a red glow veil (the Monastery's whiteout by
      // distance, but fire), squalls and gust fronts as sheets of glowing streaks, a clearing round the ember pot ----
      const playH = smoothstep(6.5, 10, rig.ppu);
      if (storm > 0.001 && post.fogColor) {
        sk(FIRE_DAY, FIRE_NIGHT, 0.92 * storm);
        // (look round 1, S1: a lighter far veil and fog, so the far frame keeps its blacks and its lit tops)
        // (look round 2, R2-S2: lighter still far out, 0.04 by day, and a touch lighter at play zoom at night)
        const veil = lerp(lerp(FIRE_FAR.veil[0], FIRE_FAR.veil[1], night), lerp(FIRE_FAR.veilPlay[0], FIRE_FAR.veilPlay[1], night), playH);
        post.veil = (post.veil ?? 0) + (veil - (post.veil ?? 0)) * storm + 0.03 * wind.gust * storm * (1 - 0.7 * playH);
        post.fog = Math.max(post.fog ?? 0, lerp(FIRE_FAR.fog[0], FIRE_FAR.fog[1], playH) * storm);
        // (R2-S2) far out the storm's light keeps lit tops over its blacks: the key up, the shade down a little
        const far = storm * (1 - playH);
        U.uSunTint.value.multiplyScalar(1 + (lerp(FIRE_FAR.key, FIRE_FAR.keyN, night) - 1) * far);
        U.uShadeTint.value.multiplyScalar(1 + (FIRE_FAR.shade - 1) * far * (1 - night));
        post.stars = (post.stars ?? 0) * (1 - storm);
        post.moon = (post.moon ?? 0) * (1 - storm);
      }
      MOUNTAIN_U.uMtGust.value.set(storm * (0.7 + 0.3 * wind.gust), wind.dir.x, wind.dir.z, gustDrift);
      MOUNTAIN_U.uMtWhiteF.value.w = lerp(0.14, 0.1, playH);
      MOUNTAIN_U.uMtHeavy.value.set(storm, storm * (1.25 - 0.35 * night), frontDrift, FRONT_SPACING);
      // (look round 1, S1: far out the sea's dark ash heaps show through the storm's air)
      FORGE_U.uFgSea.value.x = lerp(0.12, 0.88, playH);
      MOUNTAIN_U.uMtFrontC.value.copy(FIRE_DAY.front).lerp(FIRE_NIGHT.front, night);
      MOUNTAIN_U.uMtFrontS.value.set(air.dir.x, -air.dir.y, sheetDrift, 0.5 - 0.18 * night);
      {
        const lamp = api.lampClear ? ctx.modules?.characters?.smith?.light?.('pot') || ctx.modules?.characters?.lamp || null : null;
        const on = lamp && lamp.on !== false && storm > 0.001 && lamp.pos;
        if (on) MOUNTAIN_U.uMtLamp.value.set(lamp.pos.x, lamp.pos.y, lamp.pos.z, (lamp.radius || 4.5) * 1.25);
        else MOUNTAIN_U.uMtLamp.value.w = 0;
        MOUNTAIN_U.uMtLampN.value = 0;
        MOUNTAIN_U.uMtYeti.value.w = 0;
        MOUNTAIN_U.uMtYetiK.value = 0;
      }
      {
        const T = rig.target;
        // (at night the murk is about as dark as the town: a lighter veil, further out, so the houses keep their shapes)
        MOUNTAIN_U.uMtWhite.value.set(storm * playH * (1 - 0.45 * night), 12 + 6 * night, 90 + 18 * night, 0.45 - 0.1 * night);
        MOUNTAIN_U.uMtWhiteT.value.set(T.x, T.y, T.z, 0.3);
        MOUNTAIN_U.uMtWhiteF.value.set(view.fg.x * view.cosE, -view.sinE, view.fg.z * view.cosE, MOUNTAIN_U.uMtWhiteF.value.w);
      }

      // ---- Steam: vapour filling the crater (the composite's cloud layer), rising and falling; Ash fall and Smoke
      // keep a thin layer in the low ground ----
      {
        let cs = 0, ct = 0, cf = 0;
        const add = (s, top, floor) => { cs += s; ct += s * top; cf += s * floor; };
        const swellY = 3 * Math.sin(env.time * 0.023) + 1.4 * Math.sin(env.time * 0.061 + 1.1);
        const floor = G.lo - 0.3;
        // (look round 1, S4: Steam is the forge composite's own heaps now, fgSteam below; the layer keeps Ash fall's
        // and Smoke's thin low haze)
        add(W.ash * 0.22, G.lo + 2.5, floor);
        add(W.smoke * 0.18, G.lo + 1.5, floor);
        // (no dawn mist in the low ground: the lake and the rivers lie there, and smoky mornings carry the haze)
        MOUNTAIN_U.uMtCloud.value.set(Math.min(1, cs), cs > 1e-4 ? ct / cs : 0, 7, cloudDrift);
        MOUNTAIN_U.uMtCloudD.value.set(wind.dir.x, wind.dir.z, 0.035, 0.22 - 0.08 * smoothstep(8, 12, rig.ppu));
        MOUNTAIN_U.uMtCloudT.value.set(cs > 1e-4 ? cf / cs : -200, 0.07, 0.8, 0);
        const c = MOUNTAIN_U.uMtCloudCol.value;
        const lit = 0.55 + 0.45 * U.uSunAmt.value;
        c.set(STEAM_DAY.x * (0.45 + 0.55 * st.x) * lit, STEAM_DAY.y * (0.45 + 0.55 * st.y) * lit, STEAM_DAY.z * (0.45 + 0.55 * st.z) * lit);
        c.lerp(tmpV.copy(STEAM_NIGHT).multiplyScalar(0.8 + 0.4 * F.heat), night);
        // the steam's heaps (fgSteam): rising and falling round the crater floor plus 6.5 m, rolling with the wind
        // (over the local low ground: the crater's floor and the Lowlands' lobes, uFgFloor)
        FORGE_U.uFgSteam.value.set(W.steam, 6 + swellY, -0.5, cloudDrift * 1.4);
        // (look round 4, R4-W4: flat dithered sheets. Smaller rounder billows, thick enough to be a body with a lit
        // top and a shaded side; scale was 0.06 / 0.11, the most it covers 0.48 / 0.58, top 1.2 and body 0.78 of c)
        FORGE_U.uFgSteamD.value.set(wind.dir.x, wind.dir.z, lerp(0.085, 0.15, smoothstep(5, 12, rig.ppu)), lerp(0.7, 0.8, smoothstep(5, 12, rig.ppu)));
        FORGE_U.uFgSteamC.value.copy(c).multiplyScalar(1.32);
        FORGE_U.uFgSteamB.value.copy(c).multiplyScalar(0.68);
        FORGE_U.uFgSteamU.value.copy(STEAM_NIGHT).multiplyScalar(1.1 + 0.5 * F.heat).lerp(c, 0.5 * (1 - night));
        if (W.steam > 0.001 && post.fogColor) {
          post.veil = (post.veil ?? 0) + (0.035 - (post.veil ?? 0)) * W.steam;
          post.fog = (post.fog ?? 0) + (0.14 - (post.fog ?? 0)) * W.steam;
          post.mist = (post.mist ?? 0) * (1 - 0.6 * W.steam);
        }
      }

      // ---- the rim catching the last light: at dusk a line climbs from the crater floor to over the summit,
      // blood-orange above it on what faces the light, violet shade below; a gentler warm line sinks at dawn ----
      {
        const kDusk = smoothstep(16.8, 17.5, h) * (1 - smoothstep(19.3, 20.0, h));
        const kDawn = smoothstep(4.9, 5.4, h) * (1 - smoothstep(6.9, 7.6, h));
        const span = G.hi - G.lo;
        const yDusk = G.lo - 0.3 * span + 1.45 * span * smoothstep(17.3, 19.35, h);
        const yDawn = G.hi + 0.1 * span - 0.8 * span * smoothstep(5.3, 7.4, h);
        const sunny = clamp(1 - 1.8 * U.uWeatherGrey.value) * (1 - storm);
        const ak = Math.max(kDusk, kDawn * 0.7) * sunny;
        MOUNTAIN_U.uMtAlp.value.set(ak, kDusk >= kDawn ? yDusk : yDawn, 0.5, 1.6);
        MOUNTAIN_U.uMtAlpW.value.copy(RIM_WARM);
        MOUNTAIN_U.uMtAlpC.value.copy(kDusk >= kDawn ? RIM_COOL : RIM_COOL_DAWN);
      }
      // no aurora over the forge
      MOUNTAIN_U.uMtAur.value.set(0, 0, 0, 0);

      // ---- the clear day's ash haze (flat bands up from the cloud bank) and the pale sun ----
      {
        const noon = smoothstep(7.3, 8.8, h) * (1 - smoothstep(15.6, 17.0, h));
        const ks = noon * clamp(1 - 1.8 * U.uWeatherGrey.value) * (1 - storm) * (1 - W.steam);
        // (look round 2, R2-S4: the forge's own haze, fgHaze: seven tones in slow swells, no flat seams; the
        // mountain's four bands stay off)
        const S = FORGE_U.uFgHaze.value;
        MOUNTAIN_U.uMtSky.value.x = 0;
        S.x = ks;
        if (ks > 0.001) {
          const span = clamp(DAY_SKY_SPAN.perPPU * rig.ppu, DAY_SKY_SPAN.min, DAY_SKY_SPAN.max) / engine.low.h;
          S.set(ks, bankTop(), span, 0.8);
          MOUNTAIN_U.uMtSkyA.value.copy(DAY_SKY.top);
          MOUNTAIN_U.uMtSkyB.value.copy(DAY_SKY.mid);
          MOUNTAIN_U.uMtSkyC.value.copy(DAY_SKY.low);
          MOUNTAIN_U.uMtSkyH.value.copy(DAY_SKY.haze);
          MOUNTAIN_U.uMtSkyS.value.copy(DAY_SKY.streak);
          // (look round 4, R4-W1) the day sky is these bands, not post.sky*, so the moods and an eruption turn them
          // here: Rumbling a darker, ashier top; an eruption a dark ash top over a red-orange foot
          const rm = mRumble * (1 - storm);
          if (rm > 0.001) {
            MOUNTAIN_U.uMtSkyA.value.lerp(ASH_DAY.top, 0.55 * rm);
            MOUNTAIN_U.uMtSkyB.value.lerp(ASH_DAY.mid, 0.4 * rm);
          }
          const pe = F.pulse * (2 - F.pulse);
          if (pe > 0.001) {
            MOUNTAIN_U.uMtSkyA.value.lerp(ERUPT.skyTop, ERUPT.skyTopK * pe);
            MOUNTAIN_U.uMtSkyB.value.lerp(ERUPT.dayMid, 0.6 * pe);
            MOUNTAIN_U.uMtSkyC.value.lerp(ERUPT.dayLow, 0.6 * pe);
            MOUNTAIN_U.uMtSkyH.value.lerp(ERUPT.dayFoot, 0.55 * pe);
            MOUNTAIN_U.uMtSkyS.value.lerp(ERUPT.dayLow, 0.6 * pe);
          }
        }
        // the sun: a pale disc in the haze, upper left (where the light comes from), low at dawn and dusk
        const sunK = W.day * clamp(1 - 2.2 * U.uWeatherGrey.value) * (1 - storm) * (1 - 0.7 * W.steam);
        const arc = Math.sin(clamp((h - 5.2) / 15) * Math.PI);
        FORGE_U.uFgSun.value.set(0.16 + 0.04 * arc, 0.6 + 0.3 * arc, Math.max(4, Math.round(engine.low.h * 0.017)), 0.85 * sunK);
        FORGE_U.uFgSunC.value.copy(SUN_C);
      }

      // ---- the stepped lights in the air: an eruption's burst on the crater's walls, a bolt on the rim ----
      {
        const P = FORGE_U.uFgLitP.value, C = FORGE_U.uFgLitC.value;
        if (burst.k > 0.01) {
          P[0].set(mouth.x, mouth.y + 4, mouth.z, 26 + 30 * burst.size);
          C[0].set(BURST_LIGHT.x, BURST_LIGHT.y, BURST_LIGHT.z, burst.k * (0.4 + 0.45 * burst.size));
        } else P[0].w = 0;
        const bo = bolt.on;
        if (bo > 0.01) {
          P[1].set(bolt.hit.x, bolt.hit.y + 3, bolt.hit.z, 20);
          C[1].set(BOLT_LIGHT.x, BOLT_LIGHT.y, BOLT_LIGHT.z, bo * 0.9);
        } else P[1].w = 0;
        // (S8) the brightest firework burst lights the crater's walls and roofs a step
        let best = null;
        for (const b of shells) if (!best || b.k * (1 - b.t / 1.4) > best.k * (1 - best.t / 1.4)) best = b;
        if (best && best.t < 1.4) {
          const f = 1 - best.t / 1.4;
          P[2].set(best.x, best.y, best.z, 46);
          C[2].set(FW_LIGHT.x, FW_LIGHT.y, FW_LIGHT.z, 0.55 * best.k * f * f);
        } else P[2].w = 0;
        P[3].w = 0;
      }

      // ---- (look round 1) the glow's size follows the zoom: the blurred glow at play zoom, a tight one far out ----
      {
        const z = rig.ppu;
        FORGE_U.uFgGlow.value.set(smoothstep(GLOW_ZOOM.tight, GLOW_ZOOM.full, z), GLOW_ZOOM.gain, GLOW_ZOOM.small * (1 - smoothstep(7, 9, z)), smoothstep(GLOW_ZOOM.wide[0], GLOW_ZOOM.wide[1], z));
      }

      // ---- the heat shimmer and its columns ----
      FORGE_U.uFgShim.value.set(1, 1, 2, rig.dist);
      {
        ventCol.k = 0.75 + 0.25 * F.heat;
        const A = FORGE_HEAT_U.uColA.value, B = FORGE_HEAT_U.uColB.value;
        let n = 0;
        for (const c of heat.list) {
          if (n >= FORGE_HEAT_COLUMNS) break;
          if (!(c.k > 0.01)) continue;
          if (!air.inView(view, c.x, c.y + c.h * 0.5, c.z, c.r + c.h + 4)) continue;
          A[n].set(c.x, c.y, c.z, c.r);
          B[n].set(c.h, c.k, 0, 0);
          n++;
        }
        FORGE_HEAT_U.uColN.value = n;
      }
      // the throat glows with the lava heat and flares in a burst
      const rumK = mRumble * (1 - storm) * (0.5 + 0.5 * Math.sin(env.time * ERUPT.rumble.beat));
      ventThroat.set(F.heat, Math.max(burst.k, 0.6 * rumK), night);
      throatLight.intensity = (0.8 + 0.5 * F.heat) * (1 + 0.7 * burst.k + ERUPT.rumble.light * rumK);
      throatLight.radius = 6 + 5 * burst.k * burst.size;

      // (look round 2, R2-S1) the vents' and hot pools' warm bounce: strongest at night, with the lava heat
      // (look round 4, R4-L5) and the lit town's fill, with the lamps (none by day)
      U.uFgWarmK.value.set(lerp(WARM.day, WARM.night, night) * (0.75 + 0.5 * F.heat) * (1 - 0.5 * mAsleep), WARM.rise, TOWN.gain * smoothstep(0.05, 0.7, U.uLamps.value), TOWN.rise);
      U.uFgTownC.value.set(TOWN.color[0], TOWN.color[1], TOWN.color[2], TOWN.floor);
      U.uFgTownK.value.set(TOWN.roof, TOWN.steps, TOWN.swap, TOWN.add * (1 + TOWN.dusk * (1 - night)));
      U.uFgTownTone.value = TOWN.tone;
      // (the light fix) a fire's core: its share of the map's blue, its gain, its flicker now (stepped, as a flame's), its tone
      {
        const fk = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
        const flick = TOWN.coreGain * TOWN.flick * (0.65 * fk(Math.floor(env.time * 9)) + 0.35 * fk(Math.floor(env.time * 3.7) + 0.5));
        U.uFgTownF.value.set(TOWN.coreBase, TOWN.coreGain, flick, TOWN.coreTone);
      }
      // (look round 2) the light cap: 56 while the finale's heat is up (its wide frame), the plan's cap otherwise
      if (engine.lightLimit && api.lightsAuto) engine.lightLimit = F.boostGoal > 0.001 || F.boost > 0.001 ? LIGHTS.finale : capBase;

      // particles take the light (the self-lit ones keep their colour); never vanish at night
      air.material.uniforms.uTint.value.set(Math.max(0.5, (st.x + sh.x) * 0.5), Math.max(0.46, (st.y + sh.y) * 0.5), Math.max(0.5, (st.z + sh.z) * 0.5));
    },
  };

  // ---- (look round 4, R4-L5) the lit town's warm fill: every forge, lamp, brazier and window that can light is a
  // source in the warm map (sky-town.js); each follows its own state, so one forge lighting warms its own streets ----
  if (townWarm) {
    const Mx = ctx.modules || {};
    const fg = Mx.forges;
    let cx = 0, cz = 0, nf = 0;
    for (const f of fg?.forges || []) {
      // (finisher) toward the anvil, so the glow falls on the forge's own yard and street
      const mx = f.anvil ? (f.x + 2 * f.anvil.x) / 3 : f.x, mz = f.anvil ? (f.z + 2 * f.anvil.z) / 3 : f.z;
      const fs = townWarm.add(mx, mz, TOWN.forge[0], TOWN.forge[1], () => (fg.isLit(f.n) ? 1 : 0));
      if (fs) fs.core = TOWN.core.forge;
      cx += f.x; cz += f.z; nf++;
    }
    const GF = L.GREAT_FORGE?.face;
    const greatOn = () => fg?.great?.light ?? 0;
    if (GF && fg?.great) {
      const gs = townWarm.add(GF.x + 7 * Math.sin(GF.ry), GF.z + 7 * Math.cos(GF.ry), TOWN.great[0], TOWN.great[1], greatOn);
      if (gs) gs.core = TOWN.core.great;
      cx += GF.x; cz += GF.z; nf++;
    }
    if (nf > 2) {
      // (the bowl spans the upper town's terraces, so it is the one source with no height limit)
      const bowl = townWarm.add(cx / nf, cz / nf, TOWN.bowl[0], TOWN.bowl[1], () => (fg.litCount() >= 5 ? Math.min(1, greatOn()) : 0));
      if (bowl) bowl.free = true;
    }
    for (const l of Mx.props?.lamps?.list || []) townWarm.add(l.x, l.z, TOWN.lamp[0], TOWN.lamp[1], () => (l.state === true ? 1 : l.state === 'weak' ? TOWN.weak : 0));
    for (const b of Mx.props?.braziers || []) {
      const bs = townWarm.add(b.x, b.z, TOWN.brazier[0], TOWN.brazier[1], () => (b.lit ? 1 : 0));
      if (bs) bs.core = TOWN.core.brazier;
    }
    for (const w of Mx.buildings?.windowList || []) {
      if (!w.pos) continue;
      const n = w.normal || { x: 0, z: 0 };
      townWarm.add(w.pos.x + n.x * TOWN.out, w.pos.z + n.z * TOWN.out, TOWN.window[0], TOWN.window[1], () => (!w.lit ? 0 : w.candle && !(w.forge >= 1 && fg?.isLit(w.forge)) ? TOWN.candle : 1));
      // (a candle in a cold town is a point, not a lit street)
    }
    townWarm.ready();
    api.town = townWarm;
  }

  // the plume starts out already standing (seeded: the same every load), not as a first puff at the vent
  {
    const pw = { wind, cut: true };
    wind.dir.set(env.wind.x, 0, env.wind.y);
    wind.base = env.windStrength;
    plume.k = 0.6;
    for (let i = 0; i < 260; i++) plume.update(0.1, pw);
  }

  // capture hooks (window.__forge.sky)
  if (typeof window !== 'undefined') {
    window.__forge = window.__forge || {};
    window.__forge.sky = {
      api,
      erupt: (s, lead) => api.erupt(s, lead),
      lightning: () => api.lightning(),
      smokeRing: () => api.smokeRing(),
      setMood: (i, instant = true) => api.setMood(i, instant),
      mood: () => api.mood(),
      heatBoost: (k, s) => api.heatBoost(k, s),
      schedule: erupt,
      seed: (n) => erupt.reseed(n, env.time),
      state: () => ({ heat: F.heat, pulse: F.pulse, ash: F.ashNow, mood: api.mood(), next: erupt.next, now: env.time, particles: air.n, puffs: plume.alive }),
    };
  }

  console.info(`[sky] built in ${Math.round(performance.now() - t0)} ms (${sea.count} sea puffs, ${G.crests.length} crests, ${air.steamSrc.length} steam points, ${falls.length} falls)`);
  return api;
}
