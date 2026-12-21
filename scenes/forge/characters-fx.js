import { Particles } from '../../engine/particles.js';
import { hexToLinear } from '../../engine/palette.js';
import { U } from '../../engine/material.js';
import { Rng } from '../../engine/noise.js';

// The smith's little effects: ash puffed up by his boots, cinders kicked on cinder ground, a spark off iron, the
// hammer slam's ring of sparks and its shock of ash, the ember pot's motes, the flare's puff, the poured ember.
// It is the crypt hero kit's shared effects object (hero-kit.js heroFx) with the same fields, made with forge colours
// and installed on the scene before the hero is built, so the kit's own footstep puff (fx.step) lands here. Seeded
// (engine/noise.js Rng), so captures repeat; nothing is allocated per particle (one emit record is reused).
//
//   fx.step(surface, x, y, z, run, vel)   a footfall (the kit calls it): ash puffs, cinder bits, a spark on iron
//   fx.ash(x, y, z, n, o)                 a puff of ash (a landing, the slam's shock, sitting down)
//   fx.sparks(x, y, z, o)                 a burst of glowing sparks (as the kit's, forge colours by default)
//   fx.ring(x, y, z, o)                   the slam: a ring of sparks racing out over the ground, a shock of ash
//   fx.mote(x, y, z, k)                   one ember mote rising off the pot (drifts with the wind)
//   fx.pour(x, y, z, vx, vz)              one ember of the stream he tips into a hearth
//   fx.smoke(x, y, z, n)                  a little dark smoke (the flare, the slam)
//   fx.dust / fx.lit / fx.glow            as the kit's (other code may call them)

const C = {
  ashA: hexToLinear('#4e4842'),
  ashB: hexToLinear('#6a625a'),
  ashC: hexToLinear('#837a70'),
  cinderA: hexToLinear('#5a2c1e'),
  cinderB: hexToLinear('#7c4129'),
  rock: hexToLinear('#3a3540'),
  smoke: hexToLinear('#2e2a30'),
  smokeB: hexToLinear('#45404a'),
  // glowing (unlit, they shine): white-hot, yellow, orange, deep red
  hot: hexToLinear('#fff0b8'),
  yellow: hexToLinear('#ffcf62'),
  orange: hexToLinear('#ff8a2c'),
  red: hexToLinear('#d8461c'),
  gold: hexToLinear('#ffe27a'),
  goldHot: hexToLinear('#fff6c8'),
};
const rng = new Rng(4141);
const rnd = (a, b) => a + rng.next() * (b - a);
// a clump's size in art pixels at the zoom now: 1 at play zoom, 2 from about ppu 19
const zoomPx = (base = 1) => Math.max(1, Math.min(3, Math.round(base * Math.max(1, (U.uPPU?.value || 13) / 13) * 0.85 + 0.15)));
// the one emit record (Particles.emit copies what it needs)
const E = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, color: C.ashA, glow: 0, gravity: 0, drag: 0, shape: 0 };
function set(x, y, z, vx, vy, vz, life, size, color, glow, gravity, drag, shape = 0) {
  E.x = x; E.y = y; E.z = z;
  E.vx = vx; E.vy = vy; E.vz = vz;
  E.life = life; E.size = size; E.color = color; E.glow = glow; E.gravity = gravity; E.drag = drag; E.shape = shape;
  return E;
}

export function makeFx(ctx) {
  const sc = ctx.scene;
  if (sc.userData.wickHeroFx?.smith) return sc.userData.wickHeroFx;
  const lit = new Particles({ capacity: 800, lit: 1, name: 'forge:hero:lit' });
  const glow = new Particles({ capacity: 700, lit: 0, name: 'forge:hero:glow' });
  sc.add(lit.points, glow.points);
  const env = ctx.env;
  const wind = () => {
    const w = env?.wind, s = (env?.windStrength ?? 0.3) * 0.8;
    return w ? [w.x * s, w.y * s] : [0, 0];
  };

  const fx = {
    smith: true,
    lit,
    glow,
    /** a footfall on `surface`: ash puffs on ash, gravel bits on cinder, now and then a spark on iron */
    step(surface, x, y, z, run = 0, vel = null) {
      const vx = vel ? vel.x : 0, vz = vel ? vel.z : 0;
      if (surface === 'ash') {
        const n = run > 0.5 ? 3 : rng.next() < 0.75 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const col = i % 3 === 0 ? C.ashC : i % 2 ? C.ashB : C.ashA;
          lit.emit(set(x + rnd(-0.08, 0.08), y + 0.03, z + rnd(-0.08, 0.08), rnd(-0.3, 0.3) - vx * 0.12, rnd(0.25, 0.55) + run * 0.2, rnd(-0.3, 0.3) - vz * 0.12, rnd(0.5, 0.9), i === 0 ? zoomPx(2) : zoomPx(1), col, 0, 0.6, 2.6));
        }
      } else if (surface === 'cinder') {
        const n = run > 0.5 ? 3 : 2;
        for (let i = 0; i < n; i++) {
          lit.emit(set(x + rnd(-0.06, 0.06), y + 0.02, z + rnd(-0.06, 0.06), rnd(-0.4, 0.4) - vx * 0.1, rnd(0.6, 1.1), rnd(-0.4, 0.4) - vz * 0.1, rnd(0.25, 0.4), zoomPx(1), i % 2 ? C.cinderB : C.cinderA, 0, 6.5, 1.2));
        }
      } else if (surface === 'iron') {
        if (run > 0.5 && rng.next() < 0.5) fx.sparks(x, y + 0.03, z, { n: 2, speed: 0.6, up: 0.6, life: 0.35, gravity: 3 });
      } else if (surface === 'rock' || surface === 'stone') {
        if (run > 0.5 && rng.next() < 0.3) lit.emit(set(x, y + 0.03, z, rnd(-0.2, 0.2), rnd(0.2, 0.4), rnd(-0.2, 0.2), 0.4, 1, C.rock, 0, 0.6, 3));
      }
    },
    /** a puff of ash: n bits spread s metres, thrown up at `up` m/s and out at `out` (o: { spread, up, out, life }) */
    ash(x, y, z, n = 6, o = null) {
      const s = o?.spread ?? 0.15, up = o?.up ?? 0.6, out = o?.out ?? 0.6, life = o?.life ?? 0.8;
      for (let i = 0; i < n; i++) {
        const a = rng.next() * Math.PI * 2, r = out * (0.3 + rng.next() * 0.7);
        const col = i % 3 === 0 ? C.ashC : i % 2 ? C.ashB : C.ashA;
        lit.emit(set(x + rnd(-s, s), y + 0.03, z + rnd(-s, s), Math.cos(a) * r, up * (0.4 + rng.next() * 0.8), Math.sin(a) * r, life * (0.6 + rng.next() * 0.7), i % 3 === 0 ? zoomPx(2) : zoomPx(1), col, 0, 0.5, 2.4));
      }
    },
    /** glowing sparks: o { n, color, color2, speed, up, life, glow, gravity, drag, size, spread, bx, bz (a push) } */
    sparks(x, y, z, o = {}) {
      const n = o.n ?? 8;
      const c1 = Array.isArray(o.color) ? o.color : typeof o.color === 'string' ? hexToLinear(o.color) : C.yellow;
      const c2 = Array.isArray(o.color2) ? o.color2 : typeof o.color2 === 'string' ? hexToLinear(o.color2) : C.orange;
      const sp = o.speed ?? 0.9, up = o.up ?? 0.9, s = o.spread ?? 0, bx = o.bx ?? 0, bz = o.bz ?? 0;
      for (let i = 0; i < n; i++) {
        const a = rng.next() * Math.PI * 2, r = sp * (0.4 + rng.next() * 0.6);
        glow.emit(set(x + rnd(-s, s), y, z + rnd(-s, s), Math.cos(a) * r + bx, up * (0.5 + rng.next()), Math.sin(a) * r + bz, (o.life ?? 0.7) * (0.6 + rng.next() * 0.6), o.size ?? 1, i % 3 === 0 ? C.hot : i % 2 ? c2 : c1, o.glow ?? 1.8, o.gravity ?? 2.2, o.drag ?? 1.4, o.shape ?? 0));
      }
    },
    /**
     * the hammer slam: n sparks racing out over the ground in a ring (white-hot at first, cooling to orange and red),
     * a few thrown high, and a low shock of ash rolling out behind them (o: { n, speed, k })
     */
    ring(x, y, z, o = {}) {
      const k = o.k ?? 1;
      const n = Math.round((o.n ?? 44) * k);
      const sp = (o.speed ?? 5.2) * (0.7 + 0.3 * k);
      const px = zoomPx(1);
      // the ring: skimming low and fast over the ground, slowing as it spreads (about 1.5 to 2 m out)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd(-0.05, 0.05);
        const v = sp * (0.8 + rng.next() * 0.35);
        const c = i % 4 === 0 ? C.hot : i % 4 === 1 ? C.yellow : i % 4 === 2 ? C.orange : C.red;
        glow.emit(set(x + Math.cos(a) * 0.18, y + 0.04, z + Math.sin(a) * 0.18, Math.cos(a) * v, 0.25 + rng.next() * 0.45, Math.sin(a) * v, 0.42 + rng.next() * 0.3, i % 5 === 0 ? px + 1 : px, c, 1.3, 3.2, 1.6, i % 3 === 0 ? 1 : 0));
      }
      // a few thrown high, falling as they cool
      for (let i = 0; i < Math.round(10 * k); i++) {
        const a = rng.next() * Math.PI * 2, v = 0.6 + rng.next() * 1.0;
        glow.emit(set(x, y + 0.08, z, Math.cos(a) * v, 2.4 + rng.next() * 1.6, Math.sin(a) * v, 0.8 + rng.next() * 0.5, px, i % 2 ? C.yellow : C.hot, 1.5, 5.0, 0.8));
      }
      // the shock: ash rolling out low behind the sparks
      for (let i = 0; i < Math.round(26 * k); i++) {
        const a = (i / 26) * Math.PI * 2 + rnd(-0.1, 0.1), v = sp * (0.35 + rng.next() * 0.25);
        const col = i % 3 === 0 ? C.ashC : i % 2 ? C.ashB : C.ashA;
        lit.emit(set(x + Math.cos(a) * 0.2, y + 0.04, z + Math.sin(a) * 0.2, Math.cos(a) * v, 0.25 + rng.next() * 0.35, Math.sin(a) * v, 0.6 + rng.next() * 0.4, i % 4 === 0 ? zoomPx(2) : zoomPx(1), col, 0, 0.6, 2.8));
      }
    },
    /** one ember mote off the pot: rises, drifts with the wind, cools from yellow to red (k: brighter, the flare) */
    mote(x, y, z, k = 1) {
      const [wx, wz] = wind();
      const c = rng.next() < 0.3 * k ? C.hot : rng.next() < 0.5 ? C.yellow : C.orange;
      glow.emit(set(x + rnd(-0.03, 0.03), y, z + rnd(-0.03, 0.03), wx * 0.6 + rnd(-0.12, 0.12), 0.45 + rng.next() * 0.45 * k, wz * 0.6 + rnd(-0.12, 0.12), 0.7 + rng.next() * 0.8, 1, c, 1.6, -0.15, 0.9));
    },
    /** one gold sparkle rising off the golden ember: a cross that climbs slowly against the wind and winks out */
    goldMote(x, y, z) {
      const [wx, wz] = wind();
      const c = rng.next() < 0.4 ? C.goldHot : C.gold;
      glow.emit(set(x + rnd(-0.06, 0.06), y, z + rnd(-0.06, 0.06), -wx * 0.15 + rnd(-0.1, 0.1), 0.35 + rng.next() * 0.35, -wz * 0.15 + rnd(-0.1, 0.1), 0.9 + rng.next() * 0.7, rng.next() < 0.35 ? zoomPx(2) : 1, c, 2.4, -0.05, 0.6, rng.next() < 0.6 ? 2 : 3));
    },
    /** one ember of the stream he tips into a hearth (falls in an arc) */
    pour(x, y, z, vx = 0, vz = 0) {
      const c = rng.next() < 0.35 ? C.hot : rng.next() < 0.6 ? C.yellow : C.orange;
      glow.emit(set(x + rnd(-0.025, 0.025), y, z + rnd(-0.025, 0.025), vx + rnd(-0.1, 0.1), 0.2 + rng.next() * 0.3, vz + rnd(-0.1, 0.1), 0.45 + rng.next() * 0.25, zoomPx(1), c, 2.0, 7, 0.4));
    },
    /** a little dark smoke rising (the flare, the slam) */
    smoke(x, y, z, n = 3) {
      const [wx, wz] = wind();
      for (let i = 0; i < n; i++) {
        lit.emit(set(x + rnd(-0.05, 0.05), y + rnd(0, 0.05), z + rnd(-0.05, 0.05), wx * 0.8 + rnd(-0.08, 0.08), 0.35 + rng.next() * 0.25, wz * 0.8 + rnd(-0.08, 0.08), 0.9 + rng.next() * 0.6, i === 0 ? zoomPx(2) : zoomPx(1), i % 2 ? C.smokeB : C.smoke, 0, -0.1, 1.6));
      }
    },
    /** golden sparkles round something (the golden ember, a piece held up) */
    twinkle(x, y, z, n = 3, spread = 0.2) {
      for (let i = 0; i < n; i++) {
        glow.emit(set(x + rnd(-spread, spread), y + rnd(-spread, spread), z + rnd(-spread, spread), 0, 0.15, 0, 0.35 + rng.next() * 0.3, 1, C.gold, 2.2, 0, 1, 2));
      }
    },
    dust(x, y, z, n = 4, spread = 0.12) {
      fx.ash(x, y, z, n, { spread, up: 0.5, out: 0.45 });
    },
    update(dt) {
      lit.update(dt);
      glow.update(dt);
    },
  };
  ctx.world.onUpdate((dt) => fx.update(dt));
  // the kit's makeHero takes the scene's hero effects from here (hero-kit.js heroFx), so its footfall puffs are ours
  sc.userData.wickHeroFx = fx;
  return fx;
}
