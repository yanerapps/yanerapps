import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flightBeat } from './swallow-flight.ts';

test('the glide clock runs from the end of each bout to the start of the next', () => {
  let before = flightBeat(0, 0.266);
  let glides = 0;
  for (let t = 0.005; t < 60; t += 0.005) {
    const now = flightBeat(t, 0.266);
    const beating = now.beat >= 0 && now.beat < now.count;
    assert.equal(now.glide > 0, !beating && t > 3.34, `beating and gliding disagree at ${t}`);
    // It only ever restarts from zero, and otherwise keeps pace with the clock.
    if (now.glide > 0 && before.glide > 0)
      assert.ok(Math.abs(now.glide - before.glide - 0.005) < 1e-6, `glide jumps at ${t}`);
    if (now.glide > 0 && before.glide === 0) glides++;
    before = now;
  }
  assert.ok(glides > 10);
});
