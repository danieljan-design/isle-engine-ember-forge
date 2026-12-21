import { defineRamp } from '../../engine/palette.js';

// Colour ramps for Ember Forge's ground, cliffs, rim, underside, stairs and rocks (terrain module). Named `fterrain.*`
// so they never clash with Homestead's `terrain.*` or the Monastery's `mterrain.*`.
//
// The ground layers have eight tones laid out by light level like the Monastery's (light level x 7; flat ground by day
// at about 10 h): tones 6-7 sunlit, 5 the penumbra and slopes turned from the sun, 3-4 full shade, 2-3 ground under the
// moon. Black is never pure black: the darkest basalt is about #15111a with a violet-blue shade (DESIGN 11). The rock is
// dark and cool (violet-grey), the ash warm (a brownish grey), the cinder red-brown, the old flows a violet-black with a
// lighter sheen, the banks by the lava scorched to a deep rust.

// ---- ground (top surface splat) ----------------------------------------------------------------
// ash: soft, warm dark grey (the open ground and the outer slopes)
// (look round 1, T3: a tone darker in the shade and warmer, the lit end a warm dark grey, not lilac: lit about #6e625c,
// mid #574c4b, shade #3a3036 on screen at noon)
defineRamp('fterrain.ash', ['#161216', '#1d171c', '#251e23', '#2f272c', '#3a3135', '#514b46', '#635d56', '#757068']);
// cinder: red-brown gravel (the floor round the lava, the breach, the cinder cones)
// (look round 1, T6: red-brown gravel, never lighter than the ash's lit tone; no salmon)
// (look round 2, R2-T8: browner and a step darker at the lit end: the sun's warm tint made the old one salmon)
defineRamp('fterrain.cinder', ['#181214', '#1f1618', '#271b1c', '#302020', '#392523', '#432b27', '#4d302a', '#57362e']);
// old cooled lava flows: ropey violet-black with a lighter sheen on the lit ropes
defineRamp('fterrain.crust', ['#141118', '#1b1720', '#231e29', '#2c2633', '#373041', '#403b50', '#4e4960', '#5d5871']);
// worn dark paving (the square, the streets, the road, landings, building pads)
// (look round 1, T3: a clear tone over the ash's lit tone, warm grey, so the town's floor reads against the ash)
defineRamp('fterrain.stone', ['#1b171a', '#231e21', '#2c2629', '#373033', '#474143', '#5a585d', '#6b696f', '#7b7980']);
// basalt: the cliffs, the columns, the crest (violet-black in the shade, a cool violet-grey in the sun)
defineRamp('fterrain.rock', ['#14101a', '#1a1520', '#211b28', '#292230', '#312a3a', '#3b394c', '#4a495d', '#5a5a6f']);
// scree: basalt rubble at the cliffs' feet and the trodden tracks, a step lighter and greyer
defineRamp('fterrain.scree', ['#17131a', '#1e1921', '#262028', '#2f2830', '#383039', '#46444d', '#56555c', '#67666c']);
// scorched banks by the lava: a deep rust brown, dark
// (look round 1, T6: scorched rust-brown, darker: the lava's own light does the rest)
// (look round 2, R2-T8: on screen #5a2e24 to #7a3a26 at the most under the noon sun)
defineRamp('fterrain.hot', ['#140b0e', '#1a0e10', '#221212', '#2a1614', '#321a16', '#3a1e18', '#42221a', '#4b271c']);
// sulfur crust round the vent's throat, the gully's source and the hot spring: a muted ochre, never lemon
defineRamp('fterrain.sulfur', ['#272216', '#352d19', '#463b1e', '#574924', '#68572a', '#796631', '#8b7638', '#9b8540']);

// ---- the rim's cross-section and the underside ----------------------------------------------------
// the ash lip at the top of the wall
defineRamp('fterrain.wallAsh', ['#1b171d', '#241f26', '#2e2830', '#3a333b', '#474046', '#5a5258']);
// basalt beds in the wall (dark), red scoria beds (oxidised, rust), pale tuff beds (ochre-grey), the deep root
defineRamp('fterrain.wallBasalt', ['#141018', '#1b1620', '#221c28', '#2a2331', '#342d3e', '#3f3a4e']);
defineRamp('fterrain.wallScoria', ['#1e1114', '#2a1618', '#381c1c', '#472320', '#562b25', '#64332a']);
defineRamp('fterrain.wallTuff', ['#221d1d', '#2d2625', '#39302d', '#463b36', '#564840', '#6a5a4c']);
defineRamp('fterrain.under', ['#130f17', '#18141d', '#1e1924', '#251f2c', '#2d2634', '#352d3d']);

// ---- rocks, columns, stairs ------------------------------------------------------------------------
// the basalt columns: a wider range than the ground's rock, so a column's lit faces stand two or three tones over its
// shaded ones (violet-black in the shade, a cool lilac-grey where the sun catches a facet)
// (look round 1, T2: black basalt, not grey: the top tones come down so a sunlit top sits at most a tone over a lit face)
defineRamp('fterrain.column', ['#120e16', '#18131d', '#1f1925', '#27202e', '#302839', '#3a384b', '#49485c', '#59596e']);
// basalt boulders and column tops (a step lighter than the cliffs: they sit in the open)
defineRamp('fterrain.boulder', ['#16121a', '#1d1822', '#25202b', '#2e2834', '#38313f', '#444252', '#535263', '#646475']);
// lichen in rust and ochre (small patches on rocks)
defineRamp('fterrain.lichen', ['#2a1c16', '#38241a', '#4a2f1e', '#5c3b23', '#6d4829', '#7d5630', '#8c6438']);
// cut stone stairs and their walls: worn dark stone, a touch warmer than the basalt
// (look round 1: warmer, under the paving's light end)
defineRamp('fterrain.stair', ['#1d191c', '#252023', '#2f292c', '#3a3336', '#474042', '#575356', '#696668']);
// the stair walls' blocks (look round 1, T7): rough basalt, never paler than the treads
defineRamp('fterrain.stairWall', ['#140f17', '#1a151d', '#211b25', '#29222d', '#312936', '#3a3746', '#464454']);
// the mine's inside: deep, warm-dark
defineRamp('fterrain.mine', ['#0f0b10', '#151016', '#1b151c', '#221a22', '#2a2129', '#332831']);

// ---- the Lowlands (Nov 30) ---------------------------------------------------------------------------------
// obsidian glass: near black with a cool violet depth, its lit end a glint of sky (sheets catch the light, and the
// lava's: the material takes lamps hard)
// (look round 2, R2-T1: the glass the frame's black, under the ash's shade; its sky sheen is the glassSheen ramp,
// blended in broad soft bands per vertex)
defineRamp('fterrain.obsidian', ['#060509', '#09070c', '#0c0a10', '#0f0c14', '#131018', '#18131e', '#1e1826', '#272032']);
defineRamp('fterrain.glassSheen', ['#09080e', '#0d0c14', '#12111b', '#181722', '#1e1d2a', '#252332', '#2c2a3b', '#343245']);
// (look round 3, R3-T6) the Flats' sky band by day: two tones over the glass where a sheet turns to the camera
defineRamp('fterrain.glassSky', ['#09080e', '#0f0e16', '#161520', '#1e1d2b', '#272637', '#312f44', '#3b3951', '#46435e']);
// the glass's warm edge (the spire's shards, a lava-lit facet)
defineRamp('fterrain.glassWarm', ['#0e080a', '#140b0c', '#1b0e0e', '#231211', '#2c1613', '#361a15', '#401f18', '#4a241a']);
// (look round 3, R3-T2) the Glass Spire's faces: a cool face tone where a facet turns to the sky (#3a3850 at its
// middle-upper tone), a warm edge where one turns to the lava's side
defineRamp('fterrain.spireSky', ['#0b0a10', '#121119', '#1a1924', '#23222f', '#2d2c3d', '#3a3850', '#46435e', '#524e6b']);
defineRamp('fterrain.spireLava', ['#0e080a', '#170c0d', '#221111', '#2e1714', '#3b1d17', '#4a241a', '#592b1d', '#673320']);
// the Ashwood's floor: dark soil and leaf litter, ember-red in its lighter tones
defineRamp('fterrain.litter', ['#0f0b0a', '#151010', '#1c1513', '#231a17', '#2b201b', '#33251f', '#3d2b22', '#4a3226']);

// geyser sinter: a pale mineral crust (warm bone and ochre, never white)
// (look round 2, R2-T2: bone and cream on the terrace rims, the treads a tone under the lit ash)
defineRamp('fterrain.sinter', ['#1d1a18', '#282320', '#342e2a', '#413a35', '#4e4640', '#5b524b', '#6a6158', '#7e7468']);
// the sinter's ochre and rust stains (the run-off side)
defineRamp('fterrain.sinterStain', ['#1a130f', '#241a14', '#2f2219', '#3a2a1e', '#463323', '#523c28', '#5d452d', '#684e33']);

export const FTERRAIN_RAMPS = true;
