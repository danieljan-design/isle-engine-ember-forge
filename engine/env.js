import * as THREE from 'three';
import { hexToLinear, defineRamp, rampHex, rampTones, hasRamp, SEASONS } from './palette.js';
import { U, setForgeLava } from './material.js';
import { CameraRig } from './camera.js';
import { CRYPT_U, FORGE_U, installCryptComposite, uninstallCryptComposite, installMountainComposite, uninstallMountainComposite, installForgeComposite, uninstallForgeComposite } from './shaders.js';

// Time of day, weather and season. Everything eases, so switching from day to rain to night or from
// summer to winter blends over a few seconds instead of popping.

export const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];
// (Nov 15, world three) weathers only the mountain profile takes: 'whiteout', the Snow Monastery's "Heavy blizzard" (a
// storm-dark day, a far stronger blizzard). setWeather refuses them on the island and in the crypt, so Homestead and
// the Crypt keep their six; their weights stay 0 there, which leaves every mixed number exactly as it was.
export const MOUNTAIN_WEATHERS = ['whiteout'];
const ALL_WEATHERS = [...WEATHERS, ...MOUNTAIN_WEATHERS];
export const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'];

const lin = (hex) => new THREE.Vector3(...hexToLinear(hex));
const mul = (hex, k) => lin(hex).multiplyScalar(k);
const srgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

// Keyframes by hour. Tints multiply the ramp colours (1 = as painted). Sky colours are linear.
// toe: the sRGB colour the composite lifts the island's blacks towards (teal by night); knee: luminance where the
// composite's soft shoulder starts easing the whites; ink: outline strength (lighter at night, like the references).
// Dawn and dusk keep their greens: the hour shows in the light's height and shadow length, the tints stay within
// about 10% of the day's. Night is moonlit slate-teal, flat (shade about 0.85 of the lit side) and lifted.
const keyTable = (list) => list.map((k) => ({ ...k, sun: new THREE.Vector3(...k.sun), shade: new THREE.Vector3(...k.shade), top: lin(k.top), mid: lin(k.mid), bot: lin(k.bot), fog: lin(k.fog), grade: new THREE.Vector3(...k.grade), toe: srgb(k.toe) }));
const KEYS = [
  { h: 0.0, sun: [0.36, 0.53, 0.55], shade: [0.31, 0.45, 0.49], sunAmt: 0.36, sky: 0.74, top: '#070b1c', mid: '#0f1836', bot: '#1d2450', fog: '#14222e', stars: 1, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.93, toe: '#0f1e1e', knee: 0.6, ink: 0.55 },
  { h: 4.6, sun: [0.36, 0.53, 0.55], shade: [0.31, 0.45, 0.49], sunAmt: 0.36, sky: 0.74, top: '#070b1c', mid: '#0f1836', bot: '#1d2450', fog: '#14222e', stars: 1, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.93, toe: '#0f1e1e', knee: 0.6, ink: 0.55 },
  { h: 5.6, sun: [0.84, 0.76, 0.72], shade: [0.54, 0.58, 0.7], sunAmt: 0.62, sky: 0.82, top: '#2a3571', mid: '#a46f8f', bot: '#f0b48c', fog: '#8f8a98', stars: 0.25, lamps: 0.7, grade: [1.01, 0.99, 0.99], sat: 0.95, toe: '#11201d', knee: 0.55, ink: 0.75 },
  { h: 6.6, sun: [1.12, 0.98, 0.84], shade: [0.74, 0.78, 0.92], sunAmt: 0.9, sky: 0.94, top: '#4d72b8', mid: '#e5a98f', bot: '#ffd7a8', fog: '#cdbdb0', stars: 0, lamps: 0.15, grade: [1.01, 1.0, 0.99], sat: 1.04, toe: '#11201a', knee: 0.5, ink: 0.95 },
  { h: 8.5, sun: [1.08, 1.0, 0.9], shade: [0.82, 0.88, 1.02], sunAmt: 1, sky: 1, top: '#5f95d8', mid: '#a9cbeb', bot: '#e6eef3', fog: '#c6d6e6', stars: 0, lamps: 0, grade: [1.0, 1.0, 1.0], sat: 1.08, toe: '#11201a', knee: 0.5, ink: 1 },
  { h: 12.5, sun: [1.04, 1.01, 0.95], shade: [0.84, 0.9, 1.04], sunAmt: 1, sky: 1, top: '#4f8ad6', mid: '#9ac3ec', bot: '#dceaf4', fog: '#c0d4e8', stars: 0, lamps: 0, grade: [1.0, 1.0, 1.0], sat: 1.08, toe: '#11201a', knee: 0.5, ink: 1 },
  { h: 16.0, sun: [1.1, 1.0, 0.86], shade: [0.82, 0.86, 1.02], sunAmt: 1, sky: 1, top: '#5288d2', mid: '#a6c4e6', bot: '#efe6dc', fog: '#cfd3dc', stars: 0, lamps: 0, grade: [1.01, 1.0, 0.99], sat: 1.08, toe: '#11201a', knee: 0.5, ink: 1 },
  { h: 18.0, sun: [1.15, 1.0, 0.82], shade: [0.8, 0.84, 1.0], sunAmt: 0.95, sky: 0.98, top: '#4a63ad', mid: '#dc9c98', bot: '#ffc887', fog: '#d6b4a2', stars: 0, lamps: 0.25, grade: [1.01, 1.0, 0.98], sat: 1.06, toe: '#11201a', knee: 0.5, ink: 0.95 },
  { h: 19.3, sun: [1.04, 0.88, 0.76], shade: [0.68, 0.72, 0.86], sunAmt: 0.8, sky: 0.92, top: '#232d66', mid: '#7a4f86', bot: '#e18470', fog: '#86758a', stars: 0.2, lamps: 0.8, grade: [1.0, 0.99, 0.99], sat: 0.98, toe: '#11201d', knee: 0.55, ink: 0.8 },
  { h: 20.4, sun: [0.41, 0.54, 0.58], shade: [0.33, 0.46, 0.51], sunAmt: 0.4, sky: 0.75, top: '#0c1330', mid: '#1c2350', bot: '#38356a', fog: '#18232f', stars: 0.85, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.92, toe: '#0f1e1e', knee: 0.6, ink: 0.6 },
  { h: 24.0, sun: [0.36, 0.53, 0.55], shade: [0.31, 0.45, 0.49], sunAmt: 0.36, sky: 0.74, top: '#070b1c', mid: '#0f1836', bot: '#1d2450', fog: '#14222e', stars: 1, lamps: 1, grade: [0.98, 1.0, 1.01], sat: 0.93, toe: '#0f1e1e', knee: 0.6, ink: 0.55 },
];
const KEYS_T = keyTable(KEYS);

// What each weather does (blended by weight). Overcast light is diffuse rather than dim: the sun term stays at
// half or more, the shade side moves towards the lit side (see apply), and `dark` carries the dimming.
// veil: a flat share of the fog colour over everything (fog weather veils the trees as well as the ground).
// veilN: the veil at night (round F). Rain and storm keep half of theirs: over a moonlit night the dark fog colour
// pressed everything into one flat sheet (rain night edge 0.31 -> 0.33, storm night 0.28 -> 0.31, against clear
// nights at 0.31-0.39); fog and snow keep their full veil, it is what makes them read as fog and snow.
// mist: the height mist (composite). Round F cut it (fog 0.22 -> 0.1, rain and storm 0.05 -> 0.02, snow 0.12 -> 0.06):
// it drew a flat fog level with a contour edge over every hollow; the veil, the distance fog and the sky module's
// mist banks carry the weather, and on the island the composite keeps the mist to a thin, capped share.
const W = {
  clear: { sun: 1, sky: 1, cloud: 0.18, wet: 0, rain: 0, snowFall: 0, fog: 0.04, mist: 0.0, veil: 0, veilN: 0, wind: 0.32, grey: 0, dark: 1 },
  cloudy: { sun: 0.78, sky: 1.0, cloud: 0.62, wet: 0, rain: 0, snowFall: 0, fog: 0.1, mist: 0.05, veil: 0, veilN: 0, wind: 0.5, grey: 0.25, dark: 0.92 },
  rain: { sun: 0.52, sky: 1.06, cloud: 0.2, wet: 1, rain: 1, snowFall: 0, fog: 0.2, mist: 0.02, veil: 0.08, veilN: 0.04, wind: 0.65, grey: 0.55, dark: 0.8 },
  storm: { sun: 0.42, sky: 1.04, cloud: 0.2, wet: 1, rain: 1.4, snowFall: 0, fog: 0.26, mist: 0.02, veil: 0.1, veilN: 0.05, wind: 1.0, grey: 0.7, dark: 0.66 },
  fog: { sun: 0.55, sky: 1.0, cloud: 0.0, wet: 0.25, rain: 0, snowFall: 0, fog: 0.5, mist: 0.1, veil: 0.15, veilN: 0.15, wind: 0.12, grey: 0.45, dark: 0.92 },
  snow: { sun: 0.55, sky: 1.0, cloud: 0.3, wet: 0, rain: 0, snowFall: 1, fog: 0.22, mist: 0.06, veil: 0.06, veilN: 0.06, wind: 0.42, grey: 0.4, dark: 0.92 },
  // the mountain's heavy blizzard (MOUNTAIN_WEATHERS): the storm's numbers pushed on, a weak sun, a dark sky, a gale.
  // The mountain profile (applyMountain) turns its light a deep blue-grey and lights the lamps; the monastery's sky
  // module draws its whiteout, gust fronts and snow
  whiteout: { sun: 0.3, sky: 0.9, cloud: 0.1, wet: 1, rain: 1.4, snowFall: 0, fog: 0.4, mist: 0.02, veil: 0.12, veilN: 0.06, wind: 1.55, grey: 0.9, dark: 0.46 },
};

// How a grey weather lands on the island at night (round F): its dimming (`dark`), its cut of the key light (`sun`)
// and its greying of the light, the picture's saturation and the outlines (`grey`) come in at these shares of their
// day strength, and the shade side moves towards the lit side only `diffuse` as much as by day, so a rainy night
// keeps a clear night's moonlit modelling (shade about 0.85 of the lit side) instead of one flat dark sheet (rain at
// night: edge 0.279 -> 0.31, and 0.33 with W.veilN). The sky, stars, moon and fog colour keep the full weather. All 1 gives back the day
// rules at night. grey stays 1: at 0.5 the cloudy night board's saturation moved away from ref1's (0.39 -> 0.40
// against 0.37) for no gain in texture.
export const NIGHT_WEATHER = { dark: 0.5, sun: 0.5, grey: 1, diffuse: 0 };

// The key light (see docs/ARCHITECTURE.md, "Light and image"). It is camera-relative: its ground direction sits
// between screen-left and screen-up (`side` degrees up from screen-left), so the light always comes from the
// upper left of the screen and cast shadows fall to the lower right, whichever way the camera faces. The hour sets
// only the height: low and long at dawn and dusk, `sunPeak` at noon; the moon takes over around 20 h and 5 h
// with no jump in direction.
export const LIGHT = {
  sunPeak: 55, // degrees above the ground at noon
  sunLow: 6, // floor at sunrise and sunset
  side: [10, 24], // degrees from screen-left towards screen-up: low sun, high sun (ref1 morning measures about 18)
  moonEl: [24, 42], // the moon's height: rising and setting, at its highest
  moonSide: 26,
};

const smooth = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const _ax = { lx: -1, lz: 0, fx: 0, fz: -1 };

export class Env {
  constructor() {
    this.hour = 16.0;
    this.running = false; // let the day run
    this.dayMinutes = 20; // one full day in real minutes when running
    this.season = 1; // goal season 0..3
    this.seasonValue = 1; // eased, continuous
    this.weather = 'clear';
    this.weights = Object.fromEntries(ALL_WEATHERS.map((w) => [w, w === 'clear' ? 1 : 0]));
    this.snowCover = 0; // builds up while it snows, melts after
    this.night = 0; // 0 day .. 1 night by the clock (apply() writes it and U.uNight)
    this.wetness = 0;
    this.flash = 0;
    this.nextBolt = 6;
    this.time = 0;
    this.wind = new THREE.Vector2(0.8, 0.55).normalize();
    this.windStrength = 0.32;
    this.listeners = new Set();
    this.sunDir = new THREE.Vector3();
    this.moonScreen = new THREE.Vector2(0.18, 0.84); // upper left, where the moonlight comes from
    this.view = null; // a CameraRig the light follows (default: the active rig)
    this.post = {};
    // true when a scene module drives U.uCloudOffset (the cloud-shadow drift); apply() then leaves it alone
    this.cloudOffsetOwned = false;
    // goHour() time-lapse in progress: { from, to, d, t, dur } (d = signed hours to go), else null
    this.hourTween = null;
    // environment profile: 'island' (the default; Homestead) or 'crypt' (setProfile; env.crypt holds its tunables)
    this.profile = 'island';
    this.crypt = null;
    // the mountain profile (world three, the Snow Monastery; setProfile('mountain')): null on the island and in the crypt
    this.mountain = null;
    this._airW = { still: 1, grey: 0, drip: 0, rumble: 0, mist: 0, frost: 0 };
    this._yearW = { spring: 0, summer: 1, autumn: 0, winter: 0 };
  }

  /**
   * Switch the environment profile: 'island' (the default, Homestead) or 'crypt' (world two, Crypt; see the crypt
   * profile at the end of this file and docs/ARCHITECTURE.md "Crypt environment, volumes and clear water").
   * opts.engine is the IsleEngine the crypt composite goes on (default: the running app's); any other opts override
   * the crypt's tunables (CRYPT_DEFAULTS). Returns env.crypt (null for the island).
   */
  setProfile(name = 'island', opts = {}) {
    const engine = opts.engine ?? globalThis.__app?.engine ?? null;
    // (leaving the forge: its composite, heat passes and ash cover come off first)
    if (name !== 'forge' && this.forge) {
      this.forge = null;
      forgeAsh(false);
      setForgeLava(false);
      U.uLampLook.value.set(0, 0, 2.625, 1.35);
      U.uLitGain.value.set(1, 1);
      U.uLampTone.value = 2.4;
      U.uLampWarmC.value.set(0.95, 0.68, 0.34);
      uninstallForgeComposite(engine);
    }
    if (name === 'forge') {
      // world four (Ember Forge): the mountain profile's rules (one wind, the mountain composite's parts) plus the
      // forge's hours, weathers, mood, lava heat, ash cover and the forge composite (heat shimmer, stepped lights)
      this.crypt = null;
      uninstallCryptComposite(engine);
      const { engine: _e, ...fo } = opts;
      this.forge = makeForge(fo);
      const F = this.forge;
      this.mountain = makeMountain({ lightning: false, sleet: true, rainK: 0, wetK: 0, windDir: F.windDir, windSwing: F.windSwing });
      this.profile = 'forge';
      forgeAsh(true, F.ash);
      setForgeLava(true);
      if (!installForgeComposite(engine)) console.warn('[env] forge profile: no engine to put the forge composite on (pass { engine })');
    } else if (name === 'crypt') {
      this.mountain = null;
      uninstallMountainComposite(engine);
      this.crypt = makeCrypt(opts);
      this.profile = 'crypt';
      if (!installCryptComposite(engine)) console.warn('[env] crypt profile: no engine to put the crypt composite on (pass { engine })');
    } else if (name === 'mountain') {
      // world three (the Snow Monastery): the island's sun, moon, weather and snow, plus the mountain's rules
      // (MOUNTAIN_DEFAULTS, end of this file) and the mountain composite (aurora, alpenglow, cloud layer, gusts)
      this.crypt = null;
      uninstallCryptComposite(engine);
      this.mountain = makeMountain(opts);
      this.profile = 'mountain';
      if (!installMountainComposite(engine)) console.warn('[env] mountain profile: no engine to put the mountain composite on (pass { engine })');
    } else {
      this.crypt = null;
      this.mountain = null;
      this.profile = 'island';
      uninstallCryptComposite(engine);
      uninstallMountainComposite(engine);
    }
    // a mountain-only weather (the heavy blizzard) left behind becomes the plain storm off the mountain (and in the
    // forge, which keeps the six)
    if ((!this.mountain || this.forge) && MOUNTAIN_WEATHERS.includes(this.weather)) {
      this.weather = 'storm';
      for (const w of MOUNTAIN_WEATHERS) {
        this.weights.storm += this.weights[w];
        this.weights[w] = 0;
      }
    }
    this.emit('profile', this.profile);
    return this.crypt;
  }

  /**
   * Where the key light through a point lands: from (x, top, z) along the light down to the height `floor`. Fills and
   * returns `out` ({ x, y, z }). The crypt's shafts: a hole at (x, top, z) lights the floor here (it moves when the
   * camera turns, as the key light is camera-relative).
   */
  keyLand(x, top, z, floor, out = new THREE.Vector3()) {
    const d = this.sunDir;
    const k = d.y > 1e-3 ? (top - floor) / d.y : 0;
    out.x = x - d.x * k;
    out.y = floor;
    out.z = z - d.z * k;
    return out;
  }

  /** The air (the crypt's names for the weathers) as eased weights 0..1: { still, grey, drip, rumble, mist, frost }. */
  get air() {
    const a = this._airW;
    const w = this.weights;
    a.still = w.clear;
    a.grey = w.cloudy;
    a.drip = w.rain;
    a.rumble = w.storm;
    a.mist = w.fog;
    a.frost = w.snow;
    return a;
  }
  /** The year above (the seasons) as weights 0..1: { spring, summer, autumn, winter }. */
  get year() {
    const y = this._yearW;
    y.spring = this.seasonWeight(0);
    y.summer = this.seasonWeight(1);
    y.autumn = this.seasonWeight(2);
    y.winter = this.seasonWeight(3);
    return y;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(type, data) {
    for (const f of this.listeners) f(type, data);
  }

  /** jump the clock to hour h (cancels a goHour time-lapse) */
  setHour(h) {
    this.hourTween = null;
    this._setHour(h);
  }
  _setHour(h) {
    this.hour = ((h % 24) + 24) % 24;
  }
  /**
   * Ease the clock to `hour` over `seconds` (a calm time-lapse), the short way round the clock;
   * advanced by update(). A later setHour() or goHour() cancels it. Without seconds it takes
   * 1.2 s plus 0.2 s per hour to go, at most 3.2 s.
   */
  goHour(hour, seconds) {
    if (!Number.isFinite(hour)) return;
    const to = ((hour % 24) + 24) % 24;
    let d = (((to - this.hour) % 24) + 24) % 24;
    if (d > 12) d -= 24;
    const dur = seconds ?? Math.min(3.2, 1.2 + Math.abs(d) * 0.2);
    if (!(dur > 0) || Math.abs(d) < 1e-4) {
      this.setHour(to);
      return;
    }
    this.hourTween = { from: this.hour, to, d, t: 0, dur };
  }
  /** the hour the clock is heading for: the end of a goHour time-lapse, else the hour now */
  get hourGoal() {
    return this.hourTween ? this.hourTween.to : this.hour;
  }
  setWeather(w) {
    // (the mountain's own weathers only with the mountain profile on: the island and the crypt never take them)
    if (!WEATHERS.includes(w) && !(this.mountain && !this.forge && MOUNTAIN_WEATHERS.includes(w))) return;
    // winter rain falls as snow (the mountain keeps it: its rain is sleet, a wet snow of its own)
    if (w === 'rain' && Math.round(this.seasonValue) % 4 === 3 && !this.mountain?.sleet) w = 'snow';
    this.weather = w;
    this.emit('weather', w);
  }
  setSeason(s, instant = false) {
    this.season = ((s % 4) + 4) % 4;
    if (instant) this.seasonValue = this.season;
    this.emit('season', this.season);
  }
  /** jump everything to its goal (no easing): for stills and exports */
  settle() {
    if (this.hourTween) this.setHour(this.hourTween.to);
    for (const w of ALL_WEATHERS) this.weights[w] = w === this.weather ? 1 : 0;
    this.seasonValue = this.season;
    const winter = this.season === 3;
    this.snowCover = winter ? 1 : this.weather === 'snow' ? 0.9 : 0;
    this.wetness = this.weather === 'rain' || this.weather === 'storm' || this.weather === 'whiteout' ? 1 : 0;
    if (this.crypt) this.crypt.nightSight = this.crypt.nightSightGoal;
    if (this.forge) settleForge(this);
  }

  get seasonIndex() {
    return Math.round(this.seasonValue) % 4;
  }
  get isNight() {
    return this.hour < 5.8 || this.hour > 19.8;
  }

  update(dt) {
    this.time += dt;
    const tw = this.hourTween;
    if (tw) {
      // a goHour time-lapse drives the clock (smoothstep ease); the running day carries on after it
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      if (k >= 1) this.setHour(tw.to);
      else this._setHour(tw.from + tw.d * k * k * (3 - 2 * k));
    } else if (this.running) this._setHour(this.hour + (dt * 24) / (this.dayMinutes * 60));
    // weather weights ease
    const kw = 1 - Math.exp(-dt / 2.2);
    for (const w of ALL_WEATHERS) this.weights[w] += ((w === this.weather ? 1 : 0) - this.weights[w]) * kw;
    // season eases forward (always the short way round the year)
    let ds = ((this.season - this.seasonValue + 6) % 4) - 2;
    if (Math.abs(ds) > 1e-3) {
      const step = Math.sign(ds) * Math.min(Math.abs(ds), dt / 3.5);
      this.seasonValue = (this.seasonValue + step + 4) % 4;
    } else this.seasonValue = this.season;

    const mix = this.mixWeather();
    const winter = this.seasonWeight(3);
    const snowGoal = Math.max(winter * 0.95, mix.snowFall > 0.3 ? 0.95 : 0);
    const rate = snowGoal > this.snowCover ? dt / 25 : dt / 12;
    this.snowCover += Math.sign(snowGoal - this.snowCover) * Math.min(Math.abs(snowGoal - this.snowCover), rate);
    const wetGoal = Math.min(1, mix.wet);
    this.wetness += (wetGoal - this.wetness) * (1 - Math.exp(-dt / (wetGoal > this.wetness ? 6 : 20)));

    // lightning
    this.flash = Math.max(0, this.flash - dt * 3.5);
    if (this.weights.storm > 0.6 && !(this.mountain && !this.mountain.lightning)) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.flash = 1;
        this.nextBolt = 5 + Math.random() * 9;
        this.emit('lightning', 1);
      }
    }
    this.windStrength = mix.wind;
    this.wind.set(Math.cos(this.time * 0.013) * 0.8 + 0.2, Math.sin(this.time * 0.011) * 0.6 + 0.5).normalize();
    if (this.crypt) updateCrypt(this, dt);
    if (this.mountain) updateMountain(this, dt);
    if (this.forge) updateForge(this, dt);
  }

  /** 0..1 weight of a season in the current blend */
  seasonWeight(s) {
    const d = Math.abs(((this.seasonValue - s + 6) % 4) - 2);
    return Math.max(0, 1 - d);
  }

  mixWeather() {
    const out = {};
    // (the forge profile has its own weathers' numbers: Smoke, Ember rain, Ash fall, Steam, the Fire blizzard)
    const T = this.forge ? FORGE_W : W;
    for (const k of Object.keys(W.clear)) {
      out[k] = 0;
      // (the mountain's weathers come last: on the island and in the crypt their weight is 0, so the sums are exact)
      for (const w of ALL_WEATHERS) out[k] += T[w][k] * this.weights[w];
    }
    return out;
  }

  /**
   * The storm, 0..1 eased: the blizzard's weight plus the heavy blizzard's (the mountain's 'whiteout'), so whatever
   * reacts to the storm reacts to both. On the island and in the crypt it is the storm's weight.
   */
  get stormy() {
    return Math.min(1, this.weights.storm + (this.weights.whiteout || 0));
  }
  /** The heavy blizzard's share, 0..1 eased (the mountain's 'whiteout'; 0 everywhere else): for what reacts more in it. */
  get heavy() {
    return this.weights.whiteout || 0;
  }

  keyAt(h) {
    // (the forge profile has its own hours: ash haze, a blood-orange dusk, near-black nights)
    const KT = this.forge ? FORGE_KEYS_T : KEYS_T;
    let i = 0;
    while (i < KT.length - 2 && KT[i + 1].h <= h) i++;
    const a = KT[i];
    const b = KT[i + 1];
    const t = THREE.MathUtils.clamp((h - a.h) / (b.h - a.h), 0, 1);
    const s = t * t * (3 - 2 * t);
    const L = (x, y) => x + (y - x) * s;
    const V = (x, y) => x.clone().lerp(y, s);
    return {
      sun: V(a.sun, b.sun), shade: V(a.shade, b.shade), sunAmt: L(a.sunAmt, b.sunAmt), sky: L(a.sky, b.sky),
      top: V(a.top, b.top), mid: V(a.mid, b.mid), bot: V(a.bot, b.bot), fog: V(a.fog, b.fog),
      stars: L(a.stars, b.stars), lamps: L(a.lamps, b.lamps), grade: V(a.grade, b.grade), sat: L(a.sat, b.sat),
      toe: V(a.toe, b.toe), knee: L(a.knee, b.knee), ink: L(a.ink, b.ink),
      // (the forge's hours: the key light's gain on the land's materials, U.uLitGain; 1 where a key has none)
      gain: L(a.gain ?? 1, b.gain ?? 1),
    };
  }

  /** The camera azimuth the light follows: env.view (a CameraRig) if set, else the active rig, else 45. */
  get viewAzimuth() {
    const r = this.view || CameraRig.active;
    return r ? r.azimuth : 45;
  }

  /**
   * Direction towards the key light (the sun by day, the moon by night) for hour h, seen from a camera at
   * azimuth az (degrees, default the active rig's). Camera-relative: always from the upper left of the screen.
   * Fills `out` when given (no allocation).
   */
  lightDir(h, az = this.viewAzimuth, out = new THREE.Vector3()) {
    if (this.crypt) return cryptLightDir(this.crypt, az, out);
    const DEG = Math.PI / 180;
    const td = THREE.MathUtils.clamp((h - 5.2) / 15.0, 0, 1); // 0 sunrise .. 1 sunset
    const hh = h < 12 ? h + 24 : h;
    const tn = THREE.MathUtils.clamp((hh - 20.2) / 9.0, 0, 1); // 0 moonrise .. 1 moonset
    const arc = Math.sin(td * Math.PI);
    // (the forge holds its sun higher at dawn and dusk, FORGE_DEFAULTS.sunLow: the town lies in a crater)
    const elSun = Math.max(this.forge ? this.forge.sunLow : LIGHT.sunLow, arc * LIGHT.sunPeak);
    const sideSun = LIGHT.side[0] + (LIGHT.side[1] - LIGHT.side[0]) * arc;
    const elMoon = LIGHT.moonEl[0] + (LIGHT.moonEl[1] - LIGHT.moonEl[0]) * Math.sin(tn * Math.PI);
    // the moon takes over around sunset and sunrise; both share the screen side, so only the height eases
    const wm = Math.max(smooth(19.9, 20.5, h), 1 - smooth(4.9, 5.5, h));
    const el = (elSun + (elMoon - elSun) * wm) * DEG;
    const side = (sideSun + (LIGHT.moonSide - sideSun) * wm) * DEG;
    const a = CameraRig.screenAxes(az, _ax);
    const hx = a.lx * Math.cos(side) + a.fx * Math.sin(side);
    const hz = a.lz * Math.cos(side) + a.fz * Math.sin(side);
    return out.set(hx * Math.cos(el), Math.sin(el), hz * Math.cos(el)).normalize();
  }

  /** Write the shared material uniforms and the composite settings. */
  apply(post) {
    if (this.crypt) return applyCrypt(this, post);
    const k = this.keyAt(this.hour);
    const m = this.mixWeather();
    this.lightDir(this.hour, this.viewAzimuth, this.sunDir);
    U.uSunDir.value.copy(this.sunDir);
    // night by the clock (0 day .. 1 night, the sky and water modules' curve): a stormy afternoon is not night
    const h = this.hour;
    const night = THREE.MathUtils.clamp(1 - smooth(4.9, 6.4, h) + smooth(19.0, 20.5, h), 0, 1);
    this.night = night;
    U.uNight.value = night;
    const grey = m.grey;
    // a weather effect of size x by day comes in at `share` of it at night (NIGHT_WEATHER)
    const atNight = (x, share) => x * (1 - night + share * night);
    const dark = 1 - atNight(1 - m.dark, NIGHT_WEATHER.dark);
    const greyL = atNight(grey, NIGHT_WEATHER.grey); // the weather's greying of the island's light and colour
    const greyV = (v) => {
      const l = (v.x + v.y + v.z) / 3;
      return v.clone().lerp(new THREE.Vector3(l, l, l * 1.04), greyL).multiplyScalar(dark);
    };
    // overcast light is diffuse: the shade side comes up towards the lit side as the sky greys (by day; at night the
    // shade keeps its ratio to the moonlit side)
    const shade = k.shade.clone().lerp(k.sun.clone().multiplyScalar(0.9), atNight(Math.min(1, grey * 0.8), NIGHT_WEATHER.diffuse));
    U.uSunTint.value.copy(greyV(k.sun));
    U.uShadeTint.value.copy(greyV(shade));
    U.uSunAmt.value = k.sunAmt * (1 - atNight(1 - m.sun, NIGHT_WEATHER.sun));
    U.uSkyAmt.value = k.sky * m.sky;
    U.uLitGain.value.set(k.gain, 1);
    U.uLamps.value = Math.max(k.lamps, Math.min(0.6, (m.grey - 0.3) * 1.2));
    U.uSnow.value = this.snowCover;
    U.uWet.value = this.wetness;
    U.uRain.value = Math.min(1, m.rain);
    U.uWeatherDark.value = dark;
    U.uWeatherGrey.value = m.grey;
    U.uCloudShadow.value = m.cloud * Math.min(1, k.sunAmt * 1.2);
    U.uWind.value.set(this.wind.x, this.wind.y, this.windStrength, this.time);
    if (!this.cloudOffsetOwned) U.uCloudOffset.value.set(this.time * 0.011 * this.wind.x, this.time * 0.011 * this.wind.y);
    U.uSeason.value = this.seasonValue;

    const skyGrey = (v) => v.clone().lerp(new THREE.Vector3(1, 1, 1).multiplyScalar((v.x + v.y + v.z) / 3 * 1.05), grey * 0.85).multiplyScalar(0.55 + 0.45 * m.dark);
    post.skyTop = skyGrey(k.top);
    post.skyMid = skyGrey(k.mid);
    post.skyBottom = skyGrey(k.bot);
    post.stars = k.stars * (1 - Math.min(1, grey * 1.3));
    post.fogColor = skyGrey(k.fog).multiplyScalar(1 - 0.22 * grey); // overcast air is a darker grey, not a pale wash
    post.fog = m.fog;
    // height mist: the weather's (W.mist) plus a thin dawn term, a quarter of round D's 0.18 (round E cut it in sky.js,
    // round F moved the cut here): the sky module's mist banks carry the dawn mist, patchy, over open ground and water
    post.mist = m.mist + (h > 4.8 && h < 8.2 ? 0.045 * Math.sin(((h - 4.8) / 3.4) * Math.PI) : 0);
    post.grade = k.grade;
    post.saturation = k.sat * (1 - greyL * 0.18);
    post.flash = this.flash * this.weights.storm;
    post.moon = this.hour < 5.4 || this.hour > 19.6 ? Math.min(1, Math.min(Math.abs(this.hour - 5.4), Math.abs(this.hour - 19.6)) * 2) * (1 - grey) : 0;
    post.lamps = U.uLamps.value;
    // light and image (composite): a flat fog veil (W.veilN at night), the black lift colour, the whites' knee,
    // outline strength, and the moon disc on the same side of the screen as the moonlight
    post.veil = m.veil + (m.veilN - m.veil) * night;
    post.toe = k.toe;
    // snow lies: a higher knee so snowfields aren't grey. Autumn days are high-key like ref3's pale straw meadow
    // (round D: the autumn-sheep board's p90 0.651 -> 0.681 against 0.697, mean 0.500 -> 0.515 against 0.521), so
    // their knee sits 0.06 higher by day; nights and the other seasons keep theirs
    const dayK = THREE.MathUtils.clamp((k.sunAmt - 0.5) / 0.4, 0, 1);
    post.knee = k.knee + 0.06 * this.snowCover + 0.06 * this.seasonWeight(2) * dayK;
    post.ink = k.ink * (1 - 0.25 * greyL);
    post.moonPos = this.moonScreen;
    if (this.mountain) applyMountain(this, post);
    if (this.forge) applyForge(this, post, k);
    this.post = post;
    return post;
  }
}

// ---- the forge profile ----------------------------------------------------------------------------------------------
// World four (Ember Forge, docs/forge/DESIGN.md section 6; docs/forge/sky.md; docs/forge/notes/engine-ready.md). The
// mountain profile's rules (one prevailing wind, no env bolts, no rain rings or wet stone) plus the forge's own: its
// hours (FORGE_KEYS: a warm ash haze by day, smoky warm mornings, a blood-orange and violet dusk, near-black nights
// that the lava and the town light), its weathers' numbers (FORGE_W: Smoke, Ember rain, Ash fall, Steam, the Fire
// blizzard), the season slot as the volcano's mood (FORGE_MOOD_NAMES), the lava heat (U.uLavaHeat, U.uLavaPulse), the
// ash cover (the snow cover with the core snow ramp recoloured to ash), the Fire blizzard's red light and lit lamps,
// and the volcanic lightning's flash (the sky module strikes it on its own seeded schedule). env.setProfile('forge')
// turns it on; env.forge holds the tunables and the live values.

/** The weathers' names in the forge (env's ids stay). */
export const FORGE_WEATHER_NAMES = { clear: 'Clear', cloudy: 'Smoke', rain: 'Ember rain', snow: 'Ash fall', fog: 'Steam', storm: 'Fire blizzard' };
/** The season slot is the volcano's mood: 0 spring Stirring (the default), 1 summer Awake, 2 autumn Rumbling, 3 winter Asleep. */
export const FORGE_MOOD_NAMES = ['Stirring', 'Awake', 'Rumbling', 'Asleep'];

// the forge's hours (same fields as KEYS). Light stays warm: the haze is ash and smoke lit by the sun and the lava
// (look round 1: S6, the day's key about 10% warmer in red with lit faces two tones over the shade; S3, a cool moonlit
// top light at night, lit tops two to three tones over the shade, and a lower toe so the shade keeps its own tones;
// look round 2, R2-S1: the moon about 30% brighter and more silver than violet, so the Lowlands' open ash and glass
// separate into lit tops, grain and shade instead of one flat violet: the Flats at night edge 0.26 to 0.30 and more,
// p90 0.21 to 0.23 and more; the square p90 0.22 to 0.24)
const FORGE_KEYS = [
  { h: 0.0, sun: [0.9, 1.14, 1.74], shade: [0.26, 0.32, 0.54], sunAmt: 0.86, sky: 0.95, gain: 0.92, top: '#0f1226', mid: '#191e36', bot: '#30202a', fog: '#1a1620', stars: 0.4, lamps: 1, grade: [1.0, 1.0, 1.0], sat: 0.98, toe: '#12131f', knee: 0.6, ink: 0.55 },
  { h: 4.6, sun: [0.9, 1.14, 1.74], shade: [0.26, 0.32, 0.54], sunAmt: 0.86, sky: 0.95, gain: 0.92, top: '#0f1226', mid: '#191e36', bot: '#30202a', fog: '#1a1620', stars: 0.4, lamps: 1, grade: [1.0, 1.0, 1.0], sat: 0.98, toe: '#12131f', knee: 0.6, ink: 0.55 },
  { h: 5.6, sun: [1.2, 0.8, 0.62], shade: [0.48, 0.46, 0.78], sunAmt: 0.7, sky: 0.9, gain: 1.2, top: '#251a32', mid: '#6e3f4c', bot: '#c67a54', fog: '#664a4c', stars: 0.12, lamps: 0.75, grade: [1.02, 0.99, 0.98], sat: 1.0, toe: '#18121a', knee: 0.6, ink: 0.75 },
  { h: 6.6, sun: [1.6, 1.12, 0.64], shade: [0.6, 0.6, 1.0], sunAmt: 1.0, sky: 0.98, gain: 1.45, top: '#4a4660', mid: '#9a7f78', bot: '#dfb088', fog: '#a08878', stars: 0, lamps: 0.2, grade: [1.02, 1.0, 0.98], sat: 1.06, toe: '#171218', knee: 0.66, ink: 0.95 },
  { h: 8.5, sun: [1.76, 1.44, 1.0], shade: [0.66, 0.72, 1.15], sunAmt: 1.12, sky: 1.02, gain: 1.5, top: '#5c6480', mid: '#a09a9c', bot: '#d9c4a6', fog: '#ac9c8c', stars: 0, lamps: 0, grade: [1.01, 1.0, 0.99], sat: 1.08, toe: '#161218', knee: 0.76, ink: 1 },
  { h: 12.5, sun: [1.88, 1.59, 1.09], shade: [0.68, 0.76, 1.2], sunAmt: 1.15, sky: 1.05, gain: 1.6, top: '#5b6784', mid: '#a9a6a8', bot: '#e3cfae', fog: '#b3a595', stars: 0, lamps: 0, grade: [1.0, 1.0, 1.0], sat: 1.08, toe: '#161218', knee: 0.82, ink: 1 },
  { h: 16.0, sun: [1.94, 1.53, 0.94], shade: [0.66, 0.72, 1.2], sunAmt: 1.15, sky: 1.05, gain: 1.6, top: '#56587a', mid: '#a8928c', bot: '#e0bc94', fog: '#b09884', stars: 0, lamps: 0, grade: [1.01, 1.0, 0.98], sat: 1.1, toe: '#161218', knee: 0.8, ink: 1 },
  { h: 18.0, sun: [1.9, 1.38, 0.54], shade: [0.6, 0.62, 1.15], sunAmt: 1.1, sky: 0.96, gain: 1.62, top: '#45355c', mid: '#ad6257', bot: '#ee9256', fog: '#a26e62', stars: 0, lamps: 0.3, grade: [1.02, 0.99, 0.97], sat: 1.1, toe: '#181218', knee: 0.72, ink: 0.95 },
  { h: 19.3, sun: [1.6, 0.64, 0.36], shade: [0.49, 0.46, 0.92], sunAmt: 0.98, sky: 0.9, gain: 1.62, top: '#28173f', mid: '#782a45', bot: '#dc4f2c', fog: '#653544', stars: 0.12, lamps: 0.85, grade: [1.02, 0.98, 0.99], sat: 1.06, toe: '#18121c', knee: 0.6, ink: 0.8 },
  { h: 20.4, sun: [0.86, 1.06, 1.62], shade: [0.27, 0.31, 0.54], sunAmt: 0.82, sky: 0.92, gain: 0.92, top: '#110e20', mid: '#22172a', bot: '#44202a', fog: '#1e1620', stars: 0.3, lamps: 1, grade: [1.0, 1.0, 1.0], sat: 0.98, toe: '#13131f', knee: 0.6, ink: 0.6 },
  { h: 24.0, sun: [0.9, 1.14, 1.74], shade: [0.26, 0.32, 0.54], sunAmt: 0.86, sky: 0.95, gain: 0.92, top: '#0f1226', mid: '#191e36', bot: '#30202a', fog: '#1a1620', stars: 0.4, lamps: 1, grade: [1.0, 1.0, 1.0], sat: 0.98, toe: '#12131f', knee: 0.6, ink: 0.55 },
];
const FORGE_KEYS_T = keyTable(FORGE_KEYS);

// the forge's weathers (same fields as W): none of them wets the stone; Ash fall lays the ash cover (snowFall)
const FORGE_W = {
  clear: { sun: 1, sky: 1, cloud: 0.12, wet: 0, rain: 0, snowFall: 0, fog: 0.06, mist: 0.0, veil: 0, veilN: 0, wind: 0.3, grey: 0.04, dark: 1 },
  // Smoke: a lid of dark smoke, softer light
  // (its drifting shadows are the sky's smoke lid's, in the forge composite: the materials' cloud shadow stays light)
  cloudy: { sun: 0.78, sky: 0.96, cloud: 0.1, wet: 0, rain: 0, snowFall: 0, fog: 0.12, mist: 0.03, veil: 0.02, veilN: 0.02, wind: 0.45, grey: 0.26, dark: 0.88 },
  // Ember rain: gentle, a little smoky
  rain: { sun: 0.76, sky: 0.98, cloud: 0.3, wet: 0, rain: 0, snowFall: 0, fog: 0.12, mist: 0.02, veil: 0.03, veilN: 0.02, wind: 0.34, grey: 0.24, dark: 0.88 },
  // the Fire blizzard: dark and red (applyForge tints it), a gale
  // (look round 1, S1: more of the day's light on the ash, so the far frame has lit tops as well as its blacks)
  storm: { sun: 0.8, sky: 1.0, cloud: 0.2, wet: 0, rain: 0, snowFall: 0, fog: 0.18, mist: 0.02, veil: 0.05, veilN: 0.04, wind: 1.35, grey: 0.34, dark: 0.82 },
  // Steam: vapour filling the crater (the sky module's cloud layer carries it)
  // (look round 1, S4: the steam's heaps carry the weather now, not a flat veil)
  fog: { sun: 0.7, sky: 1.0, cloud: 0.0, wet: 0, rain: 0, snowFall: 0, fog: 0.16, mist: 0.03, veil: 0.03, veilN: 0.03, wind: 0.14, grey: 0.28, dark: 0.92 },
  // Ash fall
  snow: { sun: 0.62, sky: 1.0, cloud: 0.3, wet: 0, rain: 0, snowFall: 1, fog: 0.2, mist: 0.05, veil: 0.05, veilN: 0.05, wind: 0.36, grey: 0.4, dark: 0.88 },
  whiteout: W.whiteout,
};

/** The forge's tunables (env.forge is a copy; change them live). */
export const FORGE_DEFAULTS = {
  windDir: -0.62, // the prevailing wind's heading (radians from +x towards +z): towards the north-east, so the plume
  // bends to the right on screen from the default view
  windSwing: [0.28, 0.0093, 0.1, 0.031],
  // the ash cover: the core snow ramp recoloured (warm dark ash greys; full sun lands on tone 4)
  ash: ['#231e22', '#30292b', '#41393a', '#554c4a', '#6a605b', '#7e746d'],
  ashFall: 0.9, // the cover Ash fall builds to
  ashWinter: 0.68, // the cover the Asleep mood keeps (look round 1, S7: visible on the rim and roofs)
  ashNight: [1.0, 0.3, 0.7, 0.92], // U.uSnowNight in the forge (ash is dark already: a smaller drop at night)
  // the lava heat (U.uLavaHeat): by mood (Stirring, Awake, Rumbling, Asleep), plus at night, the Fire blizzard, Steam
  // and Smoke
  // (look round 1, S7: Awake brighter, Asleep a little duller)
  // (look round 4, R4-W1: Asleep duller still, 0.32 to 0.26)
  heatMood: [0.5, 0.78, 0.58, 0.26],
  heatNight: 0.06,
  heatStorm: 0.28,
  heatFog: -0.04,
  heatSmoke: -0.03,
  // (look round 4, R4-W1: 4 to 6 s, so the eruption's light over the frame holds long enough to read in a clip)
  pulseFade: 6, // seconds an eruption's pulse takes to fade
  // the Fire blizzard's light: a multiply on the key and shade tints (by day, at night), and the lamps lit as at dusk
  // (look round 1, S1: less red, so the storm reads black, ash and ember rather than a red wash)
  stormTint: [1.12, 0.86, 0.78],
  // (look round 2, R2-S2: at night the burning air lights the town a little redder and brighter: the square's p90
  // back over 0.24)
  // (look round 4, R4-W3: brighter and redder again at night, with the glowing air below, so the whole land in the
  // Fire blizzard at night stays over the 0.13 floor)
  stormTintN: [1.5, 1.0, 0.85],
  // (R4-W3) the Fire blizzard's glowing air at night: a small linear colour over the whole frame (FORGE_U.uFgAir)
  stormAirN: [0.02, 0.007, 0.003],
  stormLamps: 0.9,
  // Smoke: a softer, browner light under the lid (multiplies on the key and the shade tints, by day)
  // (look round 1, S2: less brown; the lid's moving shadows carry the darkening, not a flat brown dimmer)
  smokeTint: [1.02, 0.94, 0.84],
  smokeShade: [1.04, 0.98, 0.9],
  // a volcanic bolt's screen flash (a share of the composite's flash; the sky lights the clouds and the rim itself)
  flashScreen: 0,
  moon: 0.6, // the moon disc's strength (through the ash haze)
  // (look round 1) the lava's red bounce on the walls and column faces near it (engine/material.js ISLE_FGLAVA; the
  // sky module bakes the map): strength by day and at night (times the lava heat's share), reach (m), height reach (m),
  // and its colour (linear)
  lavaBounce: [0.3, 0.95],
  lavaReach: 7.5,
  lavaRise: 7,
  lavaBounceC: [0.46, 0.1, 0.03],
  // (look round 4, R4-L2) the sun's floor at dawn and dusk (degrees; the island's LIGHT.sunLow is 6): the town lies in
  // the crater, and a sun under about 20 degrees left it in the wall's shadow with the shade tint alone
  sunLow: 30,
  // (R4-L2) the forge's share of the dusk rim light's multiply (the sky module's RIM_WARM and RIM_COOL)
  rimK: 0.3,
  // (R4-L1) the hours' key gain on the land (FORGE_KEYS `gain`) falls off as the weather greys the sky: this much of
  // it goes per unit of the weather's grey over a clear sky's, so the land is not sunlit under a Fire blizzard
  gainGrey: 1.6,
  // ...and strongly coloured surfaces (the tile roofs, the Ashwood's leaves) keep only this share of it
  gainSat: 0.15,
  // (R4-L3) the lamp pools (engine/material.js U.uLampLook, U.uLampWarmC): how fast the warm fill takes the cool
  // light's place, steps a unit on a square root scale, the core's gain, a ring's gain; the fill's colour
  lampLook: [1.5, 6, 2.3, 1.55],
  lampWarm: [1.0, 0.8, 0.36],
  lampTone: 1.5, // the ramp tones a full pool lifts the surface (U.uLampTone)
  // (R4-W1) each mood grades the whole frame a little (Stirring, Awake, Rumbling, Asleep): multiplies on the key
  // tint, the shade tint and the composite's grade, the saturation, a veil of haze and the distance fog's least
  moodSun: [[1, 1, 1], [1.06, 0.99, 0.93], [1.05, 0.96, 0.9], [0.93, 0.98, 1.07]],
  moodShade: [[1, 1, 1], [1.06, 0.97, 0.94], [1.08, 0.95, 0.9], [0.92, 0.98, 1.08]],
  moodGrade: [[1, 1, 1], [1.03, 0.99, 0.96], [1.04, 0.985, 0.94], [0.96, 0.995, 1.05]],
  moodSat: [1, 1.04, 0.94, 0.96],
  moodVeil: [0, 0.01, 0.025, 0],
  moodFog: [1, 1, 1, 0.5], // a multiply on the fog (Asleep: clearer air)
  // (R4-W1) an eruption lights the world for its pulse: a multiply on the key tint, an add on the shade tint, a
  // multiply on the grade, the glowing air (linear, FORGE_U.uFgAir) and the land's share of it, the sky's colour and
  // how far the dusk and night sky move to it
  eruptSun: [1.22, 1.0, 0.84],
  eruptShade: [0.36, 0.12, 0.03],
  eruptGrade: [1.1, 0.94, 0.82],
  eruptAir: [0.06, 0.02, 0.005],
  airLand: 0.35,
  eruptSky: '#e0602a',
  eruptSkyK: 0.5,
};

function makeForge(opts = {}) {
  const F = { ...FORGE_DEFAULTS, ...opts };
  for (const k of ['windSwing', 'ash', 'ashNight', 'heatMood', 'stormTint', 'stormTintN', 'smokeTint', 'smokeShade', 'lavaBounce', 'lavaBounceC', 'stormAirN', 'lampLook', 'lampWarm', 'moodSat', 'moodVeil', 'moodFog', 'eruptSun', 'eruptShade', 'eruptGrade', 'eruptAir']) F[k] = [...(opts[k] || FORGE_DEFAULTS[k])];
  for (const k of ['moodSun', 'moodShade', 'moodGrade']) F[k] = (opts[k] || FORGE_DEFAULTS[k]).map((v) => [...v]);
  F.mood = 0; // the mood now (the season index)
  F.heat = 0.5; // the lava heat now (U.uLavaHeat), 0..1
  F.heatBase = 0.5; // ...without the finale's boost and the pulse
  F.pulse = 0; // the last eruption's kick, fading (U.uLavaPulse)
  F.boost = 0; // the finale's heat boost now (sky.heatBoost eases it), 0..1
  F.boostGoal = 0;
  F.boostRate = 0.5;
  F.flashNow = 0; // a volcanic bolt now (0..1, the sky module strikes it)
  F.ashNow = 0; // the ash cover now (env.snowCover follows it)
  return F;
}

// the core snow ramp as it was, kept while the forge's ash stands in for it
let _snowSaved = null;
function forgeAsh(on, ash) {
  if (on) {
    if (!_snowSaved && hasRamp('snow')) {
      const n = rampTones('snow');
      _snowSaved = Object.fromEntries(SEASONS.map((s, i) => [s, Array.from({ length: n }, (_, t) => rampHex('snow', t, i))]));
    }
    defineRamp('snow', ash);
    U.uSnowNight.value.set(1.5, 0.3, 0.7, 0.88);
  } else if (_snowSaved) {
    defineRamp('snow', _snowSaved);
    _snowSaved = null;
    U.uSnowNight.value.set(1.5, 0.3, 0.7, 0.88);
  }
}

function ashGoal(env, F) {
  const m = env.mixWeather();
  return Math.max(env.seasonWeight(3) * F.ashWinter, m.snowFall > 0.3 ? F.ashFall : 0);
}

function forgeHeat(env, F) {
  let h = 0;
  for (let i = 0; i < 4; i++) h += F.heatMood[i] * env.seasonWeight(i);
  const w = env.weights;
  h += F.heatNight * env.night + F.heatStorm * w.storm + F.heatFog * w.fog + F.heatSmoke * w.cloudy;
  F.heatBase = Math.min(1, Math.max(0, h));
  F.heat = Math.min(1, Math.max(0, F.heatBase + (1 - F.heatBase) * F.boost));
  return F.heat;
}

function updateForge(env, dt) {
  const F = env.forge;
  F.mood = env.seasonIndex;
  // the ash cover: builds while ash falls, the Asleep mood keeps some, blows off otherwise
  const goal = ashGoal(env, F);
  const rate = goal > F.ashNow ? dt / 25 : dt / 12;
  F.ashNow += Math.sign(goal - F.ashNow) * Math.min(Math.abs(goal - F.ashNow), rate);
  env.snowCover = F.ashNow;
  F.pulse = Math.max(0, F.pulse - dt / Math.max(0.1, F.pulseFade));
  F.boost += Math.sign(F.boostGoal - F.boost) * Math.min(Math.abs(F.boostGoal - F.boost), dt * F.boostRate);
  F.flashNow = Math.max(0, F.flashNow - dt * 4);
}

function settleForge(env) {
  const F = env.forge;
  F.mood = env.seasonIndex;
  F.ashNow = ashGoal(env, F);
  env.snowCover = F.ashNow;
  F.boost = F.boostGoal;
}

function applyForge(env, post, k) {
  const F = env.forge;
  U.uRain.value = 0;
  U.uWet.value = 0;
  // ash is dark: no snowfield knee, and no autumn high key (autumn is the Rumbling mood here)
  post.knee = k.knee;
  U.uSnowNight.value.set(F.ashNight[0], F.ashNight[1], F.ashNight[2], F.ashNight[3]);
  // the Fire blizzard: a red light at any hour, the lamps lit as at dusk so windows, lamps and the ember pot stand out
  const st = env.weights.storm;
  if (st > 1e-4) {
    const n = env.night;
    for (let i = 0; i < 3; i++) {
      const t = 1 + (F.stormTint[i] + (F.stormTintN[i] - F.stormTint[i]) * n - 1) * st;
      U.uSunTint.value.setComponent(i, U.uSunTint.value.getComponent(i) * t);
      U.uShadeTint.value.setComponent(i, U.uShadeTint.value.getComponent(i) * t);
    }
    U.uLamps.value = Math.max(U.uLamps.value, F.stormLamps * st);
    post.lamps = U.uLamps.value;
  }
  // Smoke: softer, browner light under the lid (a multiply on the key and shade tints, by day)
  const sm = env.weights.cloudy * (1 - 0.6 * env.night);
  if (sm > 1e-4) {
    for (let i = 0; i < 3; i++) {
      U.uSunTint.value.setComponent(i, U.uSunTint.value.getComponent(i) * (1 + (F.smokeTint[i] - 1) * sm));
      U.uShadeTint.value.setComponent(i, U.uShadeTint.value.getComponent(i) * (1 + (F.smokeShade[i] - 1) * sm));
    }
  }
  // (look round 4, R4-W1) the mood's grade over the whole frame: Asleep cooler and clearer, Awake warm, Rumbling
  // warmer with more haze (the sky module adds its own dusk and night looks on top)
  {
    const w = [env.seasonWeight(0), env.seasonWeight(1), env.seasonWeight(2), env.seasonWeight(3)];
    const mk = 1 - 0.6 * st;
    const m1 = (tab) => 1 + (tab[0] * w[0] + tab[1] * w[1] + tab[2] * w[2] + tab[3] * w[3] - 1) * mk;
    const g = post.grade.clone();
    for (let i = 0; i < 3; i++) {
      const m3 = (tab) => 1 + (tab[0][i] * w[0] + tab[1][i] * w[1] + tab[2][i] * w[2] + tab[3][i] * w[3] - 1) * mk;
      U.uSunTint.value.setComponent(i, U.uSunTint.value.getComponent(i) * m3(F.moodSun));
      U.uShadeTint.value.setComponent(i, U.uShadeTint.value.getComponent(i) * m3(F.moodShade));
      g.setComponent(i, g.getComponent(i) * m3(F.moodGrade));
    }
    post.grade = g;
    post.saturation *= m1(F.moodSat);
    post.veil += (F.moodVeil[0] * w[0] + F.moodVeil[1] * w[1] + F.moodVeil[2] * w[2] + F.moodVeil[3] * w[3]) * mk;
    post.fog *= m1(F.moodFog);
  }
  // (R4-W1) an eruption lights the world for its pulse (held near its peak for the first second or two, then fading):
  // the key warmer, the shade filled red-orange, the whole frame graded to it, the air glowing over the sky and the sea
  const air = FORGE_U.uFgAir.value;
  air.set(0, 0, 0, F.airLand);
  const pe = F.pulse * (2 - F.pulse);
  if (pe > 1e-3) {
    for (let i = 0; i < 3; i++) {
      U.uSunTint.value.setComponent(i, U.uSunTint.value.getComponent(i) * (1 + (F.eruptSun[i] - 1) * pe));
      U.uShadeTint.value.setComponent(i, U.uShadeTint.value.getComponent(i) + F.eruptShade[i] * pe);
      post.grade.setComponent(i, post.grade.getComponent(i) * (1 + (F.eruptGrade[i] - 1) * pe));
      air.setComponent(i, air.getComponent(i) + F.eruptAir[i] * pe);
    }
    const c = lin(F.eruptSky);
    post.skyMid.lerp(c, F.eruptSkyK * pe * 0.6);
    post.skyBottom.lerp(c, F.eruptSkyK * pe);
  }
  // (R4-W3) the Fire blizzard's burning air at night
  if (st > 1e-4) {
    const k = st * env.night;
    air.x += F.stormAirN[0] * k;
    air.y += F.stormAirN[1] * k;
    air.z += F.stormAirN[2] * k;
  }
  // (R4-L3) the lamp pools' look, and (R4-L2) the dusk rim light's share
  U.uLampLook.value.set(F.lampLook[0], F.lampLook[1], F.lampLook[2], F.lampLook[3]);
  U.uLampWarmC.value.set(F.lampWarm[0], F.lampWarm[1], F.lampWarm[2]);
  U.uLampTone.value = F.lampTone;
  FORGE_U.uFgAlp.value = F.rimK;
  U.uLitGain.value.set(1 + (k.gain - 1) * THREE.MathUtils.clamp(1 - F.gainGrey * (U.uWeatherGrey.value - FORGE_W.clear.grey), 0, 1), F.gainSat);
  // the lava heat and the eruption's pulse
  U.uLavaHeat.value = forgeHeat(env, F);
  U.uLavaPulse.value = F.pulse;
  // the lava's red bounce (only where the sky module has baked the map): stronger at night, with the heat and pulse
  if (U.uFgLava.value && U.uFgLava.value.userData?.forge) {
    const kb = F.lavaBounce[0] + (F.lavaBounce[1] - F.lavaBounce[0]) * env.night;
    U.uFgLavaK.value.x = kb * (0.7 + 0.6 * F.heat + 0.3 * F.pulse);
    U.uFgLavaK.value.y = F.lavaReach;
    U.uFgLavaK.value.z = F.lavaRise;
    U.uFgLavaC.value.set(F.lavaBounceC[0], F.lavaBounceC[1], F.lavaBounceC[2]);
  } else U.uFgLavaK.value.x = 0;
  // a volcanic bolt: a small screen flash (the sky lights the ash cloud, the clouds and the rim itself)
  post.flash = F.flashNow * F.flashScreen;
  // the moon through the ash: dimmer
  post.moon = (post.moon ?? 0) * F.moon;
}

// ---- the mountain profile -------------------------------------------------------------------------------------------
// World three (the Snow Monastery, docs/monastery/DESIGN.md sections 6 and 8; docs/monastery/sky.md). The island's
// sun, moon, hours, weathers and snow cover stay as they are; on top of them: no lightning in the storm (the
// blizzard), winter rain kept as rain (the mountain's sleet, which the sky module draws as wet snow), less wetness and
// no rain rings, and a prevailing wind (from the south-west, swinging slowly) so flags, plumes and spindrift agree on
// one direction for minutes at a time. The mountain composite (engine/shaders.js) draws the aurora, the alpenglow
// band, the cloud layer on the slopes and the blizzard's gusts; the sky module writes its uniforms (MOUNTAIN_U).
// env.setProfile('mountain', { engine }) turns it on; env.mountain holds the tunables (live).

/** The mountain's tunables (env.mountain is a copy; change them live). */
export const MOUNTAIN_DEFAULTS = {
  lightning: false, // the storm is a blizzard: no bolts, no flash, no 'lightning' events
  sleet: true, // winter rain stays rain (Sleet), instead of turning into snow
  rainK: 0, // U.uRain = the weather's rain x this (no rain rings or foam on the hot pools)
  wetK: 0.35, // U.uWet = wetness x this (sleet leaves stone and wood a little damp)
  windDir: -0.62, // the prevailing wind's heading (radians from +x towards +z): towards the north-east
  windSwing: [0.32, 0.0093, 0.12, 0.031], // slow swing round it: amplitude (rad) and rate, a quicker small one
  // the heavy blizzard ('whiteout', Nov 15): its light leans a deep blue-grey (a multiply on the key and shade tints,
  // by day; heavyTintN at night), and the lamps (windows, lanterns, the mountaineer's lamp) light by day as at dusk
  heavyTint: [0.8, 0.93, 1.2],
  heavyTintN: [0.88, 0.95, 1.1],
  heavyLamps: 0.95,
};

function makeMountain(opts = {}) {
  const { engine, ...o } = opts;
  const M = { ...MOUNTAIN_DEFAULTS, ...o };
  M.windSwing = [...(o.windSwing || MOUNTAIN_DEFAULTS.windSwing)];
  M.heavyTint = [...(o.heavyTint || MOUNTAIN_DEFAULTS.heavyTint)];
  M.heavyTintN = [...(o.heavyTintN || MOUNTAIN_DEFAULTS.heavyTintN)];
  return M;
}

function updateMountain(env, dt) {
  const M = env.mountain;
  const t = env.time;
  const s = M.windSwing;
  const a = M.windDir + s[0] * Math.sin(t * s[1] + 0.6) + s[2] * Math.sin(t * s[3]);
  env.wind.set(Math.cos(a), Math.sin(a));
  if (!M.lightning) env.flash = 0;
}

function applyMountain(env, post) {
  const M = env.mountain;
  const m = env.mixWeather();
  U.uRain.value = Math.min(1, m.rain) * M.rainK;
  U.uWet.value = env.wetness * M.wetK;
  if (!M.lightning) post.flash = 0;
  // the heavy blizzard: a deep blue-grey dusk at any hour (the weather's dark and grey already pressed the light down),
  // and the lamps lit as at dusk so windows, lanterns and the mountaineer's lamp stand out of the storm
  const hv = env.weights.whiteout || 0;
  if (hv > 1e-4) {
    const n = env.night;
    for (let i = 0; i < 3; i++) {
      const t = 1 + (M.heavyTint[i] + (M.heavyTintN[i] - M.heavyTint[i]) * n - 1) * hv;
      U.uSunTint.value.setComponent(i, U.uSunTint.value.getComponent(i) * t);
      U.uShadeTint.value.setComponent(i, U.uShadeTint.value.getComponent(i) * t);
    }
    U.uLamps.value = Math.max(U.uLamps.value, M.heavyLamps * hv);
    post.lamps = U.uLamps.value;
  }
}

// ---- the crypt profile ----------------------------------------------------------------------------------------------
// World two (Crypt, docs/crypt/DESIGN.md sections 11 and 13). Underground the grade stays fixed and candles burn at
// every hour: lamps are held at 1, the shade side and the sky term never change. The hour above sets only the cold
// key light's colour and strength and the void's top glow. The key light keeps the island's camera-relative rule
// (from the upper left of the screen) at a fixed high elevation, so shafts land close under their holes. The six
// weathers become "the air" (AIR_NAMES) and the seasons "the year above": the air dims the shafts (Grey also pulses
// them), Drip and Rumble wet the stone, Rumble's lightning flashes the key light (the shafts and the open parts)
// instead of the screen, Mist and Frost are left to the volumes (engine/volumes.js reads env.air). The void is the
// crypt composite's stepped gradient (engine/shaders.js), never black; no stars, moon or sun disc. Night sight (the
// skeleton): set env.crypt.nightSightGoal (0..1) to the played hero's nightSight; it eases in about a quarter second.
// env.setProfile('crypt') turns it on; env.crypt holds every tunable below and can be changed live from the console.

/** The air: the engine's weathers under their crypt names (DESIGN.md 13). */
export const AIR_NAMES = { clear: 'Still', cloudy: 'Grey', rain: 'Drip', storm: 'Rumble', fog: 'Mist', snow: 'Frost' };
/** The year above: the seasons. */
export const YEAR_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'];

// the hour above (DESIGN.md 11, cold sources): the key light's colour (sRGB) and strength, and the void's top glow
// (sRGB: the underside of the cloud sea, faintly paler than the void, tinted by the hour)
export const CRYPT_HOURS = [
  { h: 0, col: '#6f8fb8', k: 0.55, top: '#131b2c' },
  { h: 4.8, col: '#6f8fb8', k: 0.55, top: '#131b2c' },
  { h: 6.4, col: '#c9a9a8', k: 0.72, top: '#1b1925' },
  { h: 8.6, col: '#b8d4d8', k: 1.0, top: '#16222e' }, // (top was #17212b; a touch bluer, look round 2, B5: navy teal, never olive)
  { h: 16.6, col: '#b8d4d8', k: 1.0, top: '#16222e' },
  { h: 18.8, col: '#e0a07a', k: 0.78, top: '#1e1921' },
  { h: 20.4, col: '#6f8fb8', k: 0.55, top: '#131b2c' },
  { h: 24, col: '#6f8fb8', k: 0.55, top: '#131b2c' },
];

/** The crypt's tunables (env.crypt is a copy; change them live). */
export const CRYPT_DEFAULTS = {
  keyEl: 70, // degrees above the ground, fixed (DESIGN.md 11: about 70, so shaft pools land close under their holes)
  keySide: 18, // degrees from screen-left towards screen-up
  keyGain: 2.3, // the key tint = the hour's colour (linear) x keyGain + keyLift: a shaft reads against the dark
  keyLift: 0.16,
  keyAmt: 1.7, // uSunAmt = min(1, the hour's strength x the air x keyAmt)
  shade: [0.58, 0.64, 0.76], // the shade tint (everything the key light doesn't reach): fixed underground
  sky: 0.52, // the sky term (uSkyAmt): floors and wall tops a little lighter than walls, as in crypt-08
  toe: '#0e1520', // the composite lifts the blacks towards this navy (sRGB)
  knee: 0.6,
  ink: 0.72, // outline strength
  sat: 0.96,
  grade: [1.0, 1.0, 1.01],
  voidMid: '#0f1420', // the void (sRGB, about lum 0.08): navy in the middle of the frame
  voidBot: '#14111a', // ...faintly warm at the bottom (the deep, the Old Gold asleep)
  voidDeep: '#25161a', // ...warmer as `deep` rises (the light builder sets deep 0..1 as the vigils burn)
  voidBands: 7, // flat bands in the gradient
  deep: 0,
  air: { clear: 1, cloudy: 0.62, rain: 0.7, storm: 0.55, fog: 0.8, snow: 0.85 }, // the key light's share in each air
  // Each air's own look (look round 1, X1: four of the six airs were the same frame in a still). By the air's weight:
  // key: the key light's colour leans to this (sRGB) by mix; tint: the key tint's strength (the open parts and the shaft
  // patches a step dimmer or brighter); sky: added to the sky term (floors and wall tops against walls); top: the
  // void's top glow, the underside of the weather above (sRGB); shade: the shade tint leans to this by 0.5.
  //   Grey: a flat grey lid over the void, grey and dimmer light. Drip: darker and greener, the stone wet (uWet).
  //   Rumble: the darkest, a violet lid that the lightning lights in flat steps (voidFlash). Mist: pale teal, the
  //   contrast lower (toe: the blacks lift by this share). Frost: pale ice-blue and a little brighter, a paler lid.
  // The drops, streaks, mist banks, flakes and frost cover are the volumes' and the dressing's.
  airLook: {
    cloudy: { key: '#8f96a0', mix: 0.8, tint: 0.78, sky: -0.07, top: '#252b37', shade: [0.6, 0.63, 0.7] }, // (top was #272c35: bluer, look round 2, B5)
    rain: { key: '#5f8a8c', mix: 0.55, tint: 0.84, sky: -0.05, top: '#15232c' },
    storm: { key: '#666f96', mix: 0.65, tint: 0.7, sky: -0.1, top: '#1d1a2e', shade: [0.54, 0.58, 0.76] },
    fog: { key: '#9db8b4', mix: 0.6, tint: 0.96, sky: 0.05, top: '#1b2b39', toe: 0.35 }, // (top was #22312f: with the toe's lift the void's top third went olive green; a cold navy-teal now)
    snow: { key: '#cfe2f4', mix: 0.75, tint: 1.14, sky: 0.09, top: '#232e40', shade: [0.57, 0.66, 0.84] },
  },
  voidFlash: [0.2, 0.24, 0.36], // Rumble: lightning adds this to the void's top glow (sRGB), half of it to the middle
  // Rumble's afterglow (look round 1, X1: the strike is over in 0.3 s, so a still rarely showed it): the void's lid and
  // the dust in the shafts hold flashGlowK of a strike's light and fade over flashAfter seconds (crypt.flashGlowNow,
  // for modules: the mist banks). The key light on stone still only strobes with the strike itself (flashNow).
  flashAfter: 3.0,
  flashGlowK: 0.6,
  greyPulse: 0.35, // Grey air: the shafts pulse by this share as clouds pass over the holes
  flash: 1.6, // lightning: added to the key tint (the shafts and the open parts flash; the screen doesn't)
  wet: 0.8, // Drip and Rumble: the wetness materials see (uWet)
  frostCover: 0, // frost on upward faces in winter and Frost air (uSnow = snow cover x this). 0 = off: before turning
  // it on, every material indoors needs snow: 0 (makeMaterial's default takes snow)
  frostAir: 1, // the Frost air's frost on materials with a cover (U.uCover.z = the Frost air x this; each material
  // frosts as far as its own cover.frostAmount, as in winter). 0 = only winter frosts them (engine check, Nov 8)
  draught: 0.6, // the wind's share underground (uWind.z)
  nightSight: 0, // eased towards nightSightGoal (seconds: nsEase)
  nightSightGoal: 0,
  nsEase: 0.22,
  nsShade: [0.8, 0.84, 0.88], // night sight: the shade tint leans this way (nsMix share at full night sight)
  nsMix: 0.55,
  nsSky: 0.3, // ...the sky term rises by this
  nsToe: 0.5, // ...the toe colour by this share
  nsSat: 0.2, // ...the saturation falls by this share (and the composite cools and greys the darks)
};

const _cryptMemo = new Map();
// cached Vector3s for sRGB hex colours: linear ('l') or plain sRGB 0..1 ('s'); never mutate what comes back
function hexV(hex, kind) {
  const key = kind + hex;
  let v = _cryptMemo.get(key);
  if (!v) {
    v = kind === 'l' ? new THREE.Vector3(...hexToLinear(hex)) : srgb(hex);
    _cryptMemo.set(key, v);
  }
  return v;
}
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function makeCrypt(opts = {}) {
  const { engine, ...o } = opts;
  const C = { ...CRYPT_DEFAULTS, ...o };
  C.air = { ...CRYPT_DEFAULTS.air, ...(o.air || {}) };
  for (const k of ['shade', 'grade', 'nsShade', 'voidFlash']) C[k] = [...C[k]];
  C.airLook = Object.fromEntries(Object.entries({ ...CRYPT_DEFAULTS.airLook, ...(o.airLook || {}) }).map(([k, v]) => [k, { ...v }]));
  C.key = 0; // the key light's strength now (the hour x the air x the Grey pulse), for modules
  C.flashNow = 0; // lightning now (0..1)
  C.flashGlow = 0; // the last strike's afterglow, fading (0..1)
  C.flashGlowNow = 0; // what the void's lid and the shafts show now: the strike, or its afterglow x flashGlowK
  // the void's lid (look round 2, B5): lidNow is the colour of the cloud sea's underside now (sRGB: the hour's top,
  // the air's, the lightning on it). A dressing module that draws the lid itself sets lidOwned (scenes/crypt/void.js):
  // the composite's gradient then ends on the void's own navy at the top of the frame instead of stepping up to the
  // lid's colour in flat bands across it
  C.lidNow = new THREE.Vector3();
  C.lidOwned = false;
  C._pulse = 0;
  C._s = { col: new THREE.Vector3(), top: new THREE.Vector3(), bot: new THREE.Vector3(), skyTop: new THREE.Vector3(), skyMid: new THREE.Vector3(), skyBot: new THREE.Vector3(), fog: new THREE.Vector3(), toe: new THREE.Vector3(), grade: new THREE.Vector3(), shade: new THREE.Vector3(), nsShade: new THREE.Vector3() };
  return C;
}

function cryptLightDir(C, az, out) {
  const DEG = Math.PI / 180;
  const el = C.keyEl * DEG;
  const side = C.keySide * DEG;
  const a = CameraRig.screenAxes(az, _ax);
  const hx = a.lx * Math.cos(side) + a.fx * Math.sin(side);
  const hz = a.lz * Math.cos(side) + a.fz * Math.sin(side);
  return out.set(hx * Math.cos(el), Math.sin(el), hz * Math.cos(el)).normalize();
}

function updateCrypt(env, dt) {
  const C = env.crypt;
  const k = 1 - Math.exp(-dt / Math.max(0.01, C.nsEase));
  C.nightSight += (C.nightSightGoal - C.nightSight) * k;
  if (Math.abs(C.nightSightGoal - C.nightSight) < 1e-3) C.nightSight = C.nightSightGoal;
  // clouds passing over the holes (Grey air): a slow, uneven pulse 0..1, the same on every run (no random)
  const t = env.time;
  const n = 0.5 + 0.5 * Math.sin(t * 0.23 + 1.3) * Math.sin(t * 0.137 + 0.4) + 0.12 * Math.sin(t * 0.71);
  C._pulse = smooth(0.4, 0.75, n);
  // Rumble's afterglow: it jumps with a strike and fades over flashAfter seconds
  C.flashGlow = Math.max(env.flash * env.weights.storm, C.flashGlow - dt / Math.max(0.1, C.flashAfter));
}

function applyCrypt(env, post) {
  const C = env.crypt;
  const S = C._s;
  const m = env.mixWeather();
  const h = env.hour;
  // night by the clock above (creatures, timed eggs): the island's curve
  const night = THREE.MathUtils.clamp(1 - smooth(4.9, 6.4, h) + smooth(19.0, 20.5, h), 0, 1);
  env.night = night;
  U.uNight.value = night;
  env.lightDir(h, env.viewAzimuth, env.sunDir);
  U.uSunDir.value.copy(env.sunDir);
  // the hour above: the key light's colour and strength, the void's top glow
  let i = 0;
  while (i < CRYPT_HOURS.length - 2 && CRYPT_HOURS[i + 1].h <= h) i++;
  const a = CRYPT_HOURS[i];
  const b = CRYPT_HOURS[i + 1];
  const t = THREE.MathUtils.clamp((h - a.h) / (b.h - a.h), 0, 1);
  const s = t * t * (3 - 2 * t);
  const col = S.col.copy(hexV(a.col, 'l')).lerp(hexV(b.col, 'l'), s);
  const top = S.top.copy(hexV(a.top, 's')).lerp(hexV(b.top, 's'), s);
  // the air above: its share of the key light, Grey's passing clouds, Rumble's lightning
  let air = 0;
  for (const w of WEATHERS) air += env.weights[w] * (C.air[w] ?? 1);
  const pulse = 1 - C.greyPulse * env.weights.cloudy * C._pulse;
  const flash = env.flash * env.weights.storm;
  const keyK = (a.k + (b.k - a.k) * s) * air * pulse;
  C.key = keyK;
  C.flashNow = flash;
  const glow = Math.max(flash, Math.min(1, C.flashGlow * 1.6) * C.flashGlowK); // held for the first third, then fading
  C.flashGlowNow = glow;
  const ns = C.nightSight < 0.002 ? 0 : C.nightSight;
  // each air's own look (C.airLook): the key light's colour and strength, the sky term, the void's lid, the shade
  let tintK = 1, skyAdd = 0, toeAdd = 0;
  S.shade.set(C.shade[0], C.shade[1], C.shade[2]);
  for (const w of WEATHERS) {
    const A = C.airLook?.[w];
    const k = env.weights[w];
    if (!A || k < 1e-3) continue;
    if (A.key) col.lerp(hexV(A.key, 'l'), k * (A.mix ?? 0.5));
    if (A.top) top.lerp(hexV(A.top, 's'), k);
    if (A.shade) S.shade.lerp(S.nsShade.set(A.shade[0], A.shade[1], A.shade[2]), k * 0.5);
    tintK += k * ((A.tint ?? 1) - 1);
    skyAdd += k * (A.sky ?? 0);
    toeAdd += k * (A.toe ?? 0);
  }
  const g = C.keyGain * tintK;
  const fl = flash * C.flash;
  U.uSunTint.value.set(col.x * g + C.keyLift + fl, col.y * g + C.keyLift + fl, col.z * g + C.keyLift + fl);
  U.uSunAmt.value = Math.min(1, keyK * C.keyAmt) * (1 + 0.5 * flash);
  U.uShadeTint.value.copy(S.shade).lerp(S.nsShade.set(C.nsShade[0], C.nsShade[1], C.nsShade[2]), C.nsMix * ns);
  U.uSkyAmt.value = C.sky + skyAdd + C.nsSky * ns;
  U.uLamps.value = 1;
  U.uSnow.value = env.snowCover * C.frostCover;
  U.uCover.value.z = THREE.MathUtils.clamp(env.weights.snow * C.frostAir, 0, 1);
  U.uWet.value = env.wetness * C.wet;
  U.uRain.value = Math.min(1, m.rain);
  U.uWeatherDark.value = 1;
  U.uWeatherGrey.value = m.grey;
  U.uCloudShadow.value = 0;
  U.uWind.value.set(env.wind.x, env.wind.y, env.windStrength * C.draught, env.time);
  if (!env.cloudOffsetOwned) U.uCloudOffset.value.set(env.time * 0.011 * env.wind.x, env.time * 0.011 * env.wind.y);
  U.uSeason.value = env.seasonValue;

  // the crypt composite: the void, night sight, the key light for the volumes and the water
  const mid = hexV(C.voidMid, 's');
  const bot = S.bot.copy(hexV(C.voidBot, 's')).lerp(hexV(C.voidDeep, 's'), THREE.MathUtils.clamp(C.deep, 0, 1));
  // Rumble: the lightning lights the void from above, in the gradient's own flat bands
  const vf = C.voidFlash;
  if (glow > 1e-3 && vf) top.set(top.x + vf[0] * glow, top.y + vf[1] * glow, top.z + vf[2] * glow);
  CRYPT_U.uVoidTop.value.copy(top);
  CRYPT_U.uVoidMid.value.copy(mid);
  if (glow > 1e-3 && vf) CRYPT_U.uVoidMid.value.set(mid.x + vf[0] * glow * 0.5, mid.y + vf[1] * glow * 0.5, mid.z + vf[2] * glow * 0.5);
  C.lidNow.copy(top);
  if (C.lidOwned) CRYPT_U.uVoidTop.value.copy(CRYPT_U.uVoidMid.value);
  // the air for the composite's beams: Grey (grey shafts), Mist, Frost (ice-pale shafts), unused
  CRYPT_U.uCrAir.value.set(env.weights.cloudy, env.weights.fog, env.weights.snow, 0);
  CRYPT_U.uVoidBot.value.copy(bot);
  CRYPT_U.uVoidBands.value = C.voidBands;
  CRYPT_U.uNightSight.value = ns;
  CRYPT_U.uKeyCol.value.copy(col).multiplyScalar(keyK);
  CRYPT_U.uKeyDir.value.copy(env.sunDir);
  CRYPT_U.uCrFlash.value = glow; // (the beams: the strike, then its afterglow in the shafts' dust)

  // the composite's own settings: no stars, moon disc, fog, mist or full-screen flash; the fixed grade
  post.skyTop = S.skyTop.set(toLin(top.x), toLin(top.y), toLin(top.z));
  post.skyMid = S.skyMid.set(toLin(mid.x), toLin(mid.y), toLin(mid.z));
  post.skyBottom = S.skyBot.set(toLin(bot.x), toLin(bot.y), toLin(bot.z));
  post.stars = 0;
  post.moon = 0;
  post.fogColor = S.fog.copy(post.skyMid);
  post.fog = 0;
  post.mist = 0;
  post.veil = 0;
  post.flash = 0;
  post.grade = S.grade.set(C.grade[0], C.grade[1], C.grade[2]);
  post.saturation = C.sat * (1 - C.nsSat * ns);
  post.toe = S.toe.copy(hexV(C.toe, 's')).multiplyScalar(1 + C.nsToe * ns + toeAdd);
  post.knee = C.knee;
  post.ink = C.ink;
  post.lamps = 1;
  post.moonPos = env.moonScreen;
  post.nightSight = ns;
  post.keyFlash = flash;
  env.post = post;
  return post;
}
