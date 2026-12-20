// Exercise the same geometry, bind transforms and poses as the WebGL renderer.
// Run with Node 26, which can import the TypeScript model directly.
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import { departure, flightBeat, LIFT } from '../src/studio/components/swallow-flight.ts';
import { PERCH_X, tileHeight } from '../src/studio/components/swallow-eaves.ts';
import { buildSwallow, WING } from '../src/studio/components/swallow-model.ts';

const { bird, wings, body, tail, pose } = buildSwallow({ value: new Vector3(0, 1, 0) });
const [right, left] = wings.map(({ mesh }) => mesh);
const g = right.geometry;
assert.equal(g, left.geometry);
const points = g.getAttribute('position');
const layer = g.getAttribute('plume');
const uv = g.getAttribute('uv');
const weight = g.getAttribute('skinWeight');
const roots = [];
const seam = [];
const flights = new Set();
for (let i = 0; i < points.count; i++) {
  const sum = weight.getX(i) + weight.getY(i) + weight.getZ(i) + weight.getW(i);
  assert.ok(Math.abs(sum - 1) < 1e-6, 'Unweighted vertex');
  if (layer.getX(i) === 0) flights.add(layer.getY(i));
  if (layer.getX(i) !== 5) continue;
  // The oval arm is one continuous surface with a longitudinal UV seam.
  if (points.getZ(i) < -0.06) roots.push(i);
  if (uv.getX(i) === 1) {
    let end = i;
    while (end + 1 < points.count && points.getZ(end + 1) === points.getZ(i)) end++;
    if (end > i) seam.push([i, end]);
  }
}
assert.ok(roots.length && seam.length && flights.size === 17);
const a = new Vector3(),
  b = new Vector3(),
  ray = new Raycaster();
const inward = new Vector3(0, 0, -1);
let largestGap = 0,
  samples = 0;
const frames = [];
// Hold roll neutral over a complete beat to test exact mirror symmetry.
for (let i = 0; i <= 40; i++) {
  frames.push({
    t: 6,
    shot: { ...departure(6), seconds: 0 },
    beat: 1 + i / 40,
    count: 4,
    symmetric: true,
  });
}
for (const t of [
  0,
  1,
  2,
  LIFT,
  ...Array.from({ length: 81 }, (_, i) => 2.5 + i * 0.035),
  6,
  7,
  9,
  14,
  30,
  60,
  600,
]) {
  frames.push({ t, shot: departure(t), ...flightBeat(t, WING.beat), symmetric: false });
}
let maxDifferential = 0;
for (const { t, shot, beat, count, symmetric } of frames) {
  pose(beat, symmetric ? 0 : 0.75, t, count, shot);
  bird.updateMatrixWorld(true);
  for (const mesh of [right, left]) {
    for (const [start, end] of seam) {
      mesh.getVertexPosition(start, a);
      mesh.getVertexPosition(end, b);
      largestGap = Math.max(largestGap, a.distanceTo(b));
      samples++;
    }
    // Check the entire root ring against the actual curved torso, including
    // the mirrored wing. A ray from outside must hit skin before the root.
    for (const i of roots) {
      mesh.getVertexPosition(i, a);
      bird.worldToLocal(mesh.localToWorld(a));
      const side = mesh === right ? 1 : -1;
      b.set(a.x, a.y, side);
      ray.set(
        b.applyMatrix4(bird.matrixWorld),
        inward.clone().multiplyScalar(side).transformDirection(bird.matrixWorld),
      );
      const hit = ray.intersectObject(body, false)[0];
      assert.ok(hit && hit.distance < 1 - a.z * side, 'Exposed shoulder at time ' + t);
    }
  }
  assert.ok(tail.scale.z > 0);
  if (t <= LIFT) {
    for (const side of [-1, 1]) {
      const x = PERCH_X - 0.023 * side;
      bird.getObjectByName('foot-' + side).getWorldPosition(a);
      assert.ok(
        a.distanceTo(b.set(x, tileHeight(x) + 0.004, side * 0.048)) < 1e-6,
        'Foot slid on the tile',
      );
    }
  }
  if (t >= 5) {
    assert.equal(shot.track, 1);
    assert.equal(shot.retract, 1);
    assert.equal(right.morphTargetInfluences[0], 0);
  }
  for (let i = 0; i < points.count; i += 13) {
    right.getVertexPosition(i, a);
    left.getVertexPosition(i, b);
    bird.worldToLocal(right.localToWorld(a));
    bird.worldToLocal(left.localToWorld(b));
    b.z *= -1;
    const gap = a.distanceTo(b);
    if (symmetric) assert.ok(gap < 1e-5, 'Asymmetric straight flight');
    else {
      assert.ok(Number.isFinite(gap) && gap < 0.3, 'Excessive wing differential during bank');
      maxDifferential = Math.max(maxDifferential, gap);
    }
  }
}
assert.ok(largestGap < 1e-6, 'Leading edge separated during wingbeat');
assert.ok(maxDifferential > 0.01, 'Wings never banked');
console.log(
  JSON.stringify({
    largestGap,
    samples,
    maxDifferential,
    phases: frames.length,
    flightFeathersPerWing: flights.size,
  }),
);
