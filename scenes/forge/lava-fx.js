import * as THREE from 'three';
import { U, HEAT_GLSL } from '../../engine/material.js';
import { ramp, rampLinear } from '../../engine/palette.js';
import { Particles } from '../../engine/particles.js';
import { Rng, smoothstep, clamp } from '../../engine/noise.js';
import { glslUniforms, glslCommon, lightN } from './lava-surface.js';
import './lava-ramps.js';

// The lava's small things: sparks (a bubble's pop, a splash, drips off the falls) and the splats a lava bomb leaves on
// rock (a flat splash of lava with droplets round it that cools over about 20 s from gold through orange and red to a
// dark crust, then weathers away).
//
//   fx.spit(x, y, z, size)        a bubble pops: a spit of sparks
//   fx.burst(x, y, z, n, k)       a splash: sparks and blobs thrown up and falling back
//   fx.drip(x, y, z, vx, vy, vz, size, life)   a glowing drop (the falls)
//   fx.splat(x, z, size)          a lava bomb's splash on rock (16 at a time, the oldest goes)

const MAX_SPLATS = 16;

export function buildFx({ ctx, L, H, scene }) {
  const ps = new Particles({ capacity: 900, lit: 0, name: 'lava:sparks' });
  scene.add(ps.points);
  const rng = new Rng(7401);
  // spark colours: white-gold, gold, orange, red, dark red (cooling)
  const C = [7, 6, 5, 4, 3, 2].map((t) => rampLinear('flava.molten', t));
  const DARK = rampLinear('flava.crust', 2);
  const kindOf = new Float32Array(ps.capacity);
  const EM = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gravity: 7, drag: 0.4, life: 1, size: 1, color: C[0], shape: 0, glow: 1, data: 0 };
  const emit = (kind, x, y, z, vx, vy, vz, life, size, g = 7, drag = 0.4) => {
    EM.x = x; EM.y = y; EM.z = z; EM.vx = vx; EM.vy = vy; EM.vz = vz;
    EM.life = life; EM.size = size; EM.gravity = g; EM.drag = drag; EM.color = C[kind === 2 ? 2 : 1]; EM.glow = 1.1; EM.data = kind;
    const i = ps.emit(EM);
    if (i >= 0) kindOf[i] = kind;
    return i;
  };

  /** a bubble pops: a spit of sparks (more for a bigger bubble) */
  function spit(x, y, z, size = 0.25) {
    const n = Math.round(3 + size * 16);
    for (let k = 0; k < n; k++) {
      const a = rng.float(0, Math.PI * 2), s = rng.float(0.2, 0.9) * (0.6 + size * 2);
      emit(0, x + Math.cos(a) * size * 0.4, y, z + Math.sin(a) * size * 0.4, Math.cos(a) * s, rng.float(1.4, 3.4) * (0.7 + size), Math.sin(a) * s, rng.float(0.45, 1.0), rng.chance(0.15) ? 2 : 1);
    }
  }
  /** a splash: sparks and a few blobs thrown up that fall back */
  function burst(x, y, z, n = 20, k = 1) {
    for (let q = 0; q < n; q++) {
      const a = rng.float(0, Math.PI * 2), s = rng.float(0.4, 2.2) * k;
      emit(0, x, y, z, Math.cos(a) * s, rng.float(2, 5) * k, Math.sin(a) * s, rng.float(0.5, 1.3), rng.chance(0.2) ? 2 : 1);
    }
    for (let q = 0; q < Math.round(n / 4); q++) {
      const a = rng.float(0, Math.PI * 2), s = rng.float(0.3, 1.2) * k;
      emit(2, x, y, z, Math.cos(a) * s, rng.float(1.5, 3.2) * k, Math.sin(a) * s, rng.float(0.6, 1.1), rng.chance(0.5) ? 3 : 2, 9.8, 0.1);
    }
  }
  /** a glowing drop (the falls' drips, the gully's splashes) */
  function drip(x, y, z, vx, vy, vz, size = 1, life = 1.5) {
    return emit(2, x, y, z, vx, vy, vz, life, size, 9.8, 0.05);
  }

  // ---- splats on rock: an instanced flat splash, cooling in the shader from its own start time ----
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const aSp = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLATS * 4), 4);
  geo.setAttribute('aSp', aSp);
  const nl = lightN();
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SPLAT_VERT,
    fragmentShader: SPLAT_FRAG(nl),
    uniforms: { ...U, uRampSplat: { value: ramp('flava.splat') }, uRampCrust: { value: ramp('flava.crust') }, uT: { value: 0 } },
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  mat.name = 'lava:splats';
  const splats = new THREE.InstancedMesh(geo, mat, MAX_SPLATS);
  splats.name = 'lava:splats';
  splats.count = 0;
  splats.frustumCulled = false;
  scene.add(splats);
  const list = []; // { t0, i }
  let next = 0;
  let now = 0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  /** a lava bomb's splash on rock at (x, z), size the bomb's (m): it cools over about 20 s */
  function splat(x, z, size = 0.5) {
    const i = next;
    next = (next + 1) % MAX_SPLATS;
    const e = 0.35;
    _n.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
    _q.setFromUnitVectors(UP, _n);
    _q2.setFromAxisAngle(UP, rng.float(0, Math.PI * 2));
    _q.multiply(_q2);
    const d = clamp(size, 0.2, 1.6) * 2.6 + 0.4;
    _p.set(x, H(x, z) + 0.05, z);
    _m.compose(_p, _q, _s.set(d, 1, d));
    splats.setMatrixAt(i, _m);
    aSp.setXYZW(i, now, size, rng.float(0, 100), 0);
    splats.instanceMatrix.needsUpdate = true;
    aSp.needsUpdate = true;
    splats.count = Math.max(splats.count, i + 1);
    return i;
  }

  return {
    ps,
    splats,
    spit,
    burst,
    drip,
    splat,
    update(dt, t) {
      now = t;
      mat.uniforms.uT.value = t;
      // sparks cool from white-gold through orange to red, their glow going with them
      ps.update(dt, (p, i) => {
        const f = p.age / p.life;
        const k = kindOf[i];
        const c = k === 2 ? (f < 0.5 ? C[2] : f < 0.85 ? C[3] : C[4]) : f < 0.25 ? C[0] : f < 0.5 ? C[1] : f < 0.75 ? C[2] : C[3];
        ps.r[i] = c[0]; ps.g[i] = c[1]; ps.b[i] = c[2];
        ps.glow[i] = (k === 2 ? 1.0 : 1.2) * (1 - f * 0.7);
        // a drop that hits the ground goes out (with a dark speck for a blink)
        if (k === 2 && f > 0.15) {
          const g = H(p.x, p.z);
          if (p.y < g + 0.02 && Number.isFinite(g)) {
            ps.r[i] = DARK[0]; ps.g[i] = DARK[1]; ps.b[i] = DARK[2];
            return false;
          }
        }
        return true;
      });
    },
  };
}

const SPLAT_VERT = /* glsl */ `
in vec4 aSp;
out vec3 vWorld;
out vec2 vLoc;
out vec4 vSp;
void main() {
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vLoc = position.xz * 2.0;
  vSp = aSp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SPLAT_FRAG = (nl) => /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
${glslUniforms(nl)}
${HEAT_GLSL}
uniform float uRampSplat;
uniform float uRampCrust;
uniform float uT;
in vec3 vWorld;
in vec2 vLoc;
in vec4 vSp;
${glslCommon(nl)}
void main() {
  if (uPass > 0.5) discard;
  ivec2 pix = ivec2(gl_FragCoord.xy) + ivec2(uPixOrigin);
  float bay = bayer4(pix);
  float age = uT - vSp.x;
  if (age < 0.0 || age > 42.0) discard;
  float seed = vSp.z;
  vec2 p = vLoc;
  float r = length(p);
  float a = atan(p.y, p.x);
  // the splash: a lobed puddle, rays thrown out, droplets round it
  float lobe = 0.42 + 0.1 * sin(a * 5.0 + seed) + 0.06 * sin(a * 9.0 + seed * 3.1) + 0.04 * (iNoise2(p * 4.0 + seed) - 0.5);
  float inside = step(r, lobe);
  float rays = 0.0;
  for (int k = 0; k < 5; k++) {
    float ak = seed * 1.7 + float(k) * 1.2566 + 0.4 * sin(seed + float(k));
    vec2 d = vec2(cos(ak), sin(ak));
    float along = dot(p, d);
    float across = abs(p.x * d.y - p.y * d.x);
    float len = 0.62 + 0.25 * fract(seed * 0.37 + float(k) * 0.29);
    rays = max(rays, step(across, 0.045 * (1.0 - along / len)) * step(lobe * 0.8, along) * step(along, len));
    // a droplet at the ray's end
    rays = max(rays, step(length(p - d * (len + 0.07)), 0.05 + 0.03 * fract(seed + float(k) * 0.61)));
  }
  float shape = max(inside, rays);
  if (shape < 0.5) discard;
  // cooling: white-gold, orange, red, a dark crust; the middle and the thick puddle cool last
  float cool = clamp(age / 20.0, 0.0, 1.0);
  float thick = inside * (1.0 - r / max(lobe, 0.05));
  float tv = 7.5 - cool * 9.0 + thick * 2.2 - rays * (1.0 - inside) * 1.5 + (iNoise2(p * 6.0 + seed) - 0.5) * 1.4;
  // weathering away: after the crust has set it thins out in a dither
  if (age > 26.0 && bay < (age - 26.0) / 16.0) discard;
  vec3 col;
  float glowA = 0.0;
  if (tv > 1.6) {
    float tone = ditherTone(tv - 0.5, bay, 7.0);
    col = pal(uRampSplat, tone);
    glowA = smoothstep(3.5, 6.5, tone) * 0.7;
  } else {
    // the crust: dark, lit by the sun and the moon
    float lit = max(uSunDir.y, 0.0) * uSunAmt;
    col = pal(uRampCrust, ditherTone(1.4 + lit * 1.8 + (iNoise2(p * 9.0 + seed) - 0.5), bay, 7.0)) * mix(uShadeTint, uSunTint, step(0.2, lit));
  }
  oColor = vec4(col, glowA);
  vec3 vn = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  oNormal = vec4(vn * 0.5 + 0.5, 0.0);
  oNormal.a = isleHeatA(0.0, (1.0 - cool) * 0.7);
}
`;
