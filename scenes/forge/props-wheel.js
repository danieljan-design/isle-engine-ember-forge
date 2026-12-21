import * as THREE from 'three';
import { Rng } from '../../engine/noise.js';
import { PBuilder } from './props-mat.js';
import { at, box, boxC, cyl, vary, beam, litTop } from './props-shapes.js';

// The Quench Pools' waterwheel (props): a timber undershot wheel in the hot spring's run at the plan's spot
// (SITES.waterwheel, its axle along local x), turned by the spring (the one thing in the cold town that never stopped:
// it turns from the clock, slow and steady). Two rims with twelve spokes each, paddles between them, iron bands, an
// axle on two timber trestles with iron bearings, a short wooden flume leading the run under it.
//
//   buildWaterwheel(ctx, M, R, kit) -> { group, anchors: { x, y, z, r }, update(t) }

export function buildWaterwheel(ctx, M, R, kit) {
  const L = ctx.layout;
  const W = L.SITES.waterwheel;
  if (!W) return null;
  const rng = new Rng(7907);
  const r = W.r ?? 1.8;
  // the run's water level under the wheel (the spring's points), else the ground
  let wy = null;
  for (const [x, z, y] of L.SPRING?.pts || []) if (Math.hypot(x - W.x, z - W.z) < 1.2) wy = wy === null ? y : Math.min(wy, y);
  const g = kit.H(W.x, W.z);
  if (wy === null) wy = g + 0.1;
  const axleY = wy + r - 0.22;
  const ry = W.ry;
  const c = Math.cos(ry), s = Math.sin(ry);
  const P = (lx, lz) => [W.x + lx * c + lz * s, W.z - lx * s + lz * c];
  const b = kit.b(W.x, W.z);
  const halfW = 0.42;
  // the trestles each side (along local x, the axle's line): two legs, a cap, a bearing block
  for (const sx of [-1, 1]) {
    const lx = sx * (halfW + 0.38);
    for (const lz of [-0.55, 0.55]) {
      const [fx, fz] = P(lx, lz * 1.25);
      const [tx, tz] = P(lx, lz * 0.25);
      b.add(litTop(beam([fx, kit.H(fx, fz) - 0.1, fz], [tx, axleY - 0.12, tz], 0.16, 0.16), 0.1), M.timber, null);
      b.add(vary(box(0.32, 0.2, 0.32), -0.04), M.stone, at(fx, kit.H(fx, fz) - 0.1, fz, ry));
    }
    const [cx, cz] = P(lx, 0);
    b.add(litTop(boxC(0.22, 0.14, 0.9), 0.16), M.timber, at(cx, axleY - 0.2, cz, ry));
    b.add(boxC(0.26, 0.16, 0.26), M.iron, at(cx, axleY - 0.06, cz, ry));
    kit.collide({ x: cx, z: cz, r: 0.35 });
  }
  // the flume: a plank trough along the run under the wheel (local z), its sides
  {
    const len = 2 * r + 0.8;
    const [fx, fz] = P(0, 0);
    const fy = wy - 0.08;
    b.add(vary(boxC(2 * halfW + 0.3, 0.06, len), -0.06), M.board, at(fx, fy - 0.12, fz, ry));
    for (const sx of [-1, 1]) {
      const [x, z] = P(sx * (halfW + 0.12), 0);
      b.add(vary(boxC(0.06, 0.32, len), -0.04), M.board, at(x, fy + 0.02, z, ry));
    }
  }
  kit.pool({ x: W.x, z: W.z, rx: halfW + 0.9, rz: r + 0.2, ry, box: true, lean: 0.25, strength: 0.6 });

  // the wheel: its own group (it turns about local x)
  const wb = new PBuilder();
  for (const sx of [-1, 1]) {
    const x = sx * halfW;
    wb.add(new THREE.TorusGeometry(r - 0.06, 0.07, 4, 24).rotateY(Math.PI / 2), M.timber, at(x, 0, 0));
    wb.add(new THREE.TorusGeometry(r - 0.4, 0.05, 4, 20).rotateY(Math.PI / 2), M.weathered, at(x, 0, 0));
    wb.add(new THREE.TorusGeometry(r - 0.02, 0.025, 3, 24).rotateY(Math.PI / 2), M.rust, at(x + sx * 0.03, 0, 0));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      wb.add(vary(boxC(0.06, 0.08, r - 0.1), (i % 2) * 0.04 - 0.02), M.timber, at(x, Math.sin(a) * (r - 0.1) / 2, Math.cos(a) * (r - 0.1) / 2, 0, 1, -a, 0));
    }
  }
  // the paddles between the rims (sixteen), a band of iron on the hub
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    wb.add(vary(boxC(2 * halfW + 0.04, 0.05, 0.34), rng.float(-0.1, 0.04)), M.board, at(0, Math.sin(a) * (r - 0.2), Math.cos(a) * (r - 0.2), 0, 1, -a, 0));
  }
  wb.add(new THREE.CylinderGeometry(0.24, 0.24, 2 * halfW + 0.1, 10).rotateZ(Math.PI / 2), M.timber, null);
  for (const sx of [-1, 1]) wb.add(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 10).rotateZ(Math.PI / 2), M.iron, at(sx * (halfW + 0.05), 0, 0));
  wb.add(new THREE.CylinderGeometry(0.06, 0.06, 2 * halfW + 0.9, 6).rotateZ(Math.PI / 2), M.iron, null);
  const wheel = wb.build({ name: 'fprops:waterwheel' });
  const group = new THREE.Group();
  group.name = 'fprops:waterwheel:holder';
  group.position.set(W.x, axleY, W.z);
  group.rotation.y = ry;
  group.add(wheel);
  ctx.scene.add(group);
  return {
    group,
    anchors: { x: W.x, y: axleY, z: W.z, r, ry },
    update(t) {
      // a slow steady turn (the spring pushes the bottom paddles downstream)
      wheel.rotation.x = -t * 0.55;
    },
  };
}
