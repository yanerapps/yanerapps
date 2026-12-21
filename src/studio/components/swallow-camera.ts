// The camera as a function of time: close on the eave, then one unbroken shot that follows the wings.
// It stands back and level while they beat, and comes in from above or below, in turn, while they
// glide: seen level, a gliding wing is only a line.
import { at } from '../../lib/at.ts';
import { FPS, FRAMES, LIFT, courseAt, departure } from './swallow-flight.ts';

/** Angles in radians, lengths in centimeters. Azimuth 0 is dead ahead of the bird, 90° its right side. */
export interface Shot {
  azimuth: number;
  elevation: number;
  distance: number;
  x: number; // what the camera looks at
  y: number;
  roll: number;
}

const CYCLE = (2 * FRAMES) / FPS; // two rounds of the flight loop: one glide from above, one from below
const REPEAT = 2.6; // the first round begins like the opening ends; later ones start from the round before
type Key = [seconds: number, azimuth: number, elevation: number, distance: number];
// Seconds after the feet leave the tile; degrees; centimeters.
const OPENING: Key[] = [
  [-0.62, 70, -2, 37],
  [0.22, 54, -10, 67],
  [1.1, 66, -10, 76],
  [1.6, 67, -9, 76], // the eave is gone: only now may the camera rise and look down
];
const ROUND: Key[] = [
  [4.2, 52, 32, 62], // long glide, from above
  [5.1, 48, 31, 62],
  [6.1, 52, 27, 76], // beats
  [9.4, 77, -7, 76],
  [11.2, 71, -23, 76],
  [12.9, 62, -32, 62], // long glide, from below
  [14.3, 55, -31, 62],
  [15.3, 57, -27, 76], // beats
  [18.8, 72, 5, 76],
  [20.3, 66, 19, 76],
];
const shifted = (by: number) => ROUND.map(([t, ...rest]): Key => [t + by, ...rest]);
const KEYS = [...OPENING, ...ROUND, ...shifted(CYCLE), ...shifted(2 * CYCLE)];

/** Cubic through one column of the keys that never overshoots one: it only turns back at a key. */
function through(column: 1 | 2 | 3, t: number) {
  const last = KEYS.length - 1;
  const i = Math.min(
    last - 1,
    Math.max(
      0,
      KEYS.findLastIndex(([start]) => t >= start),
    ),
  );
  const slope = (j: number) => {
    const [a, b] = [at(KEYS, j), at(KEYS, j + 1)];
    return (b[column] - a[column]) / (b[0] - a[0]);
  };
  const tangent = (j: number) => {
    if (j === 0 || j === last) return 0;
    const [before, after] = [slope(j - 1), slope(j)];
    return before * after > 0 ? (2 * before * after) / (before + after) : 0;
  };
  const [a, b] = [at(KEYS, i), at(KEYS, i + 1)];
  const span = b[0] - a[0];
  const s = Math.min(1, Math.max(0, (t - a[0]) / span));
  const u = 1 - s;
  return (
    u * u * (1 + 2 * s) * a[column] +
    s * s * (3 - 2 * s) * b[column] +
    s * u * span * (u * tangent(i) - s * tangent(i + 1))
  );
}

const rad = Math.PI / 180;
/** The shot at `t` seconds of the film. `loose` scales the drift in the frame and the roll; a
 *  tighter shot also stands further back, off a phone's edges. */
export function shotAt(t: number, loose = 1): Shot {
  const seconds = t - LIFT;
  const key = seconds < REPEAT + CYCLE ? seconds : REPEAT + CYCLE + ((seconds - REPEAT) % CYCLE);
  const { track } = departure(t);
  const eave = 1 - Math.min(1, Math.max(0, (seconds + 0.62) / 0.84));
  const close = eave * eave * (3 - 2 * eave);
  // The bird gets away from the camera, which catches up with it; later it wanders about the middle.
  const s = Math.max(0, seconds) / 0.36;
  const away = s * s * Math.exp(2 - 2 * s);
  const along = 1.9 * away + track * (0.8 * Math.sin(0.47 * t) + 0.5 * Math.sin(1.13 * t + 2));
  const up = 0.7 * away + track * (0.5 * Math.sin(0.61 * t + 1) - 0.8); // low, clear of the title
  return {
    azimuth: through(1, key) * rad,
    elevation: through(2, key) * rad,
    distance: through(3, key) + 9 * (1 - loose) * track,
    x: -2.6 * close - loose * along,
    y: -1.4 * close - loose * up,
    roll: loose * 0.12 * courseAt(t - 0.3).bank,
  };
}
