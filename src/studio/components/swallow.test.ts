import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Euler, Quaternion, Vector3 } from 'three';
import { shotAt } from './swallow-camera.ts';
import { CHANNELS, FRAMES, LIFT, courseAt, filmAt, makePose, poseAt } from './swallow-flight.ts';
import { PERCH_X, SCALE, SHIN, TARSUS, foldLeg, makeLeg, tileHeight } from './swallow-perch.ts';
import { COVERTS, QUILLS, SKIN, solve } from './swallow-rig.ts';

test('the flight never jumps, the loop seam included', () => {
  const a = makePose();
  const b = makePose();
  for (let f = 0; f <= FRAMES; f += 0.25) {
    poseAt(f, a);
    poseAt(f + 0.25, b);
    // A full downstroke turns the wing by about 1.1 radians in a video frame.
    for (const k of CHANNELS)
      assert.ok(Math.abs(a[k] - b[k]) < 0.45, `${k} jumps at frame ${f}: ${a[k]} to ${b[k]}`);
  }
});

test('the take-off runs from the perch into the loop without a jump', () => {
  const a = makePose();
  const b = makePose();
  const keys = Object.keys(a) as (keyof typeof a)[];
  const step = 1 / 240;
  for (let t = 0; t < LIFT + 3; t += step) {
    filmAt(t, a);
    filmAt(t + step, b);
    for (const k of keys)
      assert.ok(Math.abs(a[k] - b[k]) < 0.2, `${k} jumps at ${t.toFixed(3)} s: ${a[k]} to ${b[k]}`);
  }
  filmAt(0, a);
  assert.deepEqual([a.tuck, a.grip, a.stow], [1, 1, 0], 'starts shut, standing on the tile');
  filmAt(LIFT + 1, a);
  assert.deepEqual([a.tuck, a.grip, a.stow], [0, 0, 1], 'ends open, legs away');
});

test('the legs fold without stretching a bone or jumping', () => {
  const pose = makePose();
  const leg = makeLeg();
  const last = new Vector3();
  const turn = new Quaternion();
  for (const side of [1, -1])
    for (let t = 0; t < LIFT + 1; t += 1 / 240) {
      const x = SCALE * PERCH_X + 0.28 * side;
      filmAt(t, pose);
      const { bank, yaw, climb } = courseAt(t);
      turn.setFromEuler(new Euler(bank, yaw, pose.pitch + climb, 'YZX')).invert();
      const stand = new Vector3(x - pose.surge, tileHeight(x) + 0.05 - pose.heave, 0.56 * side);
      foldLeg(leg, stand.applyQuaternion(turn), side, pose.grip, pose.stow);
      const when = `at ${t.toFixed(3)} s, side ${side}`;
      assert.ok(Math.abs(leg.knee.distanceTo(leg.ankle) - SHIN) < 0.01, `shin stretches ${when}`);
      assert.ok(
        Math.abs(leg.ankle.distanceTo(leg.foot) - TARSUS) < 0.01,
        `tarsus stretches ${when}`,
      );
      if (t) assert.ok(leg.ankle.distanceTo(last) < 0.2, `ankle jumps ${when}`);
      last.copy(leg.ankle);
    }
});

test('the camera moves gently and keeps its distance from beating wings', () => {
  const step = 1 / 60;
  const pose = makePose();
  let last = shotAt(0);
  for (let t = step; t < 60; t += step) {
    const shot = shotAt(t);
    const when = `at ${t.toFixed(2)} s`;
    assert.ok(Math.abs(shot.distance - last.distance) < 1.2, `distance jumps ${when}`);
    assert.ok(Math.hypot(shot.x - last.x, shot.y - last.y) < 0.25, `focus jumps ${when}`);
    assert.ok(Math.abs(shot.roll) < 0.055, `rolls too far ${when}`);
    if (t > LIFT + 0.4) {
      const turn = Math.hypot(
        (shot.azimuth - last.azimuth) * Math.cos(shot.elevation),
        shot.elevation - last.elevation,
      );
      const speed = (turn / step) * (180 / Math.PI);
      assert.ok(speed < 25, `turns ${speed.toFixed(1)} degrees a second ${when}`);
    }
    filmAt(t, pose);
    if (t > LIFT + 1.1 && pose.flap > 0.7)
      assert.ok(shot.distance > 69, `too close to raised wings ${when}: ${shot.distance}`);
    last = shot;
  }
});

test('every feather gets a finite unit rotation, and the wings mirror each other', () => {
  const quills = new Float32Array(QUILLS.length * 16);
  const coverts = new Float32Array(COVERTS.length * 16);
  const skins = new Float32Array(2 * (SKIN.along + 1) * (SKIN.round + 1) * 3);
  const at = (i: number) => coverts[i] ?? NaN;
  const half = COVERTS.length / 2;
  for (let f = 0; f < FRAMES; f += 3) {
    solve(
      poseAt(f, makePose()),
      { bank: 0, tail: 0, rudder: 0, tilt: 0, lag: 0 },
      quills,
      coverts,
      0,
      skins,
    );
    assert.ok(skins.every(Number.isFinite), `wing skin at frame ${f}`);
    for (const data of [quills, coverts])
      for (let i = 0; i < data.length; i += 16)
        assert.ok(
          Math.abs(Math.hypot(...data.subarray(i + 4, i + 8)) - 1) < 1e-4,
          `feather ${i / 16} at frame ${f}`,
        );
    for (let i = 0; i < half; i++) {
      const [r, l] = [i * 16, (i + half) * 16];
      assert.ok(Math.abs(at(r + 1) - at(l + 1)) < 1e-5 && Math.abs(at(r + 2) + at(l + 2)) < 1e-5);
    }
  }
});
