// Where the folk live (folk.js): one places table. A lab gives its own as `ctx.layout.FOLK`; on the real plan it is
// read from the plan (scenes/forge/layout.js: SITES' folk entries, FORGES, LAVA, POOLS, RAILS, PATHS) and from the
// other modules' anchors when they are there (props: forges' hearths and anvil tops, coal heaps, the giant bellows,
// lamps; buildings: chimneys, the guildhall's eaves), with sensible fallbacks, so the folk always have somewhere to be.
//
//   forges[i]        { id 1..5, x, z, y, anvil: {x, y, z, ry, top}, hearth: {x, y, z}, chimney: {x, y, z} | null, coal }
//   tortoise         { x, z, ry, lavaY }        asleep in the Lava Lake
//   tortoiseRoute    [[x, z], ...]              his finale walk: the islet, the causeway, the town, the Great Forge
//   tortoiseLie      { x, z, ry }               where he lies down by the Great Forge
//   greatForge       { x, y, z }                the finale's centre (the sprites' ring round the great anvil)
//   ghost            { x, y, z }                where the Old Smith's ghost shows
//   spriteHomes      [{ x, y, z, kind: 'chimney' | 'coal' | 'forge', forge }]   where each sprite hides (12)
//   golem            { home: {x, y, z, ry}, work: {x, z, h}, bellows, stroll: [[x, z], ...], basketFrom, basketTo }
//   pools            [{ x, z, r, y }]           the quench pools (the crabs)
//   eaves            [{ x, y, z }]              the guildhall's eaves (the moths asleep)
//   lamps            [{ x, y, z }]              the Lantern Row's lamps (the moths light them)
//   rails            [[x, z, y], ...]           the stretch of mine rails the beetles roll ore along
//   catSleep         { x, y, z, ry }            the cat's bed before any forge burns

import { clamp } from './folk-kit.js';

const A = (v) => (v == null ? null : Array.isArray(v) ? { x: v[0], y: v.length > 2 ? v[1] : undefined, z: v.length > 2 ? v[2] : v[1] } : v);
// the Hearth Tortoise asleep: his heading (towards the islet and the default view) and how far he sits back from the
// plan's spot along it (look round 1)
const TORT_RY = 1.1, TORT_BACK = 1.0;
const xz = (q) => (Array.isArray(q) ? [q[0], q[1]] : [q.x, q.z]);

export function folkPlaces(ctx) {
  const L = ctx.layout || {};
  if (L.FOLK) return L.FOLK;
  const M = ctx.modules || {};
  const S = L.SITES || {};
  const H = (x, z) => (typeof L.height === 'function' ? L.height(x, z) : ctx.world.heightAt(x, z));
  // another module's anchor by name: the forges module first (forges, bellows, bellowsHandle, coal, chimneys, great),
  // then props (rowLamps, lamps, coal heaps), then buildings (chimneys, eaves, mothEaves)
  const anc = (name) => M.forges?.[name] ?? M.forges?.anchors?.[name] ?? M.props?.[name] ?? M.props?.anchors?.[name] ?? M.buildings?.[name] ?? M.buildings?.anchors?.[name] ?? null;
  const list = (v) => (Array.isArray(v) ? v : []);
  const P = {};

  // ---- forges: props' anchors first (hearth, anvil top, chimney, coal), then the plan
  const propsForges = anc('forges');
  // the anvils' tops are known only from the props (the cat sleeps on one; without them she curls at its foot)
  P.anvilTops = Array.isArray(propsForges) ? propsForges.some((f) => f && (f.anvil?.top !== undefined || f.anvilTop !== undefined)) : false;
  const planForges = (L.FORGES || []).filter((f) => f.n >= 1 && f.n <= 5);
  P.forges = [1, 2, 3, 4, 5].map((id) => {
    const pf = Array.isArray(propsForges) ? propsForges.find((f) => (f.id ?? f.n) === id) : propsForges?.[id] || null;
    const site = planForges.find((f) => f.n === id) || A(S[`forge${id}`]) || { x: 0, z: 0 };
    const x = pf?.x ?? site.x, z = pf?.z ?? site.z;
    const y = pf?.y ?? H(x, z);
    const an = A(pf?.anvil) || A(site.anvil) || A(S[`forge${id}Anvil`]) || { x: x + 1.4, z: z + 1.2 };
    const ay = an.y ?? H(an.x, an.z);
    // the hearth: the props' own, else a metre in from the forge's centre towards its anvil (the forge's open front)
    let hearth = A(pf?.hearth);
    if (!hearth) {
      const dx = an.x - x, dz = an.z - z, d = Math.hypot(dx, dz) || 1;
      const hx = x + (dx / d) * 0.6, hz = z + (dz / d) * 0.6;
      hearth = { x: hx, z: hz, y: H(hx, hz) + 0.9 };
    }
    return {
      id, x, z, y, ry: site.ry ?? 0,
      anvil: { x: an.x, z: an.z, y: ay, ry: an.ry ?? site.ry ?? 0, top: an.top ?? pf?.anvilTop ?? undefined },
      hearth: { x: hearth.x, z: hearth.z, y: hearth.y ?? H(hearth.x, hearth.z) + 0.9 },
      mouth: A(pf?.mouth) || null,
      chimney: A(pf?.chimney) || null,
      coal: A(pf?.coal) || null,
    };
  });

  // ---- the lake and the tortoise
  const lake = L.LAVA?.lake || A(S.lake) || { x: -18, z: 2, r: 9.2, y: 0.4 };
  const lavaY = lake.y ?? 0.4;
  const tSite = A(S.tortoise) || { x: lake.x - 4, z: lake.z - 3, ry: 2.1 };
  P.tortoise = { x: tSite.x, z: tSite.z, ry: tSite.ry ?? 2.1, lavaY };
  // (look round 1, FK1) the plan's spot turned to face the islet and the default view (az 45 looks from +x +z), and
  // set back a metre so his chin rests on the islet's shore and his near foreleg lies over the lava, not his shell
  if (S.tortoise) {
    P.tortoise.ry = TORT_RY;
    P.tortoise.x = tSite.x - Math.sin(TORT_RY) * TORT_BACK;
    P.tortoise.z = tSite.z - Math.cos(TORT_RY) * TORT_BACK;
  }
  const great = M.forges?.great?.anchors || null;
  const ga = A(great?.anvil) || A(S.greatAnvil) || A(S.greatForge) || { x: -9.2, z: -37.6 };
  P.greatForge = { x: ga.x, z: ga.z, y: H(ga.x, ga.z), r: 3.6 };
  const gh = A(great?.ghost) || A(S.ghost) || { x: ga.x - 0.2, z: ga.z - 1.8 };
  P.ghost = { x: gh.x, z: gh.z, y: H(gh.x, gh.z) };
  const rest = A(great?.rest) || A(S.tortoiseRest) || { x: ga.x - 4.4, z: ga.z + 2, ry: 0.4 };
  P.tortoiseLie = { x: rest.x, z: rest.z, ry: rest.ry ?? 0.4 };
  const pathPts = (name) => {
    const p = (L.PATHS || []).find((q) => q.name === name);
    return p ? p.pts.map(xz) : null;
  };
  P.tortoiseRoute = (S.tortoiseWalk || []).length > 1 ? S.tortoiseWalk.map(xz) : [[P.tortoise.x, P.tortoise.z], [P.tortoiseLie.x, P.tortoiseLie.z]];
  // (his walk starts where he sleeps)
  P.tortoiseRoute[0] = [P.tortoise.x, P.tortoise.z];

  // ---- soot sprites: the plan's twelve spots (chimney feet, coal heaps, cold forges), or buildings' chimneys and
  // props' coal heaps when they give them
  const nearForge = (p) => {
    let best = 1, bd = Infinity;
    for (const f of P.forges) {
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d < bd) (bd = d), (best = f.id);
    }
    return best;
  };
  const homes = [];
  // chimney mouths: the forges' own and every building's (their tops), coal heaps: props' (else the forges')
  const chim = [...list(M.forges?.anchors?.chimneys), ...list(M.buildings?.anchors?.chimneys ?? M.buildings?.chimneys)]
    .map((c) => A(c?.top) || A(c))
    .filter((c) => c && Number.isFinite(c.x));
  const coal = list(M.props?.coalHeaps ?? M.props?.coal ?? anc('coal')).map(A).filter(Boolean);
  if (Array.isArray(S.sootSpots) && S.sootSpots.length) {
    for (const q of S.sootSpots) {
      const [x, z] = xz(q);
      // a chimney top near the spot (within 2.5 m) when buildings gives one: hide up there instead
      const c = chim.find((c) => Math.hypot(c.x - x, c.z - z) < 2.5);
      if (c && c.y !== undefined) homes.push({ x: c.x, y: c.y, z: c.z, kind: 'chimney', forge: nearForge(c) });
      else homes.push({ x, z, y: H(x, z) + 0.12, kind: 'coal', forge: nearForge({ x, z }) });
    }
  } else {
    P.forges.forEach((f) => homes.push({ x: f.hearth.x, y: f.hearth.y, z: f.hearth.z, kind: 'forge', forge: f.id }));
    chim.slice(0, 5).forEach((c) => homes.push({ x: c.x, y: c.y ?? H(c.x, c.z) + 6, z: c.z, kind: 'chimney', forge: nearForge(c) }));
    coal.slice(0, 4).forEach((c) => homes.push({ x: c.x, y: c.y ?? H(c.x, c.z), z: c.z, kind: 'coal', forge: nearForge(c) }));
  }
  P.spriteHomes = homes;

  // ---- the golem: his home in the Bellows Works, his place at the giant bellows, his stroll round Cinder Square
  const bw = P.forges[1];
  const gHome = A(S.golemHome) || { x: bw.x + 2, z: bw.z + 2.5, ry: 0 };
  const bel = A(anc('bellows')) || null;
  const handle = A(anc('bellowsHandle')) || null;
  P.golem = {
    home: { x: gHome.x, z: gHome.z, y: H(gHome.x, gHome.z), ry: gHome.ry ?? 0 },
    bellows: bel ? { x: bel.x, z: bel.z, y: bel.y ?? H(bel.x, bel.z), ry: bel.ry ?? 0 } : null,
    // where he stands to pump: the props' handle, else just inside the shed's open front facing in (north)
    work: handle ? { x: handle.x, z: handle.z, h: handle.h ?? handle.ry ?? Math.PI } : { x: gHome.x - 1.6, z: gHome.z - 0.6, h: Math.PI },
    stroll: pathPts('golem') || [[14.6, -0.4], [15.2, 4.4], [13.4, 8.8], [8.6, 9.4], [3.2, 8.6], [2.2, 3.6], [4.0, -0.4], [9.0, -0.8]],
    basketFrom: A(S.cartStation) ? { x: S.cartStation.x + 2.2, z: S.cartStation.z + 1.8 } : { x: bw.x - 10, z: bw.z + 1 },
    basketTo: { x: (A(S.brazier) || { x: 8.6 }).x + 2.2, z: (A(S.brazier) || { z: 4.4 }).z - 1.8 },
  };

  // ---- crabs: the quench pools (y the water surface)
  const pools = (L.POOLS || []).map(A).filter(Boolean);
  P.pools = pools.length ? pools.map((p) => ({ x: p.x, z: p.z, r: p.r ?? 1.8, y: p.y ?? H(p.x, p.z) })) : [{ x: 26, z: -10, r: 1.8, y: H(26, -10) }];

  // ---- moths: the guildhall's eaves (buildings' own, else the plan's spot up under the roof) and the lamps
  const eaves = list(anc('eaves')).map(A).filter((e) => e && Number.isFinite(e.x));
  const me = A(S.mothEaves) || A(S.guildhall) || { x: -2, z: -21 };
  const ghY = H(me.x, me.z);
  P.eaves = eaves.length ? eaves.map((e) => ({ x: e.x, z: e.z, y: e.y ?? ghY + 6 })) : [-1.5, -0.5, 0.5, 1.5].map((k) => ({ x: me.x + k * 1.1 * Math.cos(me.ry ?? 0), z: me.z - k * 1.1 * Math.sin(me.ry ?? 0), y: ghY + 6.2 }));
  const lamps = list(anc('rowLamps')).map(A).filter((l) => l && Number.isFinite(l.x));
  // (i: the lamp's index in props' rowLamps, sent back in world 'lamps' { i, on } so props lights that lamp's glass)
  if (lamps.length) P.lamps = lamps.map((l, k) => ({ x: l.x, z: l.z, y: l.y ?? H(l.x, l.z) + 2.7, i: l.i ?? k }));
  else {
    // the row street's lamp posts as the props will likely set them: every 7 m along the street, 1.7 m to its north
    const row = (L.PATHS || []).find((q) => q.name === 'row');
    P.lamps = [];
    if (row) {
      const pts = row.pts;
      let acc = 0, next = 3;
      for (let i = 1; i < pts.length; i++) {
        const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
        const d = Math.hypot(x1 - x0, z1 - z0);
        while (next <= acc + d) {
          const t = (next - acc) / d;
          const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
          const nx = -(z1 - z0) / d, nz = (x1 - x0) / d; // left of the way (north for a street running east to west)
          const lx = x + nx * 1.7 * (nz < 0 ? 1 : -1), lz = z + nz * 1.7 * (nz < 0 ? 1 : -1);
          P.lamps.push({ x: lx, z: lz, y: H(lx, lz) + 2.7, i: P.lamps.length });
          next += 7;
        }
        acc += d;
      }
    }
  }

  // ---- beetles: the stretch of rails the plan gives them (u from..to), with the rails' own height
  const R = L.RAILS;
  const rp = Array.isArray(R?.pts) ? R.pts : Array.isArray(R) ? R : null;
  if (rp && rp.length > 1) {
    const br = S.beetleRails || { from: 0.72, to: 1 };
    const n = rp.length;
    const a = Math.max(0, Math.floor(br.from * (n - 1))), b = Math.min(n - 1, Math.ceil(br.to * (n - 1)) - 2);
    P.rails = rp.slice(a, b + 1).map((q) => [q[0], q[1], q[2]]);
  } else P.rails = [[-36, -14, H(-36, -14)], [-30, -12, H(-30, -12)]];

  // ---- the cat before any forge burns
  const cs = A(S.catStart) || A(S.catSleep) || { x: P.forges[0].anvil.x - 1, z: P.forges[0].anvil.z - 0.4 };
  P.catSleep = { x: cs.x, z: cs.z, y: cs.y ?? H(cs.x, cs.z), ry: cs.ry ?? 0.6 };
  // the Lowlands (DESIGN 12): the ember vents (cinderlings), the geysers (warm spots), the herd's routes
  P.emberVents = (S.emberVents || []).map(xz);
  P.geysers = (S.geysers || []).map(xz);
  P.herdRoutes = (S.herdRoutes || []).map((r) => ({ name: r.name, loop: !!r.loop, pts: r.pts.map(xz) }));
  // (look round 2, R2-FK4) the herd crossing the glass: a one-way leg from where the migration comes out of the tube
  // to the grazing loop's east end, over the Flats by the way that keeps longest on the glass sheets as drawn
  // (zones.glass over 0.5; the plan's obsidian when there is no glass zone): a cheapest path on a 1.5 m grid where a
  // step on glass costs half, off walkable ground, the mouths and the mirror never; thinned and smoothed.
  if (P.herdRoutes.length) P.herdRoutes.push({ name: 'glassCrossing', loop: false, pts: glassLeg(ctx, L, S) });
  P.clamp = clamp;
  return P;
}

/** the herd's leg across the Flats' glass (see folkPlaces): [[x, z], ...] */
function glassLeg(ctx, L, S) {
  const from = [-8, 76], to = [46, 80];
  const Z = L.zones || {};
  const glass = typeof Z.glass === 'function' ? (x, z) => (Z.glass(x, z) > 0.5 ? 1 : 0) : typeof Z.obsidian === 'function' ? (x, z) => (Z.obsidian(x, z) > 0.45 ? 1 : 0) : null;
  if (!glass) return [from, [8, 71], [27, 73], to];
  const walk = (x, z) => (ctx.world.walkable ? ctx.world.walkable(x, z) : true);
  const keepOff = [...(S.geysers || []), ...(S.emberVents || []), ...(S.mirror ? [[S.mirror.x, S.mirror.z]] : [])].map(xz);
  const G = 1.5, x0 = -14, z0 = 58, nx = Math.ceil((58 - x0) / G), nz = Math.ceil((104 - z0) / G);
  const id = (i, j) => j * nx + i;
  const cx = (i) => x0 + i * G, cz = (j) => z0 + j * G;
  const cost = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = cx(i), z = cz(j);
      let c = walk(x, z) && keepOff.every(([gx, gz]) => Math.hypot(x - gx, z - gz) > 3.4) ? (glass(x, z) ? 0.5 : 1) : Infinity;
      // (the herd is 3 m wide: its cell's neighbours must be walkable too)
      if (c < Infinity && !(walk(x + 1.6, z) && walk(x - 1.6, z) && walk(x, z + 1.6) && walk(x, z - 1.6))) c = Infinity;
      cost[id(i, j)] = c;
    }
  }
  const cell = ([x, z]) => [Math.round((x - x0) / G), Math.round((z - z0) / G)];
  const [si, sj] = cell(from), [ti, tj] = cell(to);
  const dist = new Float32Array(nx * nz).fill(Infinity), prev = new Int32Array(nx * nz).fill(-1), done = new Uint8Array(nx * nz);
  dist[id(si, sj)] = 0;
  // Dijkstra (a plain scan: about two thousand cells, once, at build)
  for (let guard = 0; guard < nx * nz + 1; guard++) {
    let best = -1, bd = Infinity;
    for (let k = 0; k < dist.length; k++) if (!done[k] && dist[k] < bd) (bd = dist[k]), (best = k);
    if (best < 0 || best === id(ti, tj)) break;
    done[best] = 1;
    const bi = best % nx, bj = (best / nx) | 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = bi + di, j = bj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const k = id(i, j);
        const c = cost[k];
        if (c === Infinity || done[k]) continue;
        const d = bd + (Math.hypot(di, dj) * G * (c + Math.min(1, cost[best]))) / 2;
        if (d < dist[k]) (dist[k] = d), (prev[k] = best);
      }
    }
  }
  if (dist[id(ti, tj)] === Infinity) return [from, [8, 71], [27, 73], to];
  const cells = [];
  for (let k = id(ti, tj); k >= 0; k = prev[k]) cells.push([cx(k % nx), cz((k / nx) | 0)]);
  cells.reverse();
  // thin to every third cell, the ends exact, then one round of corner cutting
  const thin = [from];
  for (let k = 3; k < cells.length - 2; k += 3) thin.push(cells[k]);
  thin.push(to);
  const out = [thin[0]];
  for (let k = 0; k < thin.length - 1; k++) {
    const [ax, az] = thin[k], [bx, bz] = thin[k + 1];
    if (k > 0) out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25]);
    if (k < thin.length - 2) out.push([ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
  }
  out.push(thin[thin.length - 1]);
  return out.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)]);
}
