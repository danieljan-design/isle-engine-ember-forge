// The story's timeline (docs/forge/DESIGN.md section 7, docs/forge/quest.md): the great hammer's reforging (the
// lead-in), the finale's beats, the view the finale frames in play, and the small pure curves quest.js drives the
// other modules with. Nothing here touches the scene: quest.js plays it, in play and as a pure function of time.
//
// One clock for all of it, the finale's t in seconds: 0 is the great hammer's blow on the great anvil (the moment the
// forges' FIN and the folk's FINALE count from); the reforging runs before it, from -LEAD.

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * The lead-in, seconds from the reforging's start (E at the great anvil, once the smith stands at it). The smith's
 * acts (characters-smith.js) run back to back, each started a little before the last ends, so he never stands idle.
 */
export const SEQ = {
  // 'reforge' { tool: 'hammer' }: three ringing strokes with his own small hammer at 0.92, 2.02 and 3.12 s; the pieces
  // close up on each and join with a gold flash on the third (forges.reforge(t) on the same clock)
  reforge: 0,
  // 'pickup' { item: 'great' }: he reaches for the joined hammer and takes it off the anvil 0.55 s in, then lifts it
  // high in both fists (the reforge act's own lift with the small hammer is cut short here)
  pickup: 3.36,
  take: 3.91, // the joined hammer leaves the anvil (forges' REFORGE.lift is set to this at build)
  // 'strike' { tool: 'great' }: from overhead, down onto the great anvil...
  strike: 5.2,
  hit: 5.86, // ...its blow lands 0.66 s in: the finale's t 0
};
/** seconds of lead-in before the finale's t 0: finale(t) runs from -LEAD */
export const LEAD = SEQ.hit;

/** The finale, seconds from the great hammer's blow (t 0). The Great Forge's own beats are forges-great.js FIN, the
 * folk's are folk.js FINALE (both on this clock); these are the rest. */
export const FIN = {
  // a day eases into an ember dusk from the blow over hourDur (a night keeps its hour), so the town lighting reads
  hour: 19.8,
  hourDur: 6.5,
  // forges: the door's ring glows at 0.4, 1.4, 2.4; the roar at 3.0; the door swings open 3.6 to 7.2; lit at 7.5
  // the roar blows the town's lights out: every window and lamp goes dark (the town holds its breath) until the wave
  blackout: 3.0,
  // sky.erupt: the rumble as the door swings open, the fireworks fountain bursts over the crater at `burst` (the view
  // is out by then; the ravens scatter), and two more bursts as the wave runs down the walls: [call at, size, lead]
  erupt: [[3.8, 1, 1.2], [6.9, 0.85, 0.6], [9.5, 0.95, 0.6]],
  burst: 5.0,
  // the volcano's heat (sky.heatBoost): up from the roar, held, eased back: [up from, full at, down from, back at]
  heat: [3.0, 6.0, 16.0, 24.0],
  // the lava rivers brighter and faster (lava.surge), and the charred trees' embers (flora.smoulder, to `k`)
  surge: [3.6, 6.6, 17.0, 23.0],
  smoulder: { at: [4.6, 7.0, 18.0, 22.0], k: 2.4 },
  // the windows light in a wave from the top of the crater walls down (buildings.lightWave 0 -> 1)...
  wave: [5.4, 10.6],
  // ...and every lamp and brazier out from the great anvil at `speed` m/s from t0 (the great brazier of Cinder Square
  // about 9.3 s); the Lantern Row's lamps are the moths' (folk FINALE.lamps)
  lamps: { t0: 5.4, speed: 11 },
  // the smith: he turns from the anvil to the door as it starts to glow, round to the Old Smith's ghost as she forms
  // (folk FINALE.ghost 12.5), nods back to her (her nod is down 15.6 to 18.0 s, held 16.1 to 17.6), mural 7 appears beside the Great Forge,
  // and he cheers with the great hammer on his shoulder
  turn: 0.9,
  turnGhost: 13.2,
  nod: 16.9,
  mural: 19.4,
  cheer: 19.7,
  // the finale proper ends: the folk and the Great Forge carry on by themselves, saved as done
  end: 20,
  // play: the view eases out to the whole crater, holds through the eruption and the wave, comes back to the smith
  // for the ghost, and hands back to the follow camera
  out: [2.4, 5.2],
  back: [10.8, 13.2],
  release: 21.2,
  // the Hearth Tortoise (filled in at build from folk): he wakes at folk FINALE.tortoise (2.5 s), climbs out by about
  // 12 s, walks his way up to the Great Forge at 1 m/s and lies down by it: `arrive` he is there, `lay` he lies, `dur`
  // is finale(t)'s end (a few seconds after)
  tortoise: 2.5,
  arrive: 0,
  lay: 0,
  dur: 0,
};

/** live tunables (window.__forge.quest.LOOK) */
export const LOOK = {
  // where the smith stands to reforge: metres from the anvil's middle across it (negative: its back, the door's side,
  // so from the default view he faces you over the anvil, clear of the guildhall's roof, with the door behind him),
  // and how far along the anvil (towards its east end, where the pieces lie) he strikes
  stand: -1.25,
  along: 0.5,
  // the Old Smith's ghost forms at the anvil's west end, facing him across it: from the default view the two stand side
  // by side in profile and her embers show against the open door's dark iron leaf (the plan's spot is in front of the
  // glowing furnace, where an ember figure is lost, and is where he stands now)
  ghost: { along: -1.9, across: 0.25 },
  // the anvil's face height he aims the strokes at, and where he reaches for the joined hammer (chest high, not tiptoe)
  reachDrop: 0.25,
  // play: the finale's whole view (the Great Forge at the top, the Lantern Row and Cinder Square under it, the vent's
  // eruption over the vent at the top) and the close views: the reforging (lead: ppu) and the ghost (between the smith
  // and her, `up` over the terrace, `toward` the door, ppu)
  // Look round 1 (Q1): the wide sits between the Great Forge and Cinder Square at ppu 7.5 from az 40, the door in the
  // upper third and the town under it (it was the whole crater at ppu 5.4: the door 60 px); the close comes round to az
  // 60, where the guildhall's back roof (az 0 to 40 from the anvil) and house9 (about 48) stand clear of the smith and
  // the ghost, her back to the dark iron leaf and the furnace over her shoulder, both in the middle third at ppu 21.
  // `az` is the camera's azimuth; the lead-in comes round to the close's az too, and the release hands back the
  // azimuth you had.
  wide: { x: -4, y: 12.2, z: -24, ppu: 7.5, az: 40 },
  // (look round 2, Q1: the lead-in at ppu 26 (was 19), tighter than the close, so the three strokes fill the middle
  // third under the door and the guildhall's roof slides out of the lower left; `leadToward` m towards the door)
  close: { lead: 26, leadToward: 0, up: 1.5, toward: 0, ppu: 21, az: 60 },
  // seconds of the rig's own easing on top of the path (rig.ease: higher is snappier)
  ease: 5,
  // the hammer's pieces glint and the ravens circle the nearest one once this many forges burn
  hint: 2,
  circle: { r: 4.2, up: 6.5, for: 24, every: 40 },
  // E reach for the forges, the pieces and the murals (the interactables' r)
  reach: { forge: 0.95, piece: 0.8, mural: 1.1, anvil: 1.3 },
  // the picture card shows this long into the act (the smith has looked up; he has held the piece up and lowered it)
  card: { mural: 1.3, piece: 2.5 },
};

/** is h a daytime hour the finale eases into the dusk from? */
export const isDay = (h) => h >= 5.6 && h < FIN.hour - 0.6;

/** the hour at finale time t, from the hour h0 it started at (a night keeps its hour) */
export function hourAt(t, h0) {
  if (!isDay(h0)) return h0;
  const u = sstep(0, FIN.hourDur, t);
  return h0 + (FIN.hour - h0) * u;
}

/** a hill: 0 before a, up to 1 by b, held to c, back to 0 by d (smoothsteps) */
export function hill(t, [a, b, c, d]) {
  if (t <= a || t >= d) return 0;
  if (t < b) return sstep(a, b, t);
  if (t <= c) return 1;
  return 1 - sstep(c, d, t);
}

/** azimuths (degrees) eased the short way round; undefined (keep the rig's own) when either end has none */
export function azLerp(a, b, e) {
  if (a === undefined || b === undefined) return b ?? a;
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (((a + d * e) % 360) + 360) % 360;
}

/**
 * The view the finale frames at t (play, or a scrub asked for it): from the follow view `from` out to the whole
 * crater, held, back in close on the smith `close`; null outside the glide. Positions ease linearly in the smoothstep,
 * the zoom in log space, so the move feels even.
 */
export function camAt(t, from, wide, close, out) {
  if (t < FIN.out[0] || t >= FIN.release) return null;
  const mix = (a, b, e) => {
    out.x = lerp(a.x, b.x, e);
    out.y = lerp(a.y, b.y, e);
    out.z = lerp(a.z, b.z, e);
    out.ppu = Math.exp(lerp(Math.log(a.ppu), Math.log(b.ppu), e));
    out.az = azLerp(a.az, b.az, e);
    return out;
  };
  if (t < FIN.out[1]) return mix(from, wide, sstep(FIN.out[0], FIN.out[1], t));
  if (t < FIN.back[0]) return mix(wide, wide, 0);
  if (t < FIN.back[1]) return mix(wide, close, sstep(FIN.back[0], FIN.back[1], t));
  return mix(close, close, 0);
}
