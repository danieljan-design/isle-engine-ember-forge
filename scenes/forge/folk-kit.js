import * as THREE from 'three';
import { makeMaterial, makeVaryingMaterial, U } from '../../engine/material.js';
import { defineRamp, hexToLinear, ramp, rampTones } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { groundFor } from '../../engine/ground.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PartSet, RigDef, Pose as PartPose, Dots, PoolShadows, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob } from '../homestead/life-kit.js';

// Ember Forge's folk kit (folk-*.js): ramps (forge.folk.*), materials, the hour and weather gates, the smith watch
// (where he is, how fast, his ember pot, his hammer slam and his blow on the pot), the two particle sets every folk
// shares (smoke and soot that take the light, sparks and embers that glow), polyline tracks and the view test.
// Built on the island's life kit (scenes/homestead/life-kit.js, read only): the instanced part sets, the bone rig for
// them, the pixel dots and the ground pools.

export { PartSet, RigDef, PartPose, Dots, PoolShadows, TAU, clamp, lerp, smooth, angDiff, turnTo, headingTo, wob };
export const lin = (hex) => hexToLinear(hex);
export const sstep = (a, b, v) => smooth((v - a) / (b - a));
export const RAMP = (name) => `forge.folk.${name}`;

// ---------------------------------------------------------------------------------------------
// ramps: dark and cool (violet shade) to light and warm. Black is never pure black (the darkest basalt is about
// #15111a). Only forge.folk.* names.

let rampsDone = false;
export function defineFolkRamps() {
  if (rampsDone) return;
  rampsDone = true;
  const R = (name, tones) => defineRamp(RAMP(name), tones);
  // shared glow ramps: embers (eyes, seams, sparks' meshes) and the amber of the moths and lamps
  R('ember', ['#4a160c', '#7a2410', '#b03c14', '#de621c', '#f78a2a', '#ffb24a', '#ffd67e']);
  R('amber', ['#5a330e', '#8a5418', '#bc7c22', '#e0a438', '#f4c862', '#ffe49a']);
  R('ink', ['#0e0b12', '#15111a', '#1c1722', '#241e2b']);
  // the Hearth Tortoise: skin a warm wrinkled grey-brown that separates from the shell (look round 1: lit #7a6a5e,
  // shade #4a3e38), a paler chin and throat; the shell plates of black basalt with lit top rims (violet-black to a
  // warm slate), a little ash crust on some plates' tops (ramp2), the ash-fern moss; the nostril's sleep bubble
  R('tortSkin', ['#1e1615', '#2b211e', '#3a2f2a', '#4a3e38', '#5a4c45', '#6a5a51', '#7a6a5e', '#8a7869']);
  R('tortPale', ['#3e322c', '#54453b', '#6c5a4b', '#85705c', '#9c866e', '#b29b80']);
  R('tortShell', ['#110d14', '#18131c', '#211a25', '#2c2431', '#3a313f', '#4a3f4e', '#5e5162', '#746576']);
  R('tortAsh', ['#2b2629', '#3a3437', '#4b4446', '#5e5655', '#726966', '#877c76', '#9b8f86']);
  R('tortLit', ['#1e0c0c', '#36140f', '#561e12', '#7a2c16', '#a03e1c', '#c45826']);
  R('tortBubble', ['#5a4a48', '#8a7670', '#b9a69a', '#ddcdbe', '#f4e8da']);
  // (look round 2) the snore bubble by night: the lava's glow in it, a warm glossy dome, not a white lamp
  R('tortBubbleNight', ['#3a1e18', '#5a2c20', '#7e3e28', '#a45a36', '#d08a54']);
  // (look round 3, R3-FK1) his skin by night: the lava's warm light from below (lit #8a5a44), a dark warm shade side,
  // never the night's grey-violet (his pale head read as a soft lump)
  // (the night's light only reaches his low tones, so the ramp sits high: its middle is the lit #8a5a44)
  R('tortSkinNight', ['#24161a', '#301d1c', '#3e2520', '#4e2f25', '#603a2c', '#734835', '#8a5a44', '#a06a4e']);
  R('tortPaleNight', ['#44281f', '#5a3528', '#704432', '#8a5a44', '#a26c50', '#ba825e']);
  R('fern', ['#121512', '#191e18', '#20271f', '#283127', '#313c2f', '#3c4839', '#485442']);
  R('fernTip', ['#24211a', '#353020', '#4a4128', '#5f5331', '#74663b']);
  // the Lowlands (DESIGN 12): cinderlings' cooling crust (dark warm grey, a reddish lift where it is still warm) and
  // the Ashbacks' shaggy charcoal-brown fur, their darker beards and legs, ash-pale horns
  // (look round 2: lighter by day, lit #4a3634 over a #2a1e22 shade, so a cinderling reads on the dark glass)
  R('cinderCrust', ['#171114', '#1f171a', '#2a1e22', '#352728', '#40302f', '#4a3634', '#563f3a']);
  // (look round 2: the fur's lit top tones an ash-pale dust, so the backs and shoulders catch the light and a dark bison
  // reads on the dark glass at play zoom; the sides and the shade stay charcoal brown)
  R('ashFur', ['#151113', '#1d1719', '#271f20', '#322827', '#3e322f', '#4f413b', '#6e6058', '#8e8176']);
  R('ashFurDark', ['#0f0c0e', '#151113', '#1c1719', '#241d1f', '#2d2526', '#372d2d']);
  // (look round 2: pale horns)
  R('ashHorn', ['#4a4440', '#655d55', '#82786c', '#a09482', '#bcb09c', '#d4c8b2']);
  R('beak', ['#161214', '#211b1c', '#2d2525', '#3a302e', '#483c38', '#574943']);
  // soot sprites: soft violet-black fuzz, a touch lighter on the lit fluff
  R('soot', ['#0f0c13', '#16121b', '#1d1823', '#251f2c', '#2f2737', '#3a3143', '#463c50']);
  // the bellows golem: dark iron, rust (asleep: most of him), brass (portholes, rivets), leather (the bellows)
  R('iron', ['#141217', '#1e1b22', '#29252e', '#36313b', '#443e48', '#544d57', '#665e66', '#7a7178']);
  R('rust', ['#1f110e', '#2e1811', '#3f2115', '#522b19', '#66361e', '#7a4325', '#8c522f']);
  R('brass', ['#2b1a0a', '#4a2f10', '#704c18', '#986c22', '#bf8f32', '#ddb24c', '#efd27a']);
  R('leather', ['#20120d', '#331d14', '#4a2a1c', '#623a26', '#7c4c31', '#955f3e', '#ab724c']);
  // kettle crabs: old copper (bright on the lit side), verdigris in patches, red-brown legs and claws
  R('copper', ['#2a120b', '#43200f', '#622d17', '#844021', '#a4552d', '#bc6c3b', '#cc8752', '#d8a16a']);
  R('verdigris', ['#16302d', '#204440', '#2d5b53', '#3d7365', '#548c78', '#70a58c']);
  R('crab', ['#250c0b', '#3e1411', '#5a1e17', '#78291d', '#963625', '#b04a30', '#c4613e']);
  // ember beetles: a black-violet carapace (cold: a dead ash grey on the back), the glowing back, ore balls
  R('beetle', ['#110e14', '#19141d', '#221c27', '#2d2532', '#39303f', '#463b4c']);
  R('beetleCold', ['#29262b', '#363238', '#444046', '#534e54', '#635d62', '#746d70']);
  // the warm back (look round 1): a deep ember dome, dark at its foot, three clear tones to a hot top
  R('beetleBack', ['#2a0e0a', '#521a0e', '#8a2e12', '#c04c18', '#e8722a', '#ffa448']);
  R('ore', ['#17141a', '#211d23', '#2c272d', '#383238', '#463e44', '#554b50', '#665a5d']);
  R('oreGlint', ['#6a4a2a', '#9c7038', '#c89a52', '#e8c47a']);
  // lantern moths: an amber body, soft cream wings
  R('mothWing', ['#5a4a3a', '#7e6a52', '#a48c6c', '#c6ac86', '#dfc8a0', '#f0dcb6']);
  // the forge cat: black with a violet sheen, one white sock, ember eyes, a pink nose, a flame-shaped orange belly
  // (look round 4, R4-C1) the top three tones a step lighter, so her back and ears carry a light line on the dark
  // anvils and the night paving (was #2b2432, #352d3e, #41384b)
  R('catFur', ['#0e0c12', '#141118', '#1a1620', '#221c28', '#30283a', '#40364c', '#524661']);
  R('catSock', ['#4e4c58', '#706e7a', '#93919a', '#b4b2b8', '#d0ced0', '#e2e0de']);
  R('catPink', ['#3e1e26', '#62303a', '#8a4852', '#ae646a', '#c8827e']);
  R('catFlame', ['#5e1e0c', '#8c3212', '#bc5018', '#e0742a', '#f49a3e', '#fcbe5c']);
}

// ---------------------------------------------------------------------------------------------
// materials

/** soft creature light rules (outline under 0.8: the line goes on the sunlit rim), no snow (ash) cover */
export const SOFT = { grain: 0.24, sunK: 0.56, skyK: 0.22, wrap: 0.18, snow: 0, wet: 0.3, outline: 0.74, ditherW: 0.18, speckle: 0.6, lampK: 1.1 };
/** hard things (iron, copper): crisp bands, a full outline */
export const HARD = { grain: 0.16, sunK: 0.58, skyK: 0.2, wrap: 0.12, snow: 0, wet: 0.4, outline: 1, ditherW: 0.14, speckle: 0.5, lampK: 1.1 };

/** a material for vertex-varied (SkinRig) parts: a ramp pair */
export function varyMat(r1, r2, opts = {}) {
  return makeVaryingMaterial({ ramp: RAMP(r1), ramp2: RAMP(r2 || r1), ...SOFT, ...opts });
}
/**
 * something that glows by itself (eyes, seams, a throat, a moth's body): the ramp plus a linear emissive added on top
 * (can go past 1) and the glow rings. Pass `owner` (any unique key) to get a material of your own whose
 * uEmissive / uGlow you can change at run time (a pulse, waking up).
 */
export function glowMat(r, emissive = [1.4, 0.55, 0.16], glow = 1.0, opts = {}) {
  return makeMaterial({ ramp: RAMP(r), grain: 0.05, mottle: 0, speckle: 0, ditherW: 0.12, sunK: 0.25, skyK: 0.15, emissive, emissiveDay: 1, emissiveNight: 0, glow, outline: 0.3, snow: 0, wet: 0, shadowRecv: 0.3, ...opts });
}
export function glowVaryMat(r, emissive, glow = 1.0, opts = {}) {
  const m = makeVaryingMaterial({ ramp: RAMP(r), ramp2: RAMP(opts.r2 || r), grain: 0.05, mottle: 0, speckle: 0, ditherW: 0.12, sunK: 0.25, skyK: 0.15, emissive, emissiveDay: 1, emissiveNight: 0, glow, outline: 0.3, snow: 0, wet: 0, shadowRecv: 0.3, ...opts });
  return m;
}
/** swap a material's ramp pair live (a creature changing colour: the golem's rust, a beetle warming) */
export function setRamps(m, r1, r2 = r1) {
  const u = m.uniforms;
  u.uRamp.value = ramp(RAMP(r1));
  u.uTones.value = rampTones(RAMP(r1));
  u.uRamp2.value = ramp(RAMP(r2));
  u.uTones2.value = rampTones(RAMP(r2));
}

// ---------------------------------------------------------------------------------------------
// the instanced part-set bank: one InstancedMesh per (group, ramp pair, primitive), for the small folk (crabs,
// beetles, sprites). Two ramps share one material (blend picks the second).

const PRIMS = {};
export function prim(name) {
  if (PRIMS[name]) return PRIMS[name];
  let g;
  if (name === 'ell') g = new THREE.IcosahedronGeometry(1, 1);
  else if (name === 'ball') g = new THREE.IcosahedronGeometry(1, 2);
  else if (name === 'box') g = new THREE.BoxGeometry(1, 1, 1);
  else if (name === 'cyl') g = new THREE.CylinderGeometry(1, 1, 1, 8, 1);
  else if (name === 'cone') g = new THREE.ConeGeometry(1, 1, 6, 1);
  else if (name === 'fuzz') {
    // a soot ball: an icosphere pushed into soft lumps, its rim ragged (many small tufts read as fuzz at 3 to 6 px)
    g = new THREE.IcosahedronGeometry(1, 2);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const n = Math.sin(v.x * 9.1 + 1.3) * Math.sin(v.y * 8.3 + 0.7) * Math.sin(v.z * 9.7 + 2.1);
      const k = 1 + 0.16 * n + 0.06 * Math.sin(v.x * 21 + v.z * 17);
      p.setXYZ(i, v.x * k, v.y * k, v.z * k);
    }
    g.computeVertexNormals();
  } else if (name === 'kettle') {
    // a squat copper kettle (the crab's shell): a lathe, wide in the belly, a shoulder, a lid with a knob; its spout
    // (out to the front-left) and the handle over the lid merged in, so a kettle is one instance
    const pts = [[0, -0.5], [0.62, -0.5], [0.95, -0.28], [1.0, -0.02], [0.9, 0.22], [0.64, 0.38], [0.5, 0.42], [0.5, 0.48], [0.3, 0.52], [0.14, 0.56], [0.15, 0.7], [0.0, 0.76]];
    const body = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 10).toNonIndexed();
    const sp = prim('spout').clone().toNonIndexed();
    // (the parts' old offsets, in the kettle's unit space: the shell part is centred at y 0.25 scaled 0.21)
    sp.applyMatrix4(new THREE.Matrix4().makeTranslation(0.16 / 0.21, -0.03 / 0.21, 0.08 / 0.21).multiply(new THREE.Matrix4().makeRotationY(1.0)).multiply(new THREE.Matrix4().makeScale(0.24 / 0.21, 0.24 / 0.21, 0.24 / 0.21)));
    const hd = prim('handle').clone().toNonIndexed();
    hd.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.11 / 0.21, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(0.24 / 0.21, 0.26 / 0.21, 0.24 / 0.21)));
    for (const q of [body, sp, hd]) for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
    g = mergeGeometries([body, sp, hd], false);
    g.computeVertexNormals();
  } else if (name === 'spout') {
    // a kettle's spout: a tapered tube curving up and out along +z (root at the origin)
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.15, 0.45), new THREE.Vector3(0, 0.5, 0.75), new THREE.Vector3(0, 0.75, 0.9)]);
    g = new THREE.TubeGeometry(curve, 8, 1, 5, false);
    const p = g.attributes.position, c = new THREE.Vector3();
    for (let i = 0; i <= 8; i++) {
      curve.getPointAt(i / 8, c);
      const k = lerp(0.26, 0.12, i / 8);
      for (let j = 0; j <= 5; j++) {
        const idx = i * 6 + j;
        p.setXYZ(idx, c.x + (p.getX(idx) - c.x) * k, c.y + (p.getY(idx) - c.y) * k, c.z + (p.getZ(idx) - c.z) * k);
      }
    }
    g.computeVertexNormals();
  } else if (name === 'handle') {
    // the kettle's handle: a half ring over the lid
    g = new THREE.TorusGeometry(0.55, 0.07, 4, 10, Math.PI);
  } else if (name === 'claw') {
    // a crab claw: a fat pincer, the fixed finger and the thumb (the thumb opens by the bone)
    g = new THREE.SphereGeometry(1, 8, 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      const k = z > 0 ? 1 - 0.55 * z : 1;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, z * (z > 0 ? 1.4 : 1));
    }
    g.computeVertexNormals();
  } else if (name === 'dome') {
    // a beetle's back: a half ellipsoid on its flat side
    g = new THREE.SphereGeometry(1, 12, 7, 0, TAU, 0, Math.PI / 2);
  } else if (name === 'seam') {
    // a beetle's glowing seam: a thin ring of the back's rim plus the line down the middle (wing cases)
    g = new THREE.TorusGeometry(1, 0.09, 3, 14);
    g.rotateX(Math.PI / 2);
  } else if (name === 'ore') {
    // a rough ore ball, faceted
    g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = 1 + 0.14 * Math.sin(v.x * 5.1 + v.y * 3.3) * Math.cos(v.z * 4.7 - v.x);
      p.setXYZ(i, v.x * k, v.y * k, v.z * k);
    }
    g.computeVertexNormals();
  } else if (name === 'wing') {
    const s = new THREE.Shape();
    s.moveTo(0, -0.3);
    s.quadraticCurveTo(0.7, -0.55, 1.0, -0.05);
    s.quadraticCurveTo(0.8, 0.45, 0, 0.35);
    s.lineTo(0, -0.3);
    g = new THREE.ShapeGeometry(s, 4);
    g.rotateX(-Math.PI / 2);
  } else if (name === 'lump') {
    // a cinderling's crust: a round lump split into a dozen plates by grooves (the glowing core shows through them)
    g = new THREE.IcosahedronGeometry(1, 3);
    const seeds = [];
    for (let i = 0; i < 13; i++) {
      const y = 1 - (2 * (i + 0.5)) / 13, r = Math.sqrt(1 - y * y), a = i * 2.39996;
      seeds.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      let d1 = 9, d2 = 9;
      for (const sd of seeds) {
        const d = v.distanceTo(sd);
        if (d < d1) (d2 = d1), (d1 = d);
        else if (d < d2) d2 = d;
      }
      const e = d2 - d1;
      const k = (e < 0.12 ? 0.8 + e * (0.2 / 0.12) : 1 + 0.04 * Math.min(1, (e - 0.12) * 4)) * (1 + 0.05 * Math.sin(v.x * 7 + v.z * 5));
      p.setXYZ(i, v.x * k, v.y * k * 0.92, v.z * k);
    }
    g.computeVertexNormals();
  } else if (name === 'rock') {
    // a flat faceted slab of cooled lava (an Ashback's back plate)
    g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = 1 + 0.2 * Math.sin(v.x * 4.1 + v.z * 2.3) * Math.cos(v.y * 3.7);
      p.setXYZ(i, v.x * k, Math.max(-0.35, v.y) * k, v.z * k);
    }
    g = g.toNonIndexed();
    g.computeVertexNormals();
  } else if (name === 'hornL' || name === 'hornR') {
    // an Ashback's horn: out sideways from the root and curving up and forward (bison-like, short and thick)
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.6, 0.1, 0), new THREE.Vector3(0.95, 0.5, 0.15), new THREE.Vector3(0.85, 0.9, 0.35)]);
    g = new THREE.TubeGeometry(curve, 8, 1, 5, false);
    const p = g.attributes.position, c = new THREE.Vector3();
    for (let i = 0; i <= 8; i++) {
      curve.getPointAt(i / 8, c);
      const k = lerp(0.26, 0.05, i / 8);
      for (let j = 0; j <= 5; j++) {
        const idx = i * 6 + j;
        p.setXYZ(idx, c.x + (p.getX(idx) - c.x) * k, c.y + (p.getY(idx) - c.y) * k, c.z + (p.getZ(idx) - c.z) * k);
      }
    }
    if (name === 'hornR') {
      g.scale(-1, 1, 1);
      const ix = g.index.array;
      for (let i = 0; i < ix.length; i += 3) {
        const t = ix[i + 1];
        ix[i + 1] = ix[i + 2];
        ix[i + 2] = t;
      }
    }
    g.computeVertexNormals();
  } else throw new Error(`folk: unknown primitive ${name}`);
  g.computeBoundingSphere();
  PRIMS[name] = g;
  return g;
}

export class FolkBank {
  constructor(scene) {
    this.scene = scene;
    this.sets = new Map();
    this.list = [];
  }
  /**
   * { set, blend } for ramp r in a group: pair = [ramp, ramp2] (blend 1 picks ramp2); opts are the material's (a
   * glow material: pass { glow: true, emissive, glowK }); shadow casts into the shadow map
   */
  ref(group, pair, primName = 'ell', { cap = 64, opts = null, which = 0, shadow = false, glow = null } = {}) {
    const key = `${group}|${pair[0]}|${pair[1]}|${primName}|${glow ? 'g' : ''}`;
    let s = this.sets.get(key);
    if (!s) {
      // (instanced sets take their tone and blend from the instance colour: plain materials, not the varying kind,
      // which would read a vertex colour the primitives don't have)
      const mat = glow
        ? glowMat(pair[0], glow.emissive, glow.glow ?? 1, { ramp2: RAMP(pair[1]), owner: glow.owner || key, ...(glow.opts || {}) })
        : makeMaterial({ ramp: RAMP(pair[0]), ramp2: RAMP(pair[1]), ...SOFT, ...(opts || {}) });
      s = new PartSet(this.scene, prim(primName), mat, cap, { shadow, name: `folk:${group}:${pair[0]}:${primName}`, color: true });
      this.sets.set(key, s);
      this.list.push(s);
    }
    return { set: s, blend: which };
  }
  begin() {
    for (const s of this.list) s.begin();
  }
  end() {
    for (const s of this.list) s.end();
  }
}

// ---------------------------------------------------------------------------------------------
// the hour and the weather, eased the same way for every folk

export class Conditions {
  constructor(env) {
    this.env = env;
    this.lastHour = env.hour;
    this.jump = true;
    this.update(0);
    this.jump = true;
  }
  update(dt) {
    const env = this.env;
    const h = env.hour;
    let dh = Math.abs(h - this.lastHour);
    if (dh > 12) dh = 24 - dh;
    this.jump = dh > 0.08;
    this.lastHour = h;
    this.hour = h;
    const w = env.weights;
    /** the fire blizzard (storm weather), 0..1 eased */
    this.blizzard = env.stormy ?? w.storm ?? 0;
    this.smoke = w.cloudy || 0;
    this.emberRain = w.rain || 0;
    this.ash = w.snow || 0;
    this.steam = w.fog || 0;
    this.windX = env.wind.x;
    this.windZ = env.wind.y;
    this.windK = env.windStrength;
    this.night = h < 5.8 || h > 19.8;
    /** daylight 0..1 */
    this.day = smooth((h - 5.4) / 1.4) * (1 - smooth((h - 18.8) / 1.4));
    /** the dusk stroll (the golem walks the town) */
    this.dusk = this.between(17.6, 21.5);
  }
  between(a, b) {
    const h = this.hour;
    return a <= b ? h >= a && h < b : h >= a || h < b;
  }
}

// ---------------------------------------------------------------------------------------------
// the smith (world.actor or ctx.controls.player): where, how fast, standing still, his ember pot, and his two moves
// (world events: 'slam' the hammer on the ground, 'blow' on the pot; also 'hero' { action } if the characters module
// sends those instead)

export class SmithWatch {
  constructor(K) {
    this.K = K;
    this.pos = new THREE.Vector3();
    this.pot = new THREE.Vector3();
    this.last = new THREE.Vector3();
    this.has = false;
    this.speed = 0;
    this.still = 0;
    this.slamT = 99; // seconds since the last hammer slam
    this.blowT = 99;
    this.slamAt = new THREE.Vector3();
    this.heading = 0;
    this.listeners = [];
    K.world.on((type, d) => {
      const a = d && (d.action || d.what || d.move);
      if (type === 'slam' || (type === 'hero' && (a === 'slam' || a === 'signature') && d.phase !== 'end')) this.fire('slam', d);
      else if (type === 'blow' || (type === 'hero' && (a === 'blow' || a === 'second') && d.phase !== 'end')) this.fire('blow', d);
    });
  }
  fire(kind, d) {
    if (kind === 'slam') {
      this.slamT = 0;
      const x = d && Number.isFinite(d.x) ? d.x : this.pos.x, z = d && Number.isFinite(d.z) ? d.z : this.pos.z;
      this.slamAt.set(x, this.K.world.heightAt(x, z), z);
    } else this.blowT = 0;
    for (const f of this.listeners) f(kind, d);
  }
  on(fn) {
    this.listeners.push(fn);
  }
  actor() {
    const K = this.K;
    const a = K.world.actor || K.ctx.controls?.player || null;
    return a && a.pos ? a : null;
  }
  update(dt) {
    this.slamT += dt;
    this.blowT += dt;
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
    const dx = p.x - this.last.x, dz = p.z - this.last.z;
    const d = Math.hypot(dx, dz);
    // (look round 2) a jump of metres in one step is a teleport (a capture's place(), the quest moving him): no speed,
    // and the folk who follow him (the sprites' line) are told, so they come along
    this.jumped = d > 2.5;
    if (this.jumped) this.last.set(p.x, p.y ?? 0, p.z);
    if (d > 1e-4 && !this.jumped) this.heading = Math.atan2(dx, dz);
    const sp = this.jumped ? 0 : d / Math.max(dt, 1e-4);
    this.speed += (Math.min(sp, 12) - this.speed) * Math.min(1, dt * 8);
    this.last.set(p.x, p.y ?? 0, p.z);
    this.pos.set(p.x, p.y ?? this.K.world.heightAt(p.x, p.z), p.z);
    if (Number.isFinite(a.facing)) this.heading = a.facing;
    // the ember pot: the actor's own point when it gives one, else a little in front of him at his hand
    const pp = a.potPos || a.pot?.pos || a.pot?.position || null;
    if (pp && Number.isFinite(pp.x)) this.pot.set(pp.x, pp.y, pp.z);
    else this.pot.set(p.x + Math.sin(this.heading) * 0.3, this.pos.y + 0.75, p.z + Math.cos(this.heading) * 0.3);
    this.still = this.speed < 0.15 ? this.still + dt : 0;
  }
  dist(x, z) {
    return this.has ? Math.hypot(this.pos.x - x, this.pos.z - z) : Infinity;
  }
  /**
   * read the smith now, between steps (look round 2, R2-FK5: a capture's place() then lineUp() came before the next
   * step, so the line was laid behind where he had been): where he is and which way he faces, standing
   */
  sync() {
    const a = this.actor();
    if (!a) return false;
    const p = a.pos;
    this.has = true;
    this.pos.set(p.x, p.y ?? this.K.world.heightAt(p.x, p.z), p.z);
    this.last.set(p.x, p.y ?? 0, p.z);
    if (Number.isFinite(a.facing)) this.heading = a.facing;
    this.speed = 0;
    return true;
  }
}

// ---------------------------------------------------------------------------------------------
// particles: smoke and soot (lit: they take the hour's light), sparks and embers (unlit, glowing). One set each for
// all the folk, emitted only while in view.

const SMOKE = [lin('#2a2530'), lin('#3a3440'), lin('#4c4550')];
const SOOT = [lin('#141018'), lin('#1d1822'), lin('#28212e')];
const STEAM = [lin('#c9cdd2'), lin('#dadde0'), lin('#b6bcc4')];
const SPARK = [lin('#ffd27a'), lin('#ffb24a'), lin('#f78a2a'), lin('#de621c')];
export const COL = { SMOKE, SOOT, STEAM, SPARK, rust: [lin('#6a3018'), lin('#8a4422'), lin('#4f2414')], ember: lin('#ff9a36'), hot: lin('#ffd890'), amber: lin('#ffc458'), dim: lin('#b04414') };

export class Fx {
  constructor(scene, rngSeed = 0x51f3) {
    this.lit = new Particles({ capacity: 900, lit: 1, name: 'folk:smoke' });
    this.glow = new Particles({ capacity: 900, lit: 0, name: 'folk:sparks' });
    scene.add(this.lit.points);
    scene.add(this.glow.points);
    this.r = rngSeed >>> 0 || 1;
    this.ppu = 13;
  }
  rand() {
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
  /** a puff of dark smoke rising (a vent, a chimney hat): n puffs, size k */
  smoke(x, y, z, n = 2, k = 1, wind = null, col = SMOKE) {
    const wx = wind ? wind[0] : 0, wz = wind ? wind[1] : 0;
    const px = Math.max(1, Math.round(k * Math.min(3, this.ppu / 11)));
    for (let i = 0; i < n; i++) {
      this.lit.emit({ x: x + this.rnd(-0.08, 0.08) * k, y: y + this.rnd(-0.04, 0.06) * k, z: z + this.rnd(-0.08, 0.08) * k, vx: this.rnd(-0.12, 0.12) + wx * 0.6, vy: this.rnd(0.45, 0.8) * Math.sqrt(k), vz: this.rnd(-0.12, 0.12) + wz * 0.6, gravity: -0.1, drag: 0.9, life: this.rnd(1.4, 2.4) * Math.sqrt(k), size: px + (i === 0 ? 1 : 0), color: col[i % col.length] });
    }
  }
  /** a smoke ring (the tortoise's pet puff): a ring of puffs rising, slowly spreading */
  ring(x, y, z, r = 0.3, n = 14) {
    const px = Math.max(1, Math.round(Math.min(3, this.ppu / 12)));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      this.lit.emit({ x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r, vx: Math.cos(a) * 0.32, vy: 0.75, vz: Math.sin(a) * 0.32, gravity: -0.02, drag: 0.5, life: 2.6, size: px, color: SMOKE[1 + (i & 1)] });
    }
  }
  /** soot kicked up (a sprite popping out, landing) */
  soot(x, y, z, n = 4, spread = 0.12) {
    for (let i = 0; i < n; i++) {
      this.lit.emit({ x: x + this.rnd(-spread, spread), y: y + this.rnd(0, 0.1), z: z + this.rnd(-spread, spread), vx: this.rnd(-0.6, 0.6), vy: this.rnd(0.2, 0.9), vz: this.rnd(-0.6, 0.6), gravity: 0.9, drag: 2.2, life: this.rnd(0.5, 1.0), size: 1 + (i === 0 ? 1 : 0), color: SOOT[i % 3] });
    }
  }
  /** steam (a kettle's whistle, a crab's bath): a jet along (dx, dy, dz) */
  steam(x, y, z, dx, dy, dz, n = 3, k = 1) {
    const px = Math.max(1, Math.round(Math.min(3, this.ppu / 12) * k));
    for (let i = 0; i < n; i++) {
      const s = this.rnd(0.7, 1.3);
      this.lit.emit({ x, y, z, vx: dx * s + this.rnd(-0.1, 0.1), vy: dy * s + this.rnd(0.0, 0.2), vz: dz * s + this.rnd(-0.1, 0.1), gravity: -0.25, drag: 1.8, life: this.rnd(0.6, 1.2) * k, size: px, color: STEAM[i % 3] });
    }
  }
  /** sparks: a burst from (x, y, z), n of them, speed v */
  sparks(x, y, z, n = 6, v = 1.2, up = 1, life = 0.9) {
    for (let i = 0; i < n; i++) {
      const a = this.rand() * TAU, s = v * this.rnd(0.4, 1);
      this.glow.emit({ x, y, z, vx: Math.cos(a) * s, vy: this.rnd(0.6, 1.4) * v * up, vz: Math.sin(a) * s, gravity: 2.4, drag: 0.8, life: this.rnd(0.4, 1) * life, size: 1, color: SPARK[(this.rand() * 4) | 0], glow: 1.2, shape: this.rand() < 0.2 ? 2 : 0 });
    }
  }
  /** a slow ember drifting up (from a vent, a seam, the ghost) */
  ember(x, y, z, vy = 0.5, life = 2.2, col = null, size = 1) {
    this.glow.emit({ x, y, z, vx: this.rnd(-0.1, 0.1), vy: vy * this.rnd(0.7, 1.3), vz: this.rnd(-0.1, 0.1), gravity: -0.05, drag: 0.4, life: life * this.rnd(0.7, 1.2), size, color: col || SPARK[(this.rand() * 4) | 0], glow: 1.1 });
  }
  update(dt, rig) {
    this.ppu = rig ? rig.ppu : 13;
    this.lit.update(dt);
    this.glow.update(dt);
  }
}

// ---------------------------------------------------------------------------------------------
// ground pools for the skinned folk (engine/ground.js)

export function movingPool(ctx, rx, rz, o = {}) {
  return groundFor(ctx).add({ x: 0, z: 0, rx, rz, strength: 0, lean: o.lean ?? 0.12, solid: o.solid ?? 0, depth: o.depth ?? 1 });
}

/** is (x, z) roughly in the camera's view (far-off folk idle cheaply) */
export function inView(rig, x, z, margin = 8) {
  const r = (900 / Math.max(2, rig.ppu)) * 0.5 + margin;
  return Math.abs(x - rig.target.x) < r * 1.2 && Math.abs(z - rig.target.z) < r * 1.2;
}

/** follow a polyline of [x, z] points: the point and heading at arc length s */
export class Track {
  constructor(pts, closed = false) {
    this.pts = pts.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1], y: p[2] } : { x: p.x, z: p.z, y: p.y }));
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
  /** the polyline's own height at s (points given as [x, z, y]), or null */
  yAt(s) {
    if (this.pts[0].y === undefined) return null;
    s = clamp(s, 0, this.len);
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const a = this.pts[i - 1], b = this.pts[i];
    return lerp(a.y, b.y, (s - this.cum[i - 1]) / (this.cum[i] - this.cum[i - 1] || 1));
  }
  /** a smoothed heading at s (averaged over a window, so corners turn instead of snapping) */
  heading(s, win = 1.2) {
    const a = this.at(s - win, {}), b = this.at(s + win, {});
    return headingTo(b.x - a.x, b.z - a.z);
  }
  nearest(x, z) {
    let best = 0, bd = Infinity;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i];
      const vx = b.x - a.x, vz = b.z - a.z, l2 = vx * vx + vz * vz || 1;
      const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / l2);
      const d = Math.hypot(x - a.x - vx * t, z - a.z - vz * t);
      if (d < bd) {
        bd = d;
        best = this.cum[i - 1] + t * Math.sqrt(l2);
      }
    }
    return best;
  }
}

/** a tiny deterministic hash of an integer to [0, 1) */
export function hash1(n) {
  let x = (n | 0) * 374761393 + 668265263;
  x = (x ^ (x >>> 13)) * 1274126177;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export { U, makeMaterial, makeVaryingMaterial };
