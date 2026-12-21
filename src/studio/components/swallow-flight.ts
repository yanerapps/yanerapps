// The flight as a pure function of time, keyed frame by frame from the reference animation
// (youtube nMSYC4U5I4o, 220 frames at 24 fps): 4 beats, a long glide, 1 beat, a short glide, 2 beats.

import { at } from '../../lib/at.ts';

export const FPS = 24;
export const FRAMES = 220;

const rad = Math.PI / 180;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// One wingbeat, one column per reference frame. Column 0 is the bottom of the downstroke,
// column 5 to 6 the top. Angles in degrees.
//   flap   arm above the horizontal        sweep  arm forward of straight out
//   twist  leading edge up                 open   1 spread, 0 wrist and elbow fully flexed
//   hand   hand above the arm's plane      roll   hand's own leading edge up
//   splay  extra fan of the primaries      load   feather bend, up positive
//   pitch  body nose up                    fan    tail spread
//   heave  body lifted by the stroke, in centimetres
const BEAT = {
  //       0    1    2    3    4    5    6    7    8    9    10
  flap: [-62, -46, 17, 42, 51, 62, 65, 51, 22, -9, -43],
  sweep: [14, 6, -2, -5, -6, -7, -7, -3, 7, 15, 18],
  twist: [-2, 1, 4, 7, 5, 3, -2, -10, -14, -12, -7],
  open: [0.92, 0.52, 0.21, 0.15, 0.44, 0.88, 0.97, 1, 1, 1, 1],
  hand: [-14, 0, 18, 28, 19, 5, 7, 5, 3, 3, 9],
  roll: [-4, -12, -42, -24, 0, 4, -2, -8, -10, -8, -6],
  splay: [0.3, 0, 0, 0, 0.1, 0.4, 0.6, 0.9, 1, 0.9, 0.7],
  load: [3, -8, -14, -12, -10, -6, 4, 14, 19, 19, 13],
  pitch: [-2, -0.5, 2, 3.6, 4.4, 4.6, 4.2, 3, 1, -1, -2],
  fan: [17, 15, 14, 14, 15, 17, 19, 21, 22, 21, 19],
  heave: [0.26, 0.17, 0, -0.14, -0.22, -0.26, -0.24, -0.12, 0.04, 0.17, 0.25],
};
export type Channel = keyof typeof BEAT;
/** The wingbeat's channels, and what only the perch and the take-off use. */
export type Pose = Record<Channel, number> & {
  tuck: number; // wings shut against the flanks
  grip: number; // feet on the tile
  stow: number; // legs drawn up into the belly
  surge: number; // body ahead of its place, in centimetres
};
const PLAIN = new Set<Channel>(['open', 'splay', 'heave']); // everything else is an angle
export const CHANNELS = Object.keys(BEAT) as Channel[];
export const makePose = () =>
  ({
    ...Object.fromEntries(CHANNELS.map((key) => [key, 0])),
    tuck: 0,
    grip: 0,
    stow: 1,
    surge: 0,
  }) as Pose;

// Periodic Catmull-Rom through the columns.
function beatPose(phase: number, out: Pose) {
  const x = (phase - Math.floor(phase)) * 11;
  const i = Math.floor(x);
  const t = x - i;
  for (const key of CHANNELS) {
    const k = BEAT[key];
    const a = at(k, (i + 10) % 11);
    const b = at(k, i % 11);
    const c = at(k, (i + 1) % 11);
    const d = at(k, (i + 2) % 11);
    out[key] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  return out;
}

// The glide: wings enter high, sink to level, rock once and settle.
function glidePose(f: number, span: number, out: Pose) {
  const late = smooth(0, span * 0.42, f);
  const rock = Math.exp(-(((f - span * 0.58) / 8) ** 2));
  out.flap = mix(19, 5, late) + 5 * rock;
  out.sweep = mix(-4, 1, late);
  out.twist = mix(5, 1, late);
  out.open = mix(0.93, 0.88, late) + 0.05 * rock;
  out.hand = mix(4, -5, late) + 3 * rock;
  out.roll = 1;
  out.splay = mix(0.55, 0.15, late) + 0.3 * rock;
  out.load = mix(11, 6, late) + 4 * rock;
  out.pitch = mix(3, 0.5, late) + 1.2 * rock;
  out.fan = mix(22, 26, late) + 8 * rock;
  out.heave = mix(0, -0.1, late);
  return out;
}

// [first frame, what happens]. `settle` eases the last bottom into a glide, `rise` leaves it.
const SCRIPT: [start: number, kind: string, beats?: number][] = [
  [0, 'beat', 4],
  [45, 'settle'],
  [56, 'glide'],
  [136, 'rise'],
  [147, 'beat', 1],
  [158, 'settle'],
  [168, 'glide'],
  [186, 'rise'],
  [197, 'beat', 2],
  [FRAMES, 'end'],
];

const a = makePose();
const b = makePose();

/** Pose at a (fractional) reference frame; wraps around the loop. */
export function poseAt(frame: number, out: Pose) {
  const f = ((frame % FRAMES) + FRAMES) % FRAMES;
  const s = SCRIPT.findLastIndex(([start]) => f >= start);
  const [start, kind, beats = 1] = at(SCRIPT, s);
  const length = at(SCRIPT, s + 1)[0] - start;
  const t = (f - start) / length;
  let glide = 0;
  if (kind === 'beat') {
    beatPose(t * beats, a);
  } else if (kind === 'settle') {
    // A slower, more open recovery that stops half way up.
    beatPose(0.34 * t * (1.25 - 0.25 * t), a);
    glide = smooth(0.12, 1, t);
  } else if (kind === 'rise') {
    // Wrist first through the last half of a recovery, then a full downstroke.
    beatPose(t < 0.55 ? mix(0.2, 0.52, (t / 0.55) ** 1.4) : mix(0.52, 1, (t - 0.55) / 0.45), a);
    glide = 1 - smooth(0, 0.3, t);
  } else {
    glide = 1;
  }
  if (glide > 0) {
    // The glide's own clock covers the settle before it and the rise after it.
    const g = kind === 'glide' ? s : kind === 'settle' ? s + 1 : s - 1;
    const span = at(SCRIPT, g + 1)[0] - at(SCRIPT, g)[0];
    glidePose(Math.min(span, Math.max(0, f - at(SCRIPT, g)[0])), span, b);
    if (glide === 1) Object.assign(a, b);
    else for (const key of CHANNELS) a[key] = mix(a[key], b[key], glide);
  }
  for (const key of CHANNELS) out[key] = PLAIN.has(key) ? a[key] : a[key] * rad;
  return out;
}

// ---- the opening: a rest on the eave, a crouch, the push, and one stroke into the loop above

/** When the feet leave the tile, in seconds. */
export const LIFT = 3.08;
const STROKE = LIFT + 0.02; // wings at the top; the first downstroke
const LOOP = STROKE + 0.24; // its bottom, column 0 of the loop

const PERCHED: Record<Channel, number> = {
  flap: -58 * rad,
  sweep: 0,
  twist: 0,
  open: 0,
  hand: 0,
  roll: 0,
  splay: 0,
  load: 0,
  pitch: 24 * rad,
  fan: 5 * rad,
  heave: 0,
};

/** Pose at `t` seconds into the film. */
export function filmAt(t: number, out: Pose) {
  const seconds = t - LIFT;
  poseAt(
    t < LOOP ? 11 * mix(0.52, 1, clamp01((t - STROKE) / (LOOP - STROKE))) : (t - LOOP) * FPS,
    out,
  );
  const rest = 1 - smooth(LIFT - 0.05, LIFT + 0.5, t);
  const crouch = smooth(2.55, 2.93, t) * (1 - smooth(2.93, LIFT, t));
  const push = smooth(2.95, LIFT, t) * rest;
  const breath = Math.sin(t * 4.3) * rest;
  if (t < STROKE) {
    // The arm lifts first; the hand unfurls behind it.
    const lift = smooth(LIFT - 0.2, STROKE, t);
    const unfurl = smooth(LIFT - 0.14, STROKE + 0.03, t);
    for (const key of CHANNELS)
      out[key] = mix(PERCHED[key], out[key], key === 'open' ? unfurl : lift);
    out.tuck = 1 - smooth(LIFT - 0.18, LIFT - 0.03, t);
  } else out.tuck = 0;
  // The body stays reared until well clear of the tile, then levels into the climb.
  out.pitch =
    mix(out.pitch, PERCHED.pitch + 0.01 * breath - 0.17 * crouch + 0.12 * push, rest) +
    0.16 * smooth(0, 0.35, seconds) * (1 - smooth(0.5, 1.9, seconds));
  out.heave = mix(out.heave, 0.05 * breath - 0.72 * crouch + 0.5 * push, rest);
  out.surge = 0.45 * crouch + 0.7 * push;
  out.grip = 1 - smooth(0, 0.1, seconds);
  out.stow = smooth(0.1, 0.7, seconds);
  return out;
}

/** The slow path under the wingbeats, at one moment. Angles in radians. */
export interface Course {
  yaw: number;
  bank: number;
  climb: number;
  lookYaw: number;
  lookPitch: number;
  wave: number;
  blink: number; // 1 with the eyes shut
}

const between = (a: number, b: number, c: number, d: number, t: number) =>
  smooth(a, b, t) - smooth(c, d, t);
/** Gentle turns, banked like real ones, and a look round now and then; on the eave, only the looks. */
export function courseAt(t: number): Course {
  const { track } = departure(t);
  const turning = 0.062 * Math.cos(0.31 * t) + 0.058 * Math.cos(0.73 * t + 1.3);
  const glance = between(0.46, 0.62, 1.38, 1.56, t); // towards the visitor
  const ahead = between(2.04, 2.24, 2.77, 3.04, t); // down the line of flight
  const shut = (at: number) => Math.max(0, 1 - Math.abs(t - at) / 0.07);
  return {
    yaw: -track * (0.2 * Math.sin(0.31 * t) + 0.08 * Math.sin(0.73 * t + 1.3)),
    bank: track * (2.6 * turning - 0.03 * Math.sin(1.9 * t)),
    climb: track * 0.05 * Math.sin(0.43 * t + 0.6),
    lookYaw: -track * 0.16 * Math.sin(0.57 * t + 2) ** 3 - 0.5 * glance + 0.12 * ahead,
    lookPitch: track * 0.05 * Math.sin(0.83 * t) + 0.06 * glance - 0.08 * ahead,
    wave: Math.sin(2.3 * t),
    blink: Math.max(shut(0.5), shut(2.18)),
  };
}

/** What the camera and the roof do around the take-off at `t` seconds. */
export function departure(t: number) {
  const s = Math.max(0, t - LIFT);
  return {
    pull: smooth(LIFT - 0.62, LIFT + 0.22, t), // from the close shot to the tracking shot, before the wings open wide
    track: smooth(LIFT, LIFT + 2.2, t), // the slow path and the wind of the flight set in
    // Centimetres the bird has left the tile behind and below.
    advance: s * (24 + 46 * smooth(0, 1, s)),
    height: s * (38 + 6 * smooth(0, 1, s)),
  };
}
