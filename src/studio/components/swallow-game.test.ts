import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fly, lane, windAt, type Flight } from './swallow-game.ts';

const level = (over: Partial<Flight> = {}): Flight => ({
  x: 0,
  y: 0,
  z: 1000.5 * 70 + 35, // between two lanes, in still air
  yaw: 0,
  pitch: 0,
  roll: 0,
  speed: 12,
  wind: 0,
  ...over,
});
const run = (f: Flight, c: Parameters<typeof fly>[1], seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) fly(f, c, 1 / 60);
  return f;
};

test('a glide in still air loses speed and height; a dive wins speed back', () => {
  const glide = run(level(), { turn: 0, climb: 0, flap: false }, 2);
  assert.ok(glide.speed < 12 && glide.y < 0);
  const dive = run(level(), { turn: 0, climb: -1, flap: false }, 2);
  assert.ok(dive.speed > glide.speed && dive.y < glide.y);
});

test('flapping holds height and builds speed; the stick turns the bird the way it points', () => {
  const flap = run(level(), { turn: 0, climb: 0, flap: true }, 3);
  assert.ok(flap.speed > 12 && Math.abs(flap.y) < 0.01);
  const right = run(level(), { turn: 1, climb: 0, flap: true }, 1);
  assert.ok(right.yaw < 0 && right.z > level().z, 'right of +x is +z');
});

test('a lane carries a bird flown with it and holds back one flown against it', () => {
  // A stretch where lane 0 blows at full strength.
  let x = 0;
  while (lane(0, x).blow < 1) x += 5;
  const c = lane(0, x);
  assert.equal(windAt(x, c.y, c.z).strength, 1);
  assert.equal(windAt(x, c.y, c.z + 35).strength, 0);
  const still = { turn: 0, climb: 0, flap: false };
  const withIt = level({ x, y: c.y, z: c.z });
  fly(withIt, still, 0.5);
  const against = level({ x, y: c.y, z: c.z, yaw: Math.PI });
  fly(against, still, 0.5);
  assert.ok(withIt.speed > 12 && withIt.y >= c.y, 'carried and lifted');
  assert.ok(against.speed < withIt.speed - 3);
});
