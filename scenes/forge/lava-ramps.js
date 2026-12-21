import { defineRamp } from '../../engine/palette.js';

// Ember Forge's lava and hot water colours (the lava module; docs/forge/lava.md). Named `flava.*` so they never clash
// with anyone else's. Every ramp runs dark to light. Lava is pixel art, never neon: near black crust, deep red, orange,
// and a warm yellow only at the top tone (the hottest seams). The hot water is the one teal in a black and red world,
// muted so it sits with the palette.

// the crust: plates of cooled skin on the lava (near black, a violet-brown cast; the lit top a dull warm grey)
defineRamp('flava.crust', ['#130d12', '#1a1016', '#22141a', '#2b181d', '#352022', '#41292a', '#4e3231', '#5c3c38']);
// the molten lava: deep red through orange to a warm yellow (the top tone only in the hottest seams)
defineRamp('flava.molten', ['#3a0b0e', '#5a100f', '#7d1910', '#a22510', '#c63912', '#e35618', '#f47c24', '#ffb648']);
// the cooled skin on the big rafts: a grey-violet bloom on the near black (its lit top #4a3c44)
defineRamp('flava.skin', ['#17111a', '#1e1720', '#272029', '#30272f', '#3a2f38', '#433640', '#4a3c44', '#55464d']);
// the crust at night and its edges: dark maroon where the glow shows under and between the plates
defineRamp('flava.ember', ['#140a0e', '#1d0c10', '#290f12', '#381313', '#4a1813', '#5f1e13', '#782613', '#932f14']);
// the hot rock of the banks (the scorched lip and the stones beside the lava), lit from the lava: rust to red-orange
defineRamp('flava.bank', ['#1e1013', '#2c1415', '#3d1915', '#521e14', '#6c2412', '#8a2d12', '#ab3a13', '#c84d17']);
// a falling column of lava (the falls): deep red edges (#8a1c0c), an orange body, pale gold streaks in the hottest ropes
defineRamp('flava.fall', ['#2a0b0d', '#4e120e', '#8a1c0c', '#b02a0e', '#d4421a', '#ee6a24', '#ff9a3e', '#ffcf6a']);
// a splash of lava on rock cooling: white-hot gold, orange, red, then a dark crust
defineRamp('flava.splat', ['#1a1013', '#2e1414', '#561a12', '#8c2410', '#c43a12', '#ec6a1a', '#ffa83e', '#ffd27a']);
// the old tube's mouth (the gully fall comes out of it): dark rock ringed with heat
defineRamp('flava.tube', ['#120c10', '#1a1015', '#24131a', '#33171c', '#45201f', '#5a2a24']);

// ---- the quench pools: hot water (teal, warm, a mineral milk in it) ----
defineRamp('flava.water', ['#112b30', '#16363c', '#1c444a', '#235459', '#2a6a6e', '#347878', '#418684', '#529590']);
defineRamp('flava.milk', ['#1a343a', '#224048', '#2b4e55', '#365d63', '#436c71', '#527c7f', '#648d8e', '#799e9c']);
// by night: a deep teal sheet with a faint glow of its own (the warm water), rings a step up
defineRamp('flava.waterNight', ['#0b1a1f', '#0f2228', '#132b32', '#18363d', '#1f4249', '#285056', '#335f63']);
// (look round 4, R4-W6) the Ashwood's stream at night: its own ramp a tone under the pools' (deep #1f3b3e, shallows #2b5552)
defineRamp('flava.streamNight', ['#0a171b', '#0d1d22', '#11262b', '#152f34', '#1a373b', '#1f3f42', '#2b5552']);

// ---- the Obsidian Flats' geysers (lava-geysers.js) ----
// sinter: the pale crust the hot water leaves round a geyser's mouth (warm grey, a little ochre in the lit tones)
defineRamp('flava.sinter', ['#231e22', '#2f282b', '#3d3536', '#4c4341', '#5c524d', '#6d6259', '#7f7366', '#918574']);
// a jet of water and steam (look round 2, R2-L1; round 3, R3-L1): white-cream water, never cyan or glass blue; the
// shade side a warm grey (#8c8378 to #a39a8c), the lit core cream white (#f2ecde, the top tone in the core and the
// streaks racing up); the day fog and sky tint the whole column a little cool, so the ramp leans warm to land on grey
defineRamp('flava.jet', ['#504843', '#645b54', '#786e65', '#8c8378', '#a39a8c', '#bfb6a6', '#dcd4c4', '#f2ecde']);
// the jet by night: moonlit greys a couple of tones over the night ground, the rim the moon catches the top tones
defineRamp('flava.jetNight', ['#1f1d27', '#2b2935', '#383644', '#464454', '#575668', '#6c6d82', '#8c90a8', '#b2b8cc']);
// the jet's foot by night, lit warm from below (the hot pool and the vents' bounce)
defineRamp('flava.jetWarm', ['#2a1a1e', '#3e2424', '#57302a', '#714034', '#8c5440', '#a86a4e', '#c48662', '#dca67c']);

// ---- the Ashwood's warm stream (look round 2, R2-L3): warm mineral water, less saturated than the quench pools ----
// (look round 3, R3-L3: a step down in value and saturation, it was the most saturated cool colour in the world) deep
// #284e50 to the shallows #3e7470, a muted milky pale at the top for the steam edge and the riffles
defineRamp('flava.stream', ['#142624', '#1a3130', '#213e3e', '#284e50', '#2f5a5a', '#366764', '#3e7470', '#628880']);
// wet stones and mud along its banks (near black when wet, a warm grey lit top)
defineRamp('flava.wetStone', ['#141113', '#1c1719', '#251e20', '#2f2628', '#3a3031', '#463b3a', '#554845', '#665853']);
// moss on the banks and the stones' tops (dark olive, never bright)
defineRamp('flava.moss', ['#161a12', '#1e2416', '#262f1b', '#303a20', '#3b4626', '#47522c', '#535e32', '#606a3a']);
