import { MathUtils } from 'three';
const { smoothstep, lerp } = MathUtils;
export const LIFT = 3.08;
export const FIRST_STROKE = 3.34;

// All channels use the same, monotonic clock. Only the airborne strokes
// repeat. Offscreen time and time spent paused do not advance the shot.
export function departure(t: number) {
  const crouch = smoothstep(t, 2.57, 2.936) * (1 - smoothstep(t, 2.936, LIFT));
  const push = smoothstep(t, 2.957, LIFT);
  const open = smoothstep(t, 2.916, FIRST_STROKE);
  const clear = smoothstep(t, LIFT, 3.67);
  const retract = smoothstep(t, LIFT + 0.095, 3.76);
  const track = smoothstep(t, 3.16, 4.88);
  const seconds = Math.max(0, t - LIFT);
  // Short ballistic push, followed by sustained climb. The camera tracks
  // the bird, so the tile it left moves down and back in the same space.
  const advance = seconds * (1.59 + 2.7 * smoothstep(seconds, 0, 1.02));
  const height = seconds * (2.52 - 0.59 * smoothstep(seconds, 0, 0.85));
  return { crouch, push, open, clear, retract, track, advance, height, seconds };
}
export type Departure = ReturnType<typeof departure>;

// Five fast beats into the climb, then bouts of unequal length. Vary the
// cadence and glide time without resetting the phase within a stroke.
// `glide` is the seconds since the last bout ended, 0 while the wings beat.
const BOUTS = [
  { start: 1.55, count: 4 },
  { start: 5.09, count: 2 },
  { start: 9.38, count: 5 },
] as const;
const LOOP = 13.7;
export function flightBeat(t: number, beat: number) {
  const age = t - FIRST_STROKE;
  if (age < 0) return { beat: 0, count: 5, glide: 0 };
  const launch = beat * 0.83;
  if (age < 5 * launch) return { beat: age / launch, count: 5, glide: 0 };
  const rest = age - 5 * launch;
  const lap = Math.floor(rest / LOOP);
  const s = rest % LOOP;
  const section = s < 4.68 ? 0 : s < 8.25 ? 1 : 2;
  const { start, count } = BOUTS[section];
  // Seconds per beat in a bout, counting bouts from the first one after the launch.
  const pace = (bout: number) =>
    beat * lerp(0.91, 1.08, 0.5 + 0.5 * Math.cos(Math.floor(bout / 3) * 2.6 + (bout % 3) * 1.9));
  const bout = lap * 3 + section;
  const at = (s - start) / pace(bout);
  if (at >= count) return { beat: at, count, glide: (at - count) * pace(bout) };
  if (at >= 0) return { beat: at, count, glide: 0 };
  // Still gliding from the bout before this one, or from the launch.
  if (!bout) return { beat: at, count, glide: s };
  const before = BOUTS[section === 0 ? 2 : section === 1 ? 0 : 1];
  const ended = before.start + before.count * pace(bout - 1) - (section ? 0 : LOOP);
  return { beat: at, count, glide: s - ended };
}
