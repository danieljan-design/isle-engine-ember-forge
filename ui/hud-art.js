// Dithered dot pictures for the HUD panels. One motif runs through them all: a small floating island
// with a windmill, a cabin and a tree. 'time' moves the sun (or the moon) along its track over the
// island, 'sky' puts the weather over it, 'season' dresses it for the time of year.
// Square dots on a 2 CSS px grid with a 4 x 4 ordered dither, in white at a few strengths: the
// panels' small echo of the scene's pixel art. Drawn only while a panel is open.

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const LEVELS = [0.14, 0.22, 0.32, 0.44, 0.58, 0.74, 0.9];
const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const bayer = (i, j) => BAYER[(i & 3) + (j & 3) * 4];

// (Nov 24) Ember Forge's motif (the scene's HUD config art: 'forge'): the same dots in a warm parchment white, plus a
// second layer of hot dots (lava, embers, the vent's glow) in four ember tones from deep red to molten gold
const FORGE_TINT = '247, 236, 220';
const HOT = [
  [0.36, 'rgba(176, 52, 40, 0.62)'],
  [0.6, 'rgba(226, 90, 42, 0.82)'],
  [0.82, 'rgba(255, 140, 58, 0.94)'],
  [2, 'rgba(255, 210, 128, 0.98)'],
];

// (Dec 4, look round 4, R4-U1) the forge pictures get a coloured sky plate, a dot tint and a disc colour per state, so
// each hour, weather and mood reads at a glance when the HUD is clicked on camera at 75% scale. Each row:
// [sky top, sky at the horizon, dot tint (null: parchment), hot lift (pushes the ember tones up on red skies)]
const FORGE_HOURS = [
  [0.0, [18, 24, 60], [44, 52, 112]],
  [4.6, [18, 24, 60], [44, 52, 112]],
  [6.6, [70, 62, 118], [232, 132, 108]],
  [9.0, [42, 96, 152], [200, 172, 126]],
  [15.5, [40, 100, 158], [208, 178, 124]],
  [17.6, [72, 84, 142], [234, 150, 82]],
  [19.0, [88, 48, 104], [238, 102, 50]],
  [20.5, [32, 30, 80], [108, 58, 98]],
  [22.0, [18, 24, 60], [44, 52, 112]],
  [24.0, [18, 24, 60], [44, 52, 112]],
];
const FORGE_SKIES = {
  clear: [[42, 98, 156], [210, 180, 124], null, 0],
  cloudy: [[66, 54, 52], [152, 112, 82], '250, 232, 212', 0],
  rain: [[54, 24, 34], [140, 58, 40], '255, 226, 204', 0.1],
  snow: [[84, 90, 108], [174, 176, 186], '244, 246, 250', 0],
  fog: [[30, 92, 106], [146, 204, 198], '226, 250, 244', 0],
  storm: [[40, 10, 22], [132, 34, 26], '255, 222, 200', 0.16],
};
const FORGE_MOODS = [
  [[70, 48, 74], [214, 134, 70], null, 0],
  [[92, 36, 28], [226, 128, 50], '255, 236, 206', 0.14],
  [[46, 14, 26], [142, 38, 30], '255, 224, 204', 0.16],
  [[36, 50, 86], [122, 138, 172], '226, 234, 250', 0],
];
const PLATE_BANDS = 6;
const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export class DotArt {
  /**
   * kind: 'time' | 'sky' | 'season'; cell = CSS px per dot (the season picture is drawn larger); motif: null (the
   * island: the windmill isle) or 'forge' (Ember Forge: the volcano isle, its weathers and the volcano's moods)
   */
  constructor(canvas, kind, cell = kind === 'season' ? 3 : 2, motif = null) {
    this.cv = canvas;
    this.kind = kind;
    this.C = cell;
    this.motif = motif === 'forge' ? 'forge' : null;
    this._hot = false;
    this.g = canvas.getContext('2d');
    this.w = this.h = this.gw = this.gh = 0;
    this.dpr = 1;
    const r = rng(kind.length * 977 + 13);
    this.stars = Array.from({ length: 14 }, () => [r(), r() * 0.55, r() * TAU]);
    this.drops = Array.from({ length: 44 }, () => [r(), r(), 0.6 + r() * 0.8]);
    this.flakes = Array.from({ length: 34 }, () => [r(), r(), 0.5 + r() * 0.7, r() * TAU]);
    this.discs = [];
    // (the forge motif) this frame's look: the sky plate's two colours, the dot tint, the disc's colour, the pips
    this.L = { top: null, bot: null, hz: 0.74, tint: null, lift: 0, disc: null, shade: null, pip: null };
    this._plate = null;
    this._plateKey = '';
  }

  /** (the forge motif) the sky plate behind the dots: a banded, dithered gradient from the sky's top to the horizon
   * colour, a dimmer run under the rock (the cloud sea), fading out in dither at the canvas edges. Drawn once per
   * look on its own canvas and blitted each frame. */
  plate() {
    const L = this.L;
    if (!L.top) return null;
    const q = (c) => c.map((v) => Math.round(v / 4) * 4).join('.');
    const key = `${this.cv.width}x${this.cv.height}|${q(L.top)}|${q(L.bot)}|${L.hz}`;
    if (key === this._plateKey && this._plate) return this._plate;
    const c = (this._plate ||= document.createElement('canvas'));
    c.width = this.cv.width;
    c.height = this.cv.height;
    const g = c.getContext('2d');
    const cell = this.C * this.dpr;
    const cs = Math.round(cell);
    const gw = this.gw;
    const gh = this.gh;
    const hz = Math.round(gh * L.hz);
    const sea = mix3(L.bot, L.top, 0.62).map((v) => v * 0.8);
    const cols = [];
    for (let b = 0; b <= PLATE_BANDS; b++) cols.push(mix3(L.top, L.bot, Math.pow(b / PLATE_BANDS, 1.25)));
    const paths = new Map();
    const add = (col, i, j) => {
      const k = `rgb(${col.map((v) => Math.round(v)).join(',')})`;
      let pth = paths.get(k);
      if (!pth) paths.set(k, (pth = new Path2D()));
      pth.rect(Math.round(i * cell), Math.round(j * cell), cs, cs);
    };
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        // the soft edge: corners rounded off, the last few cells thinning out in dither
        const ex = (Math.min(i, gw - 1 - i) - 1) / 3;
        const ey = (Math.min(j, gh - 1 - j) - 1) / 3;
        const m = Math.min(1, ex, ey, Math.hypot(Math.max(0, ex), Math.max(0, ey)) * 0.8);
        if (m <= 0 || (m < 1 && m < bayer(i, j))) continue;
        if (j > hz) {
          // under the horizon: the cloud sea, darker with depth
          const d = (j - hz) / Math.max(1, gh - hz);
          add(mix3(L.bot, sea, Math.min(1, Math.floor((d * 3 + bayer(i, j) * 0.9)) / 2)), i, j);
          continue;
        }
        const v = (j / Math.max(1, hz)) * PLATE_BANDS;
        const b = Math.min(PLATE_BANDS, Math.floor(v + bayer(i, j) * 0.999));
        add(cols[b], i, j);
      }
    for (const [k, pth] of paths) {
      g.fillStyle = k;
      g.fill(pth);
    }
    this._plateKey = key;
    return c;
  }

  fit() {
    const w = Math.round(this.cv.clientWidth);
    const h = Math.round(this.cv.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!w || !h) return false;
    if (w !== this.w || h !== this.h || dpr !== this.dpr) {
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.cv.width = Math.round(w * dpr);
      this.cv.height = Math.round(h * dpr);
      this.gw = Math.floor(w / this.C);
      this.gh = Math.floor(h / this.C);
      this.A = new Float32Array(this.gw * this.gh);
      if (this.motif) this.HB = new Float32Array(this.gw * this.gh);
    }
    return true;
  }

  // ---- the dot buffer -----------------------------------------------------------------------------
  put(i, j, a) {
    i = Math.round(i);
    j = Math.round(j);
    if (i < 0 || j < 0 || i >= this.gw || j >= this.gh) return;
    const k = j * this.gw + i;
    const B = this._hot ? this.HB : this.A;
    if (a > B[k]) B[k] = a;
  }
  /** (the forge motif) draw what fn draws into the hot layer: lava, embers, glows */
  hot(fn) {
    if (!this.HB) return fn();
    this._hot = true;
    try {
      fn();
    } finally {
      this._hot = false;
    }
  }
  clear(i, j) {
    i = Math.round(i);
    j = Math.round(j);
    if (i < 0 || j < 0 || i >= this.gw || j >= this.gh) return;
    this.A[j * this.gw + i] = 0;
  }
  /** soft round glow in halftone dots (every other cell), density falls from r0 to r1 */
  halo(cx, cy, r0, r1, a, sx = 1) {
    const x0 = Math.max(0, Math.floor(cx - r1 * sx)) & ~1;
    const x1 = Math.min(this.gw - 1, Math.ceil(cx + r1 * sx));
    const y0 = Math.max(0, Math.floor(cy - r1)) & ~1;
    const y1 = Math.min(this.gh - 1, Math.ceil(cy + r1));
    for (let j = y0; j <= y1; j += 2)
      for (let i = x0; i <= x1; i += 2) {
        const d = Math.hypot((i - cx) / sx, j - cy);
        const den = 1 - sstep(r0, r1, d);
        if (den > bayer(i >> 1, j >> 1)) this.put(i, j, a * (0.55 + 0.45 * den));
      }
  }
  /** a filled blob from circles [[x, y, r], ...] with dithered shading (lit top, sparse underside) */
  blob(circles, a, top = 1, under = 0.35) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y, r] of circles) {
      x0 = Math.min(x0, x - r);
      x1 = Math.max(x1, x + r);
      y0 = Math.min(y0, y - r);
      y1 = Math.max(y1, y + r);
    }
    for (let j = Math.floor(y0); j <= Math.ceil(y1); j++)
      for (let i = Math.floor(x0); i <= Math.ceil(x1); i++) {
        let inside = false;
        for (const [x, y, r] of circles) if ((i - x) ** 2 + (j - y) ** 2 <= r * r) inside = true;
        if (!inside) continue;
        const v = (j - y0) / Math.max(1, y1 - y0);
        const den = top + (under - top) * sstep(0.25, 1, v);
        if (den > bayer(i, j)) this.put(i, j, a);
      }
  }
  line(xa, ya, xb, yb, a, step = 1) {
    const n = Math.max(1, Math.round(Math.hypot(xb - xa, yb - ya) / step));
    for (let s = 0; s <= n; s++) this.put(xa + ((xb - xa) * s) / n, ya + ((yb - ya) * s) / n, a);
  }
  flush() {
    const g = this.g;
    const k = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    const plate = this.motif ? this.plate() : null;
    if (plate) g.drawImage(plate, 0, 0);
    const lift = this.motif ? this.L.lift : 0;
    // one pass over the grid: each dot joins the path of its nearest tone, then each tone fills once
    const cell = this.C * k;
    const cs = Math.round(cell);
    const paths = LEVELS.map(() => new Path2D());
    const used = new Uint8Array(LEVELS.length);
    const HB = this.motif ? this.HB : null;
    const hotPaths = HB ? HOT.map(() => new Path2D()) : null;
    for (let j = 0; j < this.gh; j++) {
      const y = Math.round(j * cell);
      for (let i = 0; i < this.gw; i++) {
        const k2 = j * this.gw + i;
        // a hot dot (the forge motif) wins over a plain one in the same cell
        if (HB && HB[k2] > 0.04) {
          let l = 0;
          const hv = HB[k2] + lift;
          while (hv > HOT[l][0]) l++;
          hotPaths[l].rect(Math.round(i * cell), y, cs, cs);
          continue;
        }
        const a = this.A[k2];
        if (a <= 0.02) continue;
        let l = 0;
        while (l < LEVELS.length - 1 && a > (LEVELS[l] + LEVELS[l + 1]) / 2) l++;
        paths[l].rect(Math.round(i * cell), y, cs, cs);
        used[l] = 1;
      }
    }
    const tint = this.motif ? this.L.tint || FORGE_TINT : '246, 250, 244';
    for (let l = 0; l < LEVELS.length; l++) {
      if (!used[l]) continue;
      g.fillStyle = `rgba(${tint}, ${LEVELS[l]})`;
      g.fill(paths[l]);
    }
    if (hotPaths)
      for (let l = 0; l < HOT.length; l++) {
        g.fillStyle = HOT[l][1];
        g.fill(hotPaths[l]);
      }
    // smooth discs on top (the sun and the moon are the only round, unpixelled things, as a highlight)
    for (const [gx, gy, rr, kind, ph] of this.discs) {
      // discs are given in grid units (centre) and in 2-px-dot units (radius)
      const x = gx * this.C + this.C / 2;
      const y = gy * this.C + this.C / 2;
      const r = (rr * this.C) / 2;
      const d = this.discCanvas(r, kind, ph);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(d, Math.round((x - r - 2) * k), Math.round((y - r - 2) * k));
    }
    // (the forge motif) the picker's place: one pip per choice along the foot, the chosen one wide and molten gold
    const pip = this.motif ? this.L.pip : null;
    if (pip && pip[1] > 1) {
      const [at, n] = pip;
      const u = this.C;
      const pw = 3 * u;
      const on = 7 * u;
      const gap = 2 * u;
      const total = (n - 1) * (pw + gap) + on;
      let x = Math.round((this.w - total) / 2 / u) * u;
      const y = this.h - 3 * u;
      g.setTransform(k, 0, 0, k, 0, 0);
      for (let q = 0; q < n; q++) {
        const sel = q === at;
        const wq = sel ? on : pw;
        g.fillStyle = sel ? 'rgba(20, 8, 6, 0.78)' : 'rgba(20, 8, 6, 0.55)';
        g.fillRect(x - u, y - 2 * u, wq + 2 * u, 4 * u);
        g.fillStyle = sel ? 'rgb(255, 206, 118)' : 'rgba(247, 232, 212, 0.56)';
        g.fillRect(x, y - (sel ? u : 0), wq, sel ? 2 * u : u);
        x += wq + gap;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  /** a sun or moon disc on its own little canvas (so the moon's bite does not cut the dots behind it) */
  discCanvas(r, kind, ph) {
    const k = this.dpr;
    const size = Math.ceil((r * 2 + 4) * k);
    const c = (this._disc ||= document.createElement('canvas'));
    if (c.width !== size) c.width = c.height = size;
    const g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, size, size);
    const x = r + 2;
    const y = r + 2;
    g.globalCompositeOperation = 'source-over';
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    // (the forge: a pale warm disc through the ash haze)
    g.fillStyle = this.motif ? this.L.disc || 'rgba(252, 236, 210, 0.92)' : 'rgba(248, 251, 246, 0.96)';
    g.fill();
    if (kind === 'moon') {
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(x + r * 0.58, y - r * 0.34, r * 0.9, 0, TAU);
      g.fill();
      g.globalCompositeOperation = 'source-over';
    }
    // soft dithered cells over the lower right of the disc, like the texture on a paper lantern
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = this.motif ? this.L.shade || 'rgba(120, 62, 40, 0.22)' : 'rgba(60, 74, 62, 0.17)';
    for (let j = -r; j < r; j += 2)
      for (let i = -r; i < r; i += 2) {
        const s = (i + j) / (2 * r);
        if (s > 0.02 && bayer((i + 64) >> 1, (j + 64) >> 1) < s * 0.95) g.fillRect(Math.round(x + i), Math.round(y + j), 2, 2);
      }
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  // ---- the island ---------------------------------------------------------------------------------
  /** the island's top at column i (grid), set by island() */
  topAt(i) {
    const t = this._top;
    if (!t) return 0;
    return t[Math.max(0, Math.min(t.length - 1, Math.round(i - this._ix)))] ?? this._ty;
  }
  island(cx, top, half, depth, o = {}) {
    const { dim = 1, snow = 0, tufts = 1 } = o;
    const i0 = Math.floor(cx - half);
    const i1 = Math.ceil(cx + half);
    this._ix = i0;
    this._ty = top;
    this._top = [];
    for (let i = i0; i <= i1; i++) {
      const u = (i - cx) / half;
      if (Math.abs(u) > 1) {
        this._top.push(top + 3);
        continue;
      }
      const ty = Math.round(top + u * u * 2.4 - Math.sin((u + 0.35) * 2.6) * 0.9);
      this._top.push(ty);
      const jag = (hash(i * 3.1) - 0.5) * 2.4 * (1 - Math.abs(u));
      const by = Math.round(ty + 2 + depth * Math.pow(1 - Math.min(1, Math.abs(u + 0.12) / 1.05), 1.4) + jag);
      this.put(i, ty, (snow ? 0.92 : 0.8) * dim);
      if (snow && Math.abs(u) < 0.96) this.put(i, ty + 1, 0.74 * dim);
      for (let j = ty + 1; j <= ty + 2; j++) if (((i + j) & 1) === 0) this.put(i, j, 0.52 * dim);
      for (let j = ty + 3; j <= by; j++) {
        const f = 1 - (j - ty - 3) / Math.max(1, by - ty - 3);
        if (0.18 + 0.5 * f > bayer(i, j)) this.put(i, j, 0.34 * dim);
      }
      if (tufts && !snow && hash(i * 7.7) > 0.72 && Math.abs(u) < 0.9) this.put(i, ty - 1, 0.46 * dim);
    }
  }
  windmill(x, t, dim = 1, snow = 0) {
    const b = this.topAt(x);
    for (let j = 0; j < 10; j++) {
      const hw = 2 - j * 0.12;
      for (let i = Math.round(x - hw); i <= Math.round(x + hw); i++) this.put(i, b - 1 - j, (i === Math.round(x - hw) ? 0.66 : 0.5) * dim);
    }
    // cap
    this.line(x - 2, b - 11, x + 2, b - 11, (snow ? 0.9 : 0.64) * dim);
    this.line(x - 1, b - 12, x + 1, b - 12, (snow ? 0.9 : 0.64) * dim);
    this.clear(x, b - 2);
    this.clear(x, b - 3);
    const hx = x;
    const hy = b - 10;
    const a0 = t * 0.45;
    for (let s = 0; s < 4; s++) {
      const a = a0 + (s * Math.PI) / 2;
      const ex = hx + Math.cos(a) * 9;
      const ey = hy + Math.sin(a) * 9;
      this.line(hx, hy, ex, ey, 0.72 * dim);
      // the sail cloth: a second, softer line beside the spar
      for (const o of [1.1, 2.1]) {
        const px = -Math.sin(a) * o;
        const py = Math.cos(a) * o;
        this.line(hx + Math.cos(a) * 3 + px, hy + Math.sin(a) * 3 + py, ex + px, ey + py, 0.36 * dim);
      }
    }
    this.put(hx, hy, 0.9 * dim);
  }
  cabin(x, t, o = {}) {
    const { dim = 1, lit = 0, snow = 0, smoke = 1 } = o;
    const b = this.topAt(x);
    const w = 6;
    for (let j = 1; j <= 4; j++) for (let i = x - w / 2; i <= x + w / 2; i++) this.put(i, b - j, (i === x - w / 2 || i === x + w / 2 ? 0.62 : 0.46) * dim);
    // roof
    for (let r = 0; r < 4; r++) for (let i = x - w / 2 - 1 + r; i <= x + w / 2 + 1 - r; i++) this.put(i, b - 5 - r, (snow ? 0.92 : r === 0 ? 0.7 : 0.58) * dim);
    // door and window
    this.clear(x - 1, b - 1);
    this.clear(x - 1, b - 2);
    if (lit > 0.05) {
      this.put(x + 1.5, b - 3, 0.9);
      this.put(x + 2, b - 3, 0.9);
      this.halo(x + 2, b - 3, 1, 5, 0.3 * lit);
    } else this.clear(x + 2, b - 3);
    // chimney and a thread of smoke
    this.put(x + 2, b - 8, 0.6 * dim);
    this.put(x + 2, b - 9, 0.6 * dim);
    if (smoke)
      for (let k = 0; k < 5; k++) {
        const p = (t * 0.25 + k / 5) % 1;
        this.put(x + 2 + Math.sin(p * 5 + k) * 1.2 + p * 3, b - 10 - p * 12, 0.36 * (1 - p) * dim + 0.06);
      }
  }
  tree(x, t, o = {}) {
    const { dim = 1, leaves = 1, bloom = 0, bare = 0, snow = 0, k = 1 } = o;
    const b = this.topAt(x);
    const trunk = Math.round(4 * k);
    for (let j = 1; j <= trunk; j++) {
      this.put(x, b - j, 0.64 * dim);
      if (k > 1.2 && j < trunk - 1) this.put(x + 1, b - j, 0.5 * dim);
    }
    if (bare) {
      const L = (xa, ya, xb, yb, a) => this.line(x + xa * k, b - ya * k, x + xb * k, b - yb * k, a * dim);
      L(0, 4, -3.2, 8.4, 0.62);
      L(0.3, 5, 3.4, 9, 0.62);
      L(0, 4, 0, 10.6, 0.62);
      L(-2, 7, -4.4, 9.2, 0.5);
      L(2.2, 7.6, 4.6, 8.4, 0.5);
      L(0, 9, -1.6, 11.2, 0.5);
      if (snow) for (const [dx, dy] of [[-3.2, 8.9], [3.4, 9.5], [0, 11.1], [-4.4, 9.7], [4.6, 8.9], [-1.6, 11.7]]) this.put(x + dx * k, b - dy * k, 0.92);
      return;
    }
    const sway = Math.sin(t * 0.8) * 0.3;
    const C = [
      [x + sway, b - 8 * k, 4.2 * k],
      [x - 2.6 * k + sway, b - 6.5 * k, 3 * k],
      [x + 2.8 * k + sway, b - 6.8 * k, 3 * k],
    ];
    this.blob(C, 0.52 * dim, 0.95 * leaves, 0.4 * leaves);
    if (bloom)
      for (let n = 0; n < 9 * k * k; n++) {
        const a = hash(n * 9.1) * TAU;
        const r = Math.sqrt(hash(n * 4.3)) * 4.4 * k;
        this.put(x + sway + Math.cos(a) * r, b - 8 * k + Math.sin(a) * r * 0.8, 0.94);
      }
  }

  // ---- the pictures -------------------------------------------------------------------------------
  draw(s, t) {
    if (!this.fit()) return;
    this.A.fill(0);
    if (this.HB) this.HB.fill(0);
    this.discs.length = 0;
    if (this.motif === 'forge') {
      this.forgeLook(s);
      if (this.kind === 'time') this.forgeTime(s, t);
      else if (this.kind === 'sky') this.forgeSky(s, t);
      else this.forgeMood(s, t);
    } else if (this.kind === 'time') this.drawTime(s, t);
    else if (this.kind === 'sky') this.drawSky(s, t);
    else this.drawSeason(s, t);
    this.flush();
  }

  // ---- Ember Forge: the volcano isle (motif 'forge') ------------------------------------------------
  /** this frame's colours: the sky plate, the dot tint, the disc and the pips (s.pick: { time, sky, season } as
   * [index, count], from ui/hud.js) */
  forgeLook(s) {
    const L = this.L;
    L.disc = L.shade = null;
    L.pip = s.pick ? s.pick[this.kind] || null : null;
    if (this.kind === 'time') {
      const h = ((s.hour % 24) + 24) % 24;
      let a = FORGE_HOURS[0];
      let b = FORGE_HOURS[FORGE_HOURS.length - 1];
      for (let i = 0; i < FORGE_HOURS.length - 1; i++)
        if (h >= FORGE_HOURS[i][0] && h <= FORGE_HOURS[i + 1][0]) {
          a = FORGE_HOURS[i];
          b = FORGE_HOURS[i + 1];
          break;
        }
      const k = b[0] > a[0] ? (h - a[0]) / (b[0] - a[0]) : 0;
      L.top = mix3(a[1], b[1], k);
      L.bot = mix3(a[2], b[2], k);
      L.hz = 0.72;
      const day = h >= 5.5 && h <= 20.5;
      const low = day ? 1 - sstep(0.1, 0.5, Math.sin(((h - 5.5) / 15) * Math.PI)) : 0;
      L.tint = day ? (low > 0.5 ? '255, 232, 208' : null) : '204, 216, 255';
      L.lift = low > 0.5 && h > 12 ? 0.1 : 0;
      if (day) {
        const c = mix3([255, 238, 168], h < 12 ? [255, 176, 140] : [255, 138, 70], low);
        L.disc = `rgba(${c.map((v) => Math.round(v)).join(', ')}, 0.97)`;
        L.shade = 'rgba(150, 60, 30, 0.2)';
      } else {
        L.disc = 'rgba(216, 228, 255, 0.96)';
        L.shade = 'rgba(60, 70, 130, 0.24)';
      }
      return;
    }
    const row = this.kind === 'sky' ? FORGE_SKIES[s.weather] || FORGE_SKIES.clear : FORGE_MOODS[((s.season % 4) + 4) % 4];
    L.top = row[0];
    L.bot = row[1];
    L.tint = row[2];
    L.lift = row[3];
    L.hz = this.kind === 'sky' ? 0.74 : 0.76;
    if (this.kind === 'sky') {
      L.disc = 'rgba(255, 238, 168, 0.97)';
      L.shade = 'rgba(150, 60, 30, 0.2)';
    }
  }
  /**
   * The volcano on its floating rock: the rock (the island's own shape), a cone with a crater, a lava seam down its
   * face and a short run of lava to the rim, the lava fall pouring off the rock's right edge, the vent's glow, a smoke
   * plume, a forge hut with a lit door and a smoking chimney, and a charred tree. Returns the vent { x, y }.
   * o: { dim, ash (the cover, 0..1), heat (the lava's glow, 0..1), plume (smoke, 0..1), wind (the plume's lean),
   * shake (grid units), lit (the hut's door and chimney, 0..1), puff (plume speed) }
   */
  volcano(cx, top, half, depth, t, o = {}) {
    const { dim = 1, ash = 0, heat = 0.5, plume = 0.6, wind = 1, shake = 0, lit = 0.5, puff = 1 } = o;
    cx += shake;
    this.island(cx, top, half, depth, { dim, snow: ash > 0.5 ? 1 : 0, tufts: 0 });
    const cc = Math.round(cx - half * 0.16);
    const bw = half * 0.62;
    const ch = Math.max(7, Math.min(top - 12, half * 0.62));
    const crater = 0.17;
    let ventY = top;
    for (let i = Math.floor(cc - bw); i <= Math.ceil(cc + bw); i++) {
      const u = (i - cc) / bw;
      if (Math.abs(u) > 1) continue;
      const base = this.topAt(i);
      let h = ch * Math.pow(Math.min(1, (1 - Math.abs(u)) / (1 - crater)), 1.2);
      if (Math.abs(u) < crater) h -= 1.7 * (1 - (u / crater) ** 2);
      h += (hash(i * 5.3) - 0.5) * 0.8 * (1 - Math.abs(u));
      const y0 = Math.round(base - h);
      if (i === cc) ventY = y0;
      const litSide = u < 0.05;
      const span = Math.max(1, base - y0);
      for (let j = y0; j < base; j++) {
        const d = j - y0;
        if (d === 0) {
          this.put(i, j, (ash > 0.3 ? 0.92 : litSide ? 0.82 : 0.6) * dim);
          continue;
        }
        if (d === 1 && ash > 0.3 && Math.abs(u) > crater) {
          this.put(i, j, 0.7 * dim);
          continue;
        }
        // the rock: fuller on the lit (left) face, sparse in the shade, a little fuller again at the foot
        const f = d / span;
        const den = (litSide ? 0.6 : 0.3) + 0.12 * f - (litSide ? 0.16 : 0.06) * (1 - f) * (d < 3 ? 1 : 0);
        // faint strata: every few rows a little brighter
        const band = (j + Math.round(u * 3)) % 5 === 0 ? 0.08 : 0;
        if (den + band > bayer(i, j)) this.put(i, j, (litSide ? 0.48 : 0.36) * dim + band);
      }
    }
    // the charred tree at the left end
    const tx = Math.round(cx - half * 0.86);
    const tb = this.topAt(tx);
    const L = (xa, ya, xb, yb, a) => this.line(tx + xa, tb - ya, tx + xb, tb - yb, a * dim);
    L(0, 1, 0, 6.6, 0.64);
    L(0, 4, -2.2, 6.8, 0.56);
    L(0, 5, 2.4, 7.6, 0.56);
    L(-2.2, 6.8, -3, 7.4, 0.5);
    this.hot(() => this.put(tx + 1, tb - 6, 0.3 + 0.3 * heat * (0.6 + 0.4 * Math.sin(t * 2.1))));
    // the forge hut on the right, its chimney smoking
    this.forgeHut(Math.round(cx + half * 0.6), t, { dim, ash, lit });
    // the lava: a seam down the cone's face, a short run along the top to the rim, the fall off the edge
    const vx = cc;
    const fx = Math.round(cx + half * 0.9);
    this.hot(() => {
      const x1 = cc + bw * 0.46;
      const n = 40;
      for (let s = 0; s <= n; s++) {
        const p = s / n;
        const x = cc + 1 + p * (x1 - cc - 1) + Math.sin(p * 9 + 1) * 1.1 * (1 - p * 0.5);
        const yb = this.topAt(x);
        const y = ventY + 1 + p * (yb - ventY - 1);
        const flow = 0.55 + 0.45 * Math.sin(p * 22 - t * 2.6);
        this.put(x, y, heat * (0.42 + 0.5 * flow));
      }
      for (let i = Math.round(x1); i <= fx; i++) {
        const flow = 0.55 + 0.45 * Math.sin(i * 0.8 - t * 3);
        this.put(i, this.topAt(i), heat * (0.3 + 0.36 * flow));
      }
      const fy = this.topAt(fx);
      for (let j = fy; j < this.gh; j++) {
        const fall = (j - fy) / Math.max(1, this.gh - fy);
        for (const dx of [0, 1]) {
          const flow = 0.5 + 0.5 * Math.sin(j * 0.9 - t * 7 + dx * 1.7);
          if (flow * (1 - fall * 0.55) > bayer(fx + dx, j) * 0.8) this.put(fx + dx + Math.round(fall * 1.4), j, heat * (0.36 + 0.52 * flow) * (1 - fall * 0.4));
        }
      }
      // where it meets the cloud sea, and the vent's throat
      this.halo(fx + 1, this.gh - 1, 1, 6, 0.32 * heat);
      this.halo(vx, ventY + 1, 0.8, 2.6 + 3.4 * heat, 0.3 + 0.55 * heat);
    });
    // the plume: puffs rising off the vent, leaning with the wind
    if (plume > 0.02) {
      const n = 7;
      for (let k = 0; k < n; k++) {
        const p = (t * 0.06 * puff + k / n) % 1;
        const x = vx + p * 14 * wind + Math.sin(t * 0.5 + k * 1.9) * 1.1 * p;
        const y = ventY - 1.5 - p * Math.max(8, ventY - 5);
        const r = (1.1 + p * 3.8) * (0.55 + 0.45 * plume);
        this.blob([[x, y, r]], plume * (0.66 * (1 - p) + 0.16) * dim, 0.95, 0.4);
      }
    }
    return { x: vx, y: ventY };
  }
  /** the forge hut: stone walls, a steep roof, a tall chimney (smoking, its mouth warm), the door lit from inside */
  forgeHut(x, t, o = {}) {
    const { dim = 1, ash = 0, lit = 0.5 } = o;
    const b = this.topAt(x);
    for (let j = 1; j <= 4; j++) for (let i = x - 3; i <= x + 3; i++) this.put(i, b - j, (i === x - 3 ? 0.66 : i === x + 3 ? 0.4 : 0.48) * dim);
    for (let r = 0; r < 3; r++) for (let i = x - 4 + r; i <= x + 4 - r; i++) this.put(i, b - 5 - r, (ash > 0.3 ? 0.9 : r === 0 ? 0.72 : 0.6) * dim);
    for (let j = 5; j <= 10; j++) {
      this.put(x + 2, b - j, 0.66 * dim);
      this.put(x + 3, b - j, 0.5 * dim);
    }
    for (const [i, j] of [[x - 1, b - 1], [x, b - 1], [x - 1, b - 2], [x, b - 2]]) this.clear(i, j);
    this.hot(() => {
      const k = lit * (0.85 + 0.15 * Math.sin(t * 3.1));
      this.put(x - 1, b - 1, 0.9 * k);
      this.put(x, b - 1, 0.9 * k);
      this.put(x - 1, b - 2, 0.66 * k);
      this.put(x, b - 2, 0.66 * k);
      this.put(x + 2, b - 11, 0.5 * lit);
      this.put(x + 3, b - 11, 0.4 * lit);
      this.put(x - 2, b, 0.32 * lit);
      this.put(x + 1, b, 0.32 * lit);
    });
    for (let k = 0; k < 5; k++) {
      const p = (t * 0.22 + k / 5) % 1;
      this.put(x + 2.5 + Math.sin(p * 5 + k) * 1.1 + p * 3.5, b - 12 - p * 10, 0.4 * (1 - p) * dim + 0.06);
    }
  }

  /** the sun (or the moon) on its track over the volcano; the low sun glows ember along the horizon at dusk */
  forgeTime(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.72);
    const h = ((s.hour % 24) + 24) % 24;
    const day = h >= 5.5 && h <= 20.5;
    const p = day ? (h - 5.5) / 15 : ((h - 20.5 + 24) % 24) / 9;
    const rx = gw * 0.4;
    const ry = top - 9;
    for (let a = 0; a <= Math.PI + 1e-3; a += Math.PI / 40) this.put(Math.round(cx + Math.cos(a) * rx) & ~1, Math.round(top - Math.sin(a) * ry) & ~1, 0.18);
    const a = Math.PI - p * Math.PI;
    const sx = cx + Math.cos(a) * rx;
    const sy = top - Math.sin(a) * ry;
    // (the forge's low sun glows ember along the horizon for longer: the smoky mornings, the blood-orange dusk)
    const low = 1 - sstep(0.1, 0.5, Math.sin(a));
    if (!day) {
      for (const [u, v, ph] of this.stars) {
        const tw = 0.5 + 0.5 * Math.sin(t * 0.9 + ph);
        if (tw > 0.25) this.put(Math.round(4 + u * (gw - 8)), Math.round(3 + v * (top - 10)), 0.22 + 0.45 * tw);
      }
    }
    // the haze: a wide, soft glow round the sun (the moon's is small)
    this.halo(sx, sy, day ? 4.6 : 4.2, day ? 19 : 11, day ? 0.36 : 0.3);
    if (day && low > 0) this.hot(() => this.halo(sx, top - 1, 2, 18 * low, 0.5 * low, 2.4));
    this.volcano(cx, top, gw * 0.3, 14, t, { dim: day ? 1 : 0.76, heat: day ? 0.5 : 0.95, lit: day ? 0.45 : 1, plume: day ? 0.62 : 0.5 });
    this.discs.push([sx, sy, day ? 9 : 8, day ? 'sun' : 'moon', t]);
  }

  /** the forge's six weathers over the volcano (env's ids: clear, cloudy Smoke, rain Ember rain, snow Ash fall,
   * fog Steam, storm the Fire blizzard) */
  forgeSky(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.74);
    const w = s.weather;
    const storm = w === 'storm';
    const drift = Math.sin(t * 0.13) * 3;
    const ca = [
      [cx - 9 + drift, 15, 5.2],
      [cx - 2 + drift, 11, 7.4],
      [cx + 7 + drift, 14, 6],
      [cx + 13 + drift, 17, 3.8],
      [cx - 14 + drift, 18, 3.4],
    ];
    const cb = ca.map(([x, y, r]) => [x + 22 - drift * 1.6, y - 4, r * 0.62]);
    if (w === 'clear') {
      const sx = cx + gw * 0.25;
      this.halo(sx, 13, 4.4, 17, 0.36);
      this.discs.push([sx, 13, 7, 'sun', t]);
      // a thin band of haze along the horizon
      for (let j = top - 7; j < top - 1; j++) for (let i = 0; i < gw; i++) if (0.2 * (1 - Math.abs(j - top + 4) / 3.5) > bayer(i, j)) this.put(i, j, 0.2);
    }
    if (w === 'cloudy') {
      this.blob(cb, 0.3, 0.85, 0.3);
      this.blob(ca, 0.54, 1, 0.5);
    }
    if (w === 'rain') this.blob(ca, 0.4, 0.8, 0.3);
    if (storm) {
      this.blob(ca.map(([x, y, r]) => [x, y - 2, r]), 0.34, 0.85, 0.4);
      // the red glow over the crater
      this.hot(() => this.halo(cx - gw * 0.04, top - 16, 4, 24, 0.24, 1.6));
    }
    const fogDim = w === 'fog' ? 0.72 : 1;
    const v = this.volcano(cx, top, gw * 0.28, 12, t, {
      dim: fogDim,
      ash: w === 'snow' ? 1 : 0,
      heat: storm ? 1 : w === 'fog' ? 0.42 : 0.6,
      plume: w === 'cloudy' ? 1 : storm ? 0.5 : w === 'fog' ? 0.3 : 0.62,
      wind: storm ? 2.2 : 1,
      lit: storm ? 0.9 : 0.55,
      puff: storm ? 2.2 : 1,
    });
    if (w === 'rain') {
      // embers drifting down, slow and swaying, each with a faint trail
      this.hot(() => {
        for (let k = 0; k < 26; k++) {
          const [u, ph, sp] = this.drops[k];
          const len = top - 18;
          const y = 18 + ((ph * len + t * 4.5 * sp) % len);
          const x = cx - 22 + u * 46 + Math.sin(t * 0.8 + k) * 1.6 + drift;
          this.put(x, y, 0.45 + 0.5 * (0.5 + 0.5 * Math.sin(t * 3 + k * 2.3)));
        }
      });
      for (let k = 0; k < 26; k++) {
        const [u, ph, sp] = this.drops[k];
        const len = top - 18;
        const y = 18 + ((ph * len + t * 4.5 * sp) % len);
        const x = cx - 22 + u * 46 + Math.sin(t * 0.8 + k) * 1.6 + drift;
        this.put(x, y - 1, 0.2);
      }
    }
    if (w === 'snow') {
      for (const [u, ph, sp, sw] of this.flakes) {
        const len = top - 6;
        const y = 4 + ((ph * len + t * 3.6 * sp) % len);
        const x = u * gw + Math.sin(t * 0.6 + sw) * 1.6;
        this.put(x, y, 0.62);
      }
    }
    if (w === 'fog') {
      // steam rising in soft columns off the rock, drifting as it climbs
      for (let b = 0; b < 7; b++) {
        const x0 = 6 + (b * (gw - 12)) / 6;
        for (let j = 3; j < top + 2; j++) {
          const up = 1 - (j - 3) / (top - 1);
          const x = x0 + Math.sin(j * 0.22 + t * 0.9 + b * 1.3) * (1.5 + up * 3) + up * 4;
          for (let dx = -2; dx <= 2; dx++) {
            const den = (0.36 - Math.abs(dx) * 0.12) * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, (j - 3) / (top - 4))));
            if (den > bayer(Math.round(x + dx), j)) this.put(x + dx, j, 0.3);
          }
        }
      }
    }
    if (storm) {
      // the gale: streaks of burning ash driven sideways, most of them hot
      for (let k = 0; k < 44; k++) {
        const [u, ph, sp] = this.drops[k];
        const span = gw + 12;
        const x = ((u * span + t * 46 * sp) % span) - 6;
        const y = 6 + ph * (top + 4) + Math.sin(t * 2 + k) * 0.8;
        const n = 2 + Math.round(sp * 2);
        const hotOne = k % 5 !== 0;
        const draw = () => {
          for (let q = 0; q < n; q++) this.put(x - q, y - q * 0.28, (hotOne ? 0.9 : 0.62) * (1 - q / (n + 1)));
        };
        if (hotOne) this.hot(draw);
        else draw();
      }
      // volcanic lightning in the ash over the vent
      const cyc = t % 4.6;
      if (cyc < 0.32) {
        const f = 1 - cyc / 0.32;
        let x = v.x + 2;
        let y = 3;
        const pts = [[x, y]];
        for (let k = 0; k < 4; k++) {
          x += k % 2 ? -2.6 : 2.4;
          y += Math.max(2, (v.y - 6) / 4);
          pts.push([x, y]);
        }
        for (let k = 0; k < pts.length - 1; k++) this.line(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], 0.95 * f + 0.05);
        this.halo(v.x + 2, 6, 3, 14, 0.28 * f);
      }
    }
  }

  /** the volcano's mood (the season slot: 0 Stirring, 1 Awake, 2 Rumbling, 3 Asleep) */
  forgeMood(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.76);
    const mood = ((s.season % 4) + 4) % 4;
    const asleep = mood === 3;
    const awake = mood === 1;
    const rumbling = mood === 2;
    // rumbling: the rock shakes in short fits
    const fit = rumbling ? sstep(0.2, 0.5, Math.sin(t * 1.4)) : 0;
    const shake = Math.round((Math.sin(t * 31) * 0.7 + Math.sin(t * 19) * 0.5) * fit);
    const v = this.volcano(cx, top, gw * 0.36, 16, t, {
      ash: asleep ? 1 : 0,
      heat: asleep ? 0.22 : awake ? 1 : rumbling ? 0.72 : 0.5,
      plume: asleep ? 0.22 : rumbling ? 1 : awake ? 0.5 : 0.62,
      puff: rumbling ? 1.8 : asleep ? 0.6 : 1,
      lit: asleep ? 0.2 : awake ? 1 : 0.6,
      shake,
    });
    if (rumbling && fit > 0.1) {
      // shake marks either side of the cone
      for (const sx of [-1, 1]) for (let q = 0; q < 3; q++) this.put(v.x + sx * (gw * 0.3 + q * 2), top - 6 - q * 2 + (q % 2), 0.4 * fit);
    }
    if (awake || rumbling) {
      // awake: a fountain of sparks that climbs well over the vent and spreads as it falls back; rumbling: a few
      // lava bombs that arc out and drop onto the flanks
      const n = awake ? 34 : 4;
      this.hot(() => {
        for (let k = 0; k < n; k++) {
          const [u, ph, sp] = this.drops[k];
          const p = (t * (awake ? 0.36 : 0.24) * (0.75 + sp * 0.35) + ph) % 1;
          let x;
          let y;
          if (awake) {
            const vy = -(40 + sp * 14);
            x = v.x + (u - 0.5) * 24 * p;
            y = v.y - 1 + vy * p - vy * 0.92 * p * p;
          } else {
            const vy = -22 * (0.8 + sp * 0.2);
            x = v.x + (u - 0.5) * 40 * p;
            y = v.y - 1 + vy * p + 27 * p * p;
          }
          if (y > top + 2) continue;
          const a = 1 - p * (awake ? 0.7 : 0.6);
          this.put(x, y, a);
          if (!awake) {
            this.put(x + 1, y, a * 0.7);
            this.put(x, y + 1, a * 0.7);
          } else if (p < 0.5) this.put(x, y + 1, a * 0.45);
        }
      });
    }
  }
  /** the sun (or the moon) on its track over the island */
  drawTime(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.7);
    const h = ((s.hour % 24) + 24) % 24;
    const day = h >= 5.5 && h <= 20.5;
    const p = day ? (h - 5.5) / 15 : (((h - 20.5 + 24) % 24) / 9);
    const rx = gw * 0.4;
    const ry = top - 9;
    // the track: a dotted half ellipse
    for (let a = 0; a <= Math.PI + 1e-3; a += Math.PI / 40) this.put(Math.round(cx + Math.cos(a) * rx) & ~1, Math.round(top - Math.sin(a) * ry) & ~1, 0.2);
    const a = Math.PI - p * Math.PI;
    const sx = cx + Math.cos(a) * rx;
    const sy = top - Math.sin(a) * ry;
    const low = 1 - sstep(0.12, 0.3, Math.sin(a));
    const lit = day ? 0 : 1;
    if (!day) {
      for (const [u, v, ph] of this.stars) {
        const tw = 0.5 + 0.5 * Math.sin(t * 0.9 + ph);
        if (tw > 0.25) this.put(Math.round(4 + u * (gw - 8)), Math.round(3 + v * (top - 10)), 0.25 + 0.5 * tw);
      }
    }
    // glow: round, spread along the horizon when the sun is low
    this.halo(sx, sy, day ? 5 : 4.4, day ? 16 : 12, day ? 0.5 : 0.34);
    if (day && low > 0) this.halo(sx, top - 1, 2, 16 * low, 0.36 * low, 2.2);
    this.island(cx, top, gw * 0.3, 15, { dim: day ? 1 : 0.78 });
    this.windmill(cx - gw * 0.15, t, day ? 1 : 0.78);
    this.cabin(cx + gw * 0.02, t, { dim: day ? 1 : 0.78, lit });
    this.tree(cx + gw * 0.18, t, { dim: day ? 1 : 0.78 });
    this.discs.push([sx, sy, day ? 9 : 8, day ? 'sun' : 'moon', t]);
  }

  /** the weather over the island */
  drawSky(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.72);
    const w = s.weather;
    const snowy = w === 'snow';
    const fog = w === 'fog';
    const drift = Math.sin(t * 0.13) * 3;
    const ca = [
      [cx - 9 + drift, 17, 5.2],
      [cx - 2 + drift, 13, 7.4],
      [cx + 7 + drift, 16, 6],
      [cx + 13 + drift, 19, 3.8],
      [cx - 14 + drift, 20, 3.4],
    ];
    const cb = ca.map(([x, y, r]) => [x + 22 - drift * 1.6, y - 5, r * 0.62]);
    if (w === 'clear') {
      const sx = cx + gw * 0.18;
      const sy = 15;
      this.halo(sx, sy, 4.6, 14, 0.46);
      const a0 = t * 0.12;
      for (let k = 0; k < 8; k++) {
        const a = a0 + (k * TAU) / 8;
        for (let r = 8; r <= (k % 2 ? 10 : 12); r += 2) this.put(sx + Math.cos(a) * r, sy + Math.sin(a) * r, 0.62);
      }
      this.discs.push([sx, sy, 8, 'sun', t]);
    }
    if (w === 'cloudy') {
      this.blob(cb, 0.4, 0.9, 0.3);
      this.blob(ca, 0.8, 1, 0.42);
    }
    if (w === 'rain' || w === 'storm' || snowy) {
      const storm = w === 'storm';
      if (storm) this.blob(cb, 0.3, 0.75, 0.25);
      this.blob(ca, storm ? 0.52 : snowy ? 0.74 : 0.62, storm ? 0.85 : 1, storm ? 0.5 : 0.42);
      if (!snowy) {
        const n = storm ? 44 : 30;
        for (let k = 0; k < n; k++) {
          const [u, ph, sp] = this.drops[k];
          const x0 = cx - 16 + u * 34 + drift;
          const len = top - 26;
          const y = 25 + ((ph * len + t * 22 * sp * (storm ? 1.5 : 1)) % len);
          const x = x0 - (y - 25) * (storm ? 0.22 : 0.12);
          this.put(x, y, 0.6);
          this.put(x + 0.25, y - 1, 0.36);
        }
      }
      if (storm) {
        const cyc = t % 5.5;
        if (cyc < 0.34) {
          const f = 1 - cyc / 0.34;
          let x = cx + 3 + drift;
          let y = 22;
          const pts = [[x, y]];
          for (let k = 0; k < 5; k++) {
            x += k % 2 ? -3 : 3;
            y += 4.5;
            pts.push([x, y]);
          }
          for (let k = 0; k < pts.length - 1; k++) this.line(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], 0.95 * f + 0.05);
          this.halo(cx + drift, 14, 4, 20, 0.3 * f);
        }
      }
    }
    if (snowy) {
      for (const [u, ph, sp, sw] of this.flakes) {
        const len = top - 22;
        const y = 22 + ((ph * len + t * 5 * sp) % len);
        const x = cx - 22 + u * 46 + Math.sin(t * 0.7 + sw) * 1.6;
        this.put(x, y, 0.78);
      }
    }
    this.island(cx, top, gw * 0.28, 13, { dim: fog ? 0.7 : 1, snow: snowy ? 1 : 0 });
    this.windmill(cx - gw * 0.13, t * (w === 'storm' ? 2.2 : w === 'clear' ? 0.8 : 1.2), fog ? 0.7 : 1, snowy);
    this.cabin(cx + gw * 0.03, t, { dim: fog ? 0.7 : 1, snow: snowy ? 1 : 0, smoke: w !== 'storm' });
    this.tree(cx + gw * 0.18, t, { dim: fog ? 0.7 : 1 });
    if (fog) {
      // soft bands of mist drifting past at different speeds
      for (let b = 0; b < 5; b++) {
        const y = 10 + b * 9;
        const sp = (b % 2 ? -1 : 1) * (1.4 + b * 0.5);
        for (let j = y; j < y + 6; j++)
          for (let i = 0; i < gw; i++) {
            const n = 0.55 + 0.45 * Math.sin((i + t * sp) * 0.09 + b * 1.7) * Math.sin((i - t * sp * 0.6) * 0.041 + b);
            const edge = 1 - Math.abs((j - y - 2.5) / 3.2);
            if (n * edge * 0.8 > bayer(i, j)) this.put(i, j, 0.4);
          }
      }
    }
  }

  /** the island through the seasons */
  drawSeason(s, t) {
    const gw = this.gw;
    const gh = this.gh;
    const cx = gw / 2;
    const top = Math.round(gh * 0.7);
    const se = ((s.season % 4) + 4) % 4;
    const winter = se === 3;
    if (se === 1) {
      const sx = cx + gw * 0.33;
      this.halo(sx, 13, 4, 12, 0.42);
      this.discs.push([sx, 13, 6.4, 'sun', t]);
    }
    this.island(cx, top, gw * 0.36, 18, { snow: winter ? 1 : 0, tufts: !winter });
    this.windmill(cx - gw * 0.22, t, 1, winter);
    this.cabin(cx - gw * 0.04, t, { snow: winter ? 1 : 0 });
    const tx = Math.round(cx + gw * 0.16);
    if (se === 0) this.tree(tx, t, { bloom: 1, leaves: 0.78, k: 1.55 });
    else if (se === 1) this.tree(tx, t, { leaves: 1.05, k: 1.55 });
    else if (se === 2) this.tree(tx, t, { leaves: 0.6, k: 1.55 });
    else this.tree(tx, t, { bare: 1, snow: 1, k: 1.55 });
    // what drifts in the air
    if (se === 0)
      for (let k = 0; k < 12; k++) {
        const [u, ph, sp] = this.drops[k];
        const p = (ph + t * 0.05 * sp) % 1;
        this.put(tx - 10 + u * 34 + p * 22, top - 30 + p * 26 + Math.sin(t + k) * 1.5, 0.66);
      }
    if (se === 2)
      for (let k = 0; k < 10; k++) {
        const [u, ph, sp, sw] = this.flakes[k];
        const p = (ph + t * 0.06 * sp) % 1;
        const x = tx - 4 + u * 10 + Math.sin(t * 1.4 + sw) * 3 + p * 10;
        const y = top - 12 + p * 22;
        const flip = Math.sin(t * 3 + sw) > 0;
        this.put(x, y, 0.72);
        this.put(x + (flip ? 1 : -1), y + (flip ? 0 : 1), 0.5);
      }
    if (winter)
      for (const [u, ph, sp, sw] of this.flakes) {
        const len = gh - 4;
        const y = 2 + ((ph * len + t * 4 * sp) % len);
        const x = u * gw + Math.sin(t * 0.6 + sw) * 1.5;
        this.put(x, y, 0.7);
      }
  }
}
