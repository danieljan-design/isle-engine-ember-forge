import * as THREE from 'three';
import { U } from '../../engine/material.js';
import { Rng, hash2, smoothstep, clamp } from '../../engine/noise.js';
import { planLava, buildSurface, buildBanks, makeSurfaceMaterial, MAX_BUB } from './lava-surface.js';

// Lava of Ember Forge (docs/forge/DESIGN.md sections 5 and 6; notes: docs/forge/lava.md), the water module's role:
//   lava-surface.js  the Lava Lake and the three rivers (crust plates drifting with the flow, molten seams and banks,
//                    bubbles and splashes), the hot lip of the banks
//   lava-falls.js    the main Lava Fall off the south-east rim into the cloud sea, the gully fall out of the old tube,
//                    the north-west chute's fall; drips, the steam where they meet the clouds or the pool
//   lava-fx.js       sparks (bubbles popping, splashes, the falls), splashes of lava cooling on rock
//   lava-water.js    the quench pools' hot water and the spring's run past the waterwheel (teal, rings, bubbles)
//   lava-steam.js    steam puffs (the pools steaming hard, the falls meeting the clouds, the hiss where lava meets rock)
//   lava-ramps.js    every ramp, prefix `flava.`
//
// The API (ctx.modules.lava, also window.__forge.lava):
//   levelAt(x, z) / lavaAt(x, z) -> the lava's surface y there, or null       waterLevelAt(x, z) -> the pools' water y, or null
//   splash(x, z, size)   a lava bomb lands: a splash on lava, or a glowing splat on rock that cools over about 20 s
//   bubbleAt(x, z, shape = 'one' | 'hammer' | 'heart' | 'ring', o)   bubbles rising there now (the tortoise's dream)
//   surge(k = 1, seconds = 2)   the finale's brighter, faster flow (eases to k; surge(0) back)
//   setHeat(k | null)    the lava's own heat (0..1) instead of the volcano's (U.uLavaHeat); null follows it again
//   ripple(x, z, s)      rings on the pools' water                         steamAt(x, z) -> 0..1
//   falls, lake, rivers, lights, zones, stats()
// Everything runs from the simulation time (update's t): the same URL and the same advances give the same frame.

const TAU = Math.PI * 2;

export async function build(ctx) {
  const { scene, layout: L, env, world, engine, rig } = ctx;
  const t0 = performance.now();
  if (!L?.LAVA) throw new Error('[lava] needs the plan (ctx.layout with LAVA)');
  const T = ctx.modules?.terrain;
  const H = T?.heightAt || L.height;

  // ---- the lake and the rivers ----
  const plan = planLava(L, H);
  const tPlan = performance.now();
  const mat = makeSurfaceMaterial();
  const UN = mat.uniforms;
  const surf = buildSurface(plan, L, H);
  const surfMesh = new THREE.Mesh(surf.geometry, mat);
  surfMesh.name = 'lava:surface';
  scene.add(surfMesh);
  const banks = buildBanks(plan, H);
  scene.add(banks.mesh);
  const UB = banks.material.uniforms;
  // the lake drifts towards its outlet (the gate river) and turns slowly
  {
    const g = plan.rivers.find((r) => r.name === 'gate');
    const o = g ? g.src.pts[0] : [plan.lake.x + 1, plan.lake.z];
    UN.uLake.value.set(plan.lake.x, plan.lake.z, Math.atan2(o[1] - plan.lake.z, o[0] - plan.lake.x), 0.0035);
  }
  // (Lowlands) the lagoon drifts towards its outlet (the harbour river) and turns a little faster (it is small)
  if (plan.lagoon) {
    const h = plan.rivers.find((r) => r.name === 'harbour');
    const o = h ? h.src.pts[0] : [plan.lagoon.x + 1, plan.lagoon.z];
    UN.uLagoon.value.set(plan.lagoon.x, plan.lagoon.z, Math.atan2(o[1] - plan.lagoon.z, o[0] - plan.lagoon.x), 0.006);
  }
  const tSurf = performance.now();

  // ---- the parts in their own files (each optional: one that fails is logged and left out) ----
  const parts = {};
  const part = async (name, file, fn) => {
    try {
      const m = await import(file);
      parts[name] = await fn(m);
    } catch (e) {
      console.error(`[lava] ${name} failed:`, e);
    }
  };
  const shared = { ctx, L, H, T, plan, scene, world, env, engine };
  await part('fx', './lava-fx.js', (m) => m.buildFx(shared));
  shared.fx = parts.fx;
  await part('steam', './lava-steam.js', (m) => m.buildSteam(shared));
  shared.steam = parts.steam;
  await part('falls', './lava-falls.js', (m) => m.buildFalls(shared));
  await part('water', './lava-water.js', (m) => m.buildWater(shared));
  await part('geysers', './lava-geysers.js', (m) => m.buildGeysers(shared));
  const tParts = performance.now();

  // ---- bubbles: seeded sites over the slow lava, each on its own cycle (stateless in t) ----
  const rng = new Rng(7301);
  const sites = [];
  {
    const C = 1.7;
    const B = L.BOUNDS;
    for (let z = B.z0; z < B.z1; z += C) for (let x = B.x0; x < B.x1; x += C) {
      const px = x + rng.float(0.2, C - 0.2), pz = z + rng.float(0.2, C - 0.2);
      if (!rng.chance(0.5)) continue;
      const y = L.lavaAt(px, pz);
      if (y === null) continue;
      const e = plan.edgeAt(px, pz, true);
      if (e < 0.55) continue;
      const r = plan.riverNear(px, pz, 0);
      const inLake = L.lakeDist(px, pz) < 1;
      let speed = 0, dx = 0, dz = 0;
      if (!inLake && r) {
        const rv = plan.rivers[r.ri];
        // (not on the cascades: there the lava runs too fast for a bubble to sit)
        const st = rv.st.reduce((b, q) => (Math.abs(q.s0 - r.s) < Math.abs(b.s0 - r.s) ? q : b), rv.st[0]);
        if (st.speed > 0.7) continue;
        speed = st.speed;
        dx = r.dx;
        dz = r.dz;
      }
      sites.push({ x: px, z: pz, y, period: rng.float(6.5, 15), phase: rng.float(0, 20), life: rng.float(2.6, 4.4), size: rng.float(0.15, 0.34) * (inLake ? 1.15 : 0.9), speed, dx, dz, i: sites.length });
    }
  }
  // events: bubbles in a shape, splashes (kind 1); { x, z, y, t0, life, size, kind, popped }
  const events = [];
  let now = 0;
  let lastT = null;
  const lavaY = (x, z) => L.lavaAt(x, z);

  const SHAPES = {
    one: [[0, 0]],
    ring: Array.from({ length: 7 }, (_, i) => [Math.cos((i / 7) * TAU) * 0.55, Math.sin((i / 7) * TAU) * 0.55]),
    // a smith's hammer, about 2.2 m long, in the plane (x right, z down; [x, z, size]): a solid head of overlapping
    // domes (4 rows, so it stands well over twice the haft's width), its two faces a hair apart from it (the cheek
    // lines) with their corners rounded off, a haft one dome wide tapering down to a round pommel; the whole laid 30
    // degrees off the vertical so it reads as a hammer and never as a letter
    hammer: (() => {
      const out = [];
      for (const z of [-0.6, -0.51, -0.42, -0.33]) for (const x of [-0.36, -0.18, 0, 0.18, 0.36]) out.push([x, z, 1]);
      for (const sx of [-1, 1]) for (const z of [-0.555, -0.465, -0.375]) out.push([sx * 0.62, z, z === -0.465 ? 1 : 0.85]);
      for (let k = 0; k < 11; k++) out.push([0, -0.22 + k * 0.09, 0.82 - k * 0.022]);
      out.push([0, 0.84, 1.25]);
      const a = 0.52, c = Math.cos(a), sn = Math.sin(a);
      return out.map(([x, z, k]) => [x * c - z * sn, x * sn + z * c, k]);
    })(),
    heart: (() => {
      const out = [];
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU;
        const hx = 16 * Math.sin(a) ** 3, hz = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
        out.push([hx / 26, hz / 26 + 0.05]);
      }
      return out;
    })(),
  };
  // the tortoise's dream (DESIGN 8, egg 8): two spots on the lava just south of the causeway near the egg's spot, in
  // front of it from the default camera, where the hammer and the heart rise
  const dream = (() => {
    const E = L.SITES?.eggDream || { x: -15.6, z: 1.4 };
    const cands = [];
    for (let dz = -6; dz <= 6; dz += 0.4) for (let dx = -6; dx <= 6; dx += 0.4) {
      const x = E.x + dx, z = E.z + dz;
      if (dz < 1.2 || lavaY(x, z) === null) continue;
      if (plan.edgeAt(x, z, true) < 1.15) continue;
      cands.push({ x, z, d: Math.hypot(dx, dz - 2.6) });
    }
    cands.sort((a, b) => a.d - b.d);
    // (the hammer rises, holds and pops, then the heart rises in the same place: one spot frames both)
    const a = cands[0] || { x: E.x, z: E.z + 3 };
    return { hammer: { x: +a.x.toFixed(2), z: +a.z.toFixed(2) }, heart: { x: +a.x.toFixed(2), z: +a.z.toFixed(2) }, gap: 6.2 };
  })();
  /**
   * bubbles rising at (x, z) in a shape ('one', 'ring', 'hammer', 'heart', or [[dx, dz], ...]): the shapes swell
   * together, hold, breathe and pop together. 'dream' ignores x, z and raises the hammer and then the heart at their
   * spots by the causeway. o: { scale, ry, life, size, delay }. Returns how many bubbles rose.
   */
  function bubbleAt(x, z, shape = 'one', o = {}) {
    if (shape === 'dream') {
      return bubbleAt(dream.hammer.x, dream.hammer.z, 'hammer', { ...o }) + bubbleAt(dream.heart.x, dream.heart.z, 'heart', { ...o, delay: (o.delay ?? 0) + dream.gap });
    }
    const pts = Array.isArray(shape) ? shape : SHAPES[shape] || SHAPES.one;
    const held = pts.length > 1 && shape !== 'ring';
    const s = o.scale ?? (held ? 1.6 : 1);
    // a shape is laid out on the screen (x right, z down), so it reads the right way up from wherever the camera
    // looks: right along the view's right on the ground, down towards the camera, twice as long (the 30 degree tilt
    // halves it); o.ry lays it out in the world instead
    let rx, rz, dx, dz;
    if (o.ry !== undefined || !held) {
      const ry = o.ry ?? 0;
      rx = Math.cos(ry); rz = Math.sin(ry); dx = -Math.sin(ry); dz = Math.cos(ry);
    } else {
      const f = U.uCamDir.value;
      const fl = Math.hypot(f.x, f.z) || 1;
      const fx = f.x / fl, fz = f.z / fl;
      rx = -fz; rz = fx; dx = -fx * 2; dz = -fz * 2;
    }
    const life = o.life ?? (held ? 5.5 : pts.length > 1 ? 4.2 : 3.2);
    const size = o.size ?? (shape === 'hammer' ? 0.16 : held ? 0.14 : pts.length > 1 ? 0.12 : 0.26);
    let n = 0;
    pts.forEach(([px, pz, pk], i) => {
      const wx = x + (px * rx + pz * dx) * s, wz = z + (px * rz + pz * dz) * s;
      const y = lavaY(wx, wz);
      if (y === null) return;
      events.push({ x: wx, z: wz, y, t0: now + (o.delay ?? 0) + hash2(i, pts.length, 7303) * (held ? 0.25 : 0.18), life, size: size * (pk ?? 1) * (held && pk ? 0.96 + 0.08 * hash2(i, 3, 7305) : 0.9 + 0.2 * hash2(i, 3, 7305)), kind: held ? 2 : 0, seed: hash2(i, 5, 7307) * 6.28, popped: false });
      n++;
    });
    while (events.length > 96) events.shift();
    return n;
  }
  /** a lava bomb landing (the sky calls it): on lava a splash, on rock a glowing splat that cools */
  function splash(x, z, size = 0.5) {
    const y = lavaY(x, z);
    const s = clamp(size, 0.15, 2);
    if (y !== null) {
      events.push({ x, z, y, t0: now, life: 3.2 + s, size: 0.45 + s * 0.9, kind: 1, popped: true });
      bubbleAt(x, z, 'ring', { delay: 0.5, scale: 0.6 + s, life: 2.4, size: 0.1 + s * 0.08 });
      parts.fx?.burst(x, y + 0.05, z, Math.round(14 + s * 18), 1 + s);
      while (events.length > 96) events.shift();
      return 'lava';
    }
    // (off the island it fell into the cloud sea: nothing to leave)
    if (L.edgeDist(x, z) < 0.3) return 'sea';
    // (into the quench pools' water: a hiss of steam, nothing left)
    if (L.waterLevelAt(x, z) !== null) {
      parts.water?.ripple(x, z, 1.5);
      return 'water';
    }
    parts.fx?.splat(x, z, s);
    return 'rock';
  }

  // ---- the heat and the surge ----
  const K = { heat: 0.5, night: 0, surge: 0, surgeGoal: 0, surgeRate: 0.5, heatOverride: null, flowT: 0, steam: 1 };
  function surge(k = 1, seconds = 2) {
    K.surgeGoal = clamp(k);
    K.surgeRate = seconds > 0 ? 1 / seconds : 1e6;
    return K.surgeGoal;
  }
  function setHeat(k) {
    K.heatOverride = k === null || k === undefined ? null : clamp(k);
  }

  // ---- lights where the lava's light falls on things that matter ----
  const lights = [];
  const addL = (name, x, y, z, radius, base, o = {}) => {
    const l = engine.addLight({ pos: new THREE.Vector3(x, y, z), radius, color: o.color || '#ff5a1e', intensity: base, night: false, flicker: 'breath', flickerAmt: 0.1, seed: hash2(Math.round(x), Math.round(z), 7311) * 100, ...(o.bounds ? { bounds: o.bounds } : {}) });
    lights.push({ name, l, base, day: o.day ?? 0.35 });
    return l;
  };
  if (engine?.addLight) {
    const cw = L.LAVA.causeway.pts;
    const m = cw[1];
    addL('causeway', m[0] + 0.3, plan.lake.y + 1.5, m[1] - 1.4, 6.5, 1.15);
    addL('islet', L.LAVA.islet.x + 0.8, plan.lake.y + 1.4, L.LAVA.islet.z + 2.2, 6.0, 1.1);
    addL('lakeNorth', -21.5, plan.lake.y + 1.4, -4.6, 6.5, 1.0);
    const gate = plan.rivers.find((r) => r.name === 'gate');
    if (gate) {
      // the square's south side, the road beside the river, the Gate Bridge
      for (const [name, u, r] of [['squareW', 0.21, 7], ['squareE', 0.34, 7], ['road', 0.55, 6.5], ['bridge', 0.7, 6.5]]) {
        const q = gate.st[Math.round(u * (gate.st.length - 1))];
        addL(name, q.x - q.dz * 0.9, q.y + 1.5, q.z + q.dx * 0.9, r, 1.0);
      }
    }
    const gully = plan.rivers.find((r) => r.name === 'gully');
    if (gully) {
      const q = gully.st[Math.round(0.08 * (gully.st.length - 1))];
      addL('gullyPool', q.x, q.y + 1.6, q.z, 6.0, 1.0);
    }
  }

  // (the falls' own lights breathe with the rest)
  for (const n in parts) for (const x of parts[n]?.lights || []) if (x?.l) lights.push(x);

  // ---- sound zones: the lake's slow bubbling, the rivers, the falls ----
  const zones = [];
  const zone = (kind, x, y, z, r, gain) => world.addZone && zones.push(world.addZone({ kind, pos: new THREE.Vector3(x, y, z), r, gain }));
  zone('lava', plan.lake.x, plan.lake.y, plan.lake.z, 12, 0.6);
  if (plan.lagoon) zone('lava', plan.lagoon.x, plan.lagoon.y, plan.lagoon.z, 9, 0.6);
  for (const rv of plan.rivers) for (let i = 0; i < rv.st.length; i += 40) zone('lava', rv.st[i].x, rv.st[i].y, rv.st[i].z, 5, 0.35);
  for (const z of parts.falls?.zones || []) zone(z.kind, z.x, z.y, z.z, z.r, z.gain);

  console.info(
    `[lava] plan ${Math.round(tPlan - t0)} ms, surface ${Math.round(tSurf - tPlan)} ms, parts ${Math.round(tParts - tSurf)} ms; ` +
      `${surf.tris} lava tris (lake ${surf.lakeTris}, rivers ${surf.riverTris}), ${banks.tris} bank tris, ${plan.nSeg} waterline segments, ${sites.length} bubble sites; ${Object.keys(parts).join(', ')}`,
  );

  // ---- per frame ----
  const vis = []; // the bubbles handed to the shader this frame
  const pick = { x: 0, z: 0, R: 30 };
  const upload = (b, i) => {
    UN.uBub.value[i].set(b.x, b.z, b.t0, b.size);
    UN.uBubK.value[i].set(b.life, b.kind, b.seed ?? 0, 0);
  };

  const api = {
    plan,
    lake: { ...plan.lake },
    rivers: plan.rivers.map((r) => ({ name: r.name, len: r.len, pts: r.st.filter((_, i) => i % 4 === 0).map((q) => [q.x, q.y, q.z]) })),
    falls: null,
    lights: lights.map((x) => x.l),
    zones,
    levelAt: (x, z) => L.lavaAt(x, z),
    lavaAt: (x, z) => L.lavaAt(x, z),
    isLava: (x, z) => L.lavaAt(x, z) !== null,
    edgeAt: (x, z) => plan.edgeAt(x, z),
    waterLevelAt: (x, z) => (parts.water ? parts.water.levelAt(x, z) : L.waterLevelAt(x, z)),
    ripple: (x, z, s) => parts.water?.ripple(x, z, s) ?? false,
    steamAt: (x, z) => parts.water?.steamAt(x, z) ?? 0,
    splash,
    bubbleAt,
    /** the Obsidian Flats' geysers: geyser(i) -> { erupt(), at(t), next, nextBurst, state, x, y, z, big, hMax } */
    geyser: (i) => parts.geysers?.geysers[i ?? parts.geysers.bigIndex] || null,
    get geysers() {
      return parts.geysers?.geysers || [];
    },
    /** the big one's index (the geyser hat egg rides it) */
    get geyserBig() {
      return parts.geysers?.bigIndex ?? -1;
    },
    /** where the dream's hammer and heart rise: { hammer: { x, z }, heart: { x, z } } */
    dream,
    surge,
    setHeat,
    get heat() {
      return K.heat;
    },
    get surgeNow() {
      return K.surge;
    },
    meshes: () => {
      const out = [];
      scene.traverse((o) => {
        if ((o.isMesh || o.isPoints) && /^lava:/.test(o.name)) out.push(o);
      });
      return out;
    },
    stats() {
      let tris = 0, calls = 0;
      for (const o of api.meshes()) {
        let p = o, v = true;
        while (p) {
          if (!p.visible) v = false;
          p = p.parent;
        }
        if (!v) continue;
        if (o.isPoints) {
          if (o.geometry.drawRange.count > 0) calls++;
          continue;
        }
        calls++;
        const g = o.geometry;
        const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
        tris += o.isInstancedMesh ? n * o.count : n;
      }
      return { calls, tris: Math.round(tris), bubbles: vis.length, events: events.length, sites: sites.length, parts: Object.keys(parts), lights: lights.filter((x) => x.l._slot >= 0).length };
    },
    update(dt, t) {
      const jump = lastT === null || t - lastT > 0.5 || t < lastT;
      lastT = t;
      now = t;
      // ---- the heat: the volcano's (mood, the hour, the weather, eruptions, the finale), or the module's own ----
      K.surge += Math.sign(K.surgeGoal - K.surge) * Math.min(Math.abs(K.surgeGoal - K.surge), dt * K.surgeRate);
      const base = K.heatOverride ?? U.uLavaHeat.value;
      K.heat = clamp(base + (1 - base) * 0.5 * K.surge);
      const h = env.hour;
      K.night = clamp(1 - smoothstep(5.0, 6.6, h) + smoothstep(18.6, 20.2, h));
      const pulse = U.uLavaPulse.value;
      // the flow's phase: faster in a surge, a touch faster when hot (accumulated, so a change never jumps)
      K.flowT += dt * (0.75 + 0.5 * K.heat + 1.4 * K.surge);
      UN.uT.value = t;
      UN.uFlowT.value = K.flowT;
      UN.uK.value.set(K.heat, K.night, K.surge, pulse);
      UB.uT.value = t;
      UB.uK.value.set(K.heat, K.night, K.surge, pulse);

      // ---- the bubbles near the view: shape events first, then the sites' cycles ----
      const c = rig?._snapped || rig?.target || { x: plan.lake.x, z: plan.lake.z };
      const ppu = rig?.ppu || 13;
      const lw = engine?.low?.w || 800, lh = engine?.low?.h || 450;
      pick.x = c.x;
      pick.z = c.z;
      pick.R = (Math.max(lw, lh * 2) / ppu) * 0.62 + 2;
      vis.length = 0;
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i];
        const age = t - e.t0;
        if (age > e.life + 0.7) {
          events.splice(i, 1);
          continue;
        }
        if (age < (e.kind === 2 ? -1.3 : -0.05)) continue;
        // a bubble pops with a spit of sparks
        if (!e.popped && age >= e.life * 0.82) {
          e.popped = true;
          if (!jump) parts.fx?.spit(e.x, e.y + 0.04, e.z, e.size);
        }
        if (vis.length < MAX_BUB) vis.push(e);
      }
      const R2 = pick.R * pick.R;
      for (const s of sites) {
        if ((s.x - pick.x) ** 2 + (s.z - pick.z) ** 2 > R2) continue;
        const u = t + s.phase;
        const cyc = Math.floor(u / s.period);
        const local = u - cyc * s.period;
        if (local > s.life) continue;
        const ox = (hash2(cyc, s.i, 7321) - 0.5) * 0.7, oz = (hash2(s.i, cyc, 7323) - 0.5) * 0.7;
        const drift = s.speed * 0.7 * local;
        const b = s.b || (s.b = { x: 0, z: 0, y: s.y, t0: 0, life: s.life, size: s.size, kind: 0 });
        b.x = s.x + ox + s.dx * drift;
        b.z = s.z + oz + s.dz * drift;
        b.t0 = t - local;
        // its pop: sparks (only when time ran on normally: a jump in time pops nothing)
        const popAt = s.life * 0.82;
        if (!jump && local >= popAt && local - dt < popAt) parts.fx?.spit(b.x, s.y + 0.04, b.z, s.size);
        if (vis.length < MAX_BUB) vis.push(b);
      }
      for (let i = 0; i < vis.length; i++) upload(vis[i], i);
      UN.uBubN.value = vis.length;

      // ---- the lights: weaker by day, with the heat ----
      const lamps = U.uLamps.value;
      for (const x of lights) x.l.intensity = x.base * (x.day + (1 - x.day) * lamps) * (0.55 + 0.9 * K.heat + 0.25 * pulse);

      const k = { night: K.night, heat: K.heat, surge: K.surge, pulse, jump, flowT: K.flowT };
      for (const n in parts) parts[n]?.update?.(dt, t, k);
    },
  };
  api.falls = parts.falls?.anchors || null;
  // the main fall's foot churns the lagoon
  if (api.falls?.main?.lagoon) UN.uFoot.value.set(api.falls.main.bottom.x, api.falls.main.bottom.z, 2.2, 0);
  if (typeof window !== 'undefined') {
    const hooks = (window.__forge = window.__forge || {});
    hooks.lava = api;
  }
  if (ctx.forge) ctx.forge.lava = api;
  return api;
}
