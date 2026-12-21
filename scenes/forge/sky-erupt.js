import { Rng, clamp } from '../../engine/noise.js';

// The volcano's small eruptions (DESIGN section 6) and its lightning schedule. Friendly coughs on a seeded schedule
// from the simulation time: every minute or two when Stirring, more often Awake, rarely Asleep, two and a half times
// as often in the Fire blizzard. Each: a rumble (world 'rumble'), about 1.2 s later the burst at the vent (world
// 'erupt'): a burst of dark smoke (the plume), a fountain of sparks, a few lava bombs that arc out over the outer
// slopes (some into the crater or the lava), the cracks' pulse (env.forge.pulse) and a warm light on the crater's
// walls; each bomb that lands reports itself (world 'bomb', the lava module's splash). sky.erupt(size) coughs at once.
// The lightning keeps its own seeded beat: a bolt every few seconds in the Fire blizzard, now and then when Rumbling.

// the mean seconds between eruptions by mood (Stirring, Awake, Rumbling, Asleep) and how big they run
const MOOD = { every: [95, 48, 70, 240], size: [[0.15, 0.5], [0.3, 0.75], [0.25, 0.65], [0.1, 0.3]] };
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class Eruptions {
  constructor({ seed = 4242 }) {
    this.seed = seed;
    this.rng = new Rng(seed);
    this.k = 0; // how many have run (the schedule's index)
    this.next = 25 + 40 * hash(seed); // the first one: in the first minute
    this.bolts = 0;
    this.nextBolt = 4;
    this.active = []; // running eruptions: { size, t, burst, fired }
    this.auto = true;
  }

  /** reseed the schedule (capture tool): the same seed gives the same eruptions from now on */
  reseed(seed, now = 0) {
    this.seed = seed;
    this.rng = new Rng(seed);
    this.k = 0;
    this.next = now + 25 + 40 * hash(seed);
    this.nextBolt = now + 4;
  }

  /** the mean seconds between eruptions now, from the mood weights and the Fire blizzard */
  interval(env) {
    let e = 0;
    for (let i = 0; i < 4; i++) e += MOOD.every[i] * env.seasonWeight(i);
    return e / (1 + 1.5 * env.weights.storm);
  }

  /** the next eruption's size from the mood weights (seeded) */
  sizeFor(env, u) {
    let a = 0, b = 0;
    for (let i = 0; i < 4; i++) {
      a += MOOD.size[i][0] * env.seasonWeight(i);
      b += MOOD.size[i][1] * env.seasonWeight(i);
    }
    return a + (b - a) * u;
  }

  /** start one now (size 0..1); returns it */
  start(size, lead = 1.2) {
    const e = { size: clamp(size), t: -lead, fired: false, sparks: 0, bombs: 0, seed: this.rng.next() };
    this.active.push(e);
    return e;
  }

  /** advance the schedule and the running eruptions; hooks: { rumble(e), burst(e), tick(e, dt) } */
  update(dt, now, env, hooks) {
    if (this.auto && now >= this.next) {
      const u = hash(this.seed + this.k * 7.31);
      const e = this.start(this.sizeFor(env, u));
      hooks.rumble?.(e);
      this.k++;
      this.next = now + this.interval(env) * (0.55 + 0.9 * hash(this.seed * 0.37 + this.k * 3.17));
    }
    for (let i = 0; i < this.active.length; i++) {
      const e = this.active[i];
      e.t += dt;
      if (!e.fired && e.t >= 0) {
        e.fired = true;
        hooks.burst?.(e);
      }
      if (e.fired) hooks.tick?.(e, dt);
      if (e.t > 4 + 3 * e.size) this.active.splice(i--, 1);
    }
    // the lightning's beat: the Fire blizzard every 3 to 9 s, Rumbling every 20 to 45 s
    const storm = env.weights.storm;
    const rumble = env.seasonWeight(2);
    if (storm > 0.55 || rumble > 0.6) {
      if (now >= this.nextBolt) {
        this.bolts++;
        const u = hash(this.seed * 1.7 + this.bolts * 5.13);
        this.nextBolt = now + (storm > 0.55 ? 3 + 6 * u : 20 + 25 * u);
        hooks.bolt?.();
      }
    } else if (this.nextBolt < now + 2) this.nextBolt = now + 2;
  }
}
