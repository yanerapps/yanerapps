// Turns a pose into feather transforms. Everything is worked out for the right side and mirrored.
// The wing skin is not skinned: it is re-lofted from the bones for every pose, starting on a loop
// that lies on the body, so the wing always grows out of the shoulder without a seam.
import { Quaternion, Vector3 } from 'three';
import { at as item } from '../../lib/at.ts';
import { INK, blend, random, skin, tinted, type Rgb } from './swallow-anatomy.ts';
import type { Pose } from './swallow-flight.ts';

const { cos, sin, PI, max, min } = Math;
const deg = PI / 180;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

const SHOULDER = new Vector3(0.62, 0.55, 0.74);
const shoulder = SHOULDER.clone(); // where the current pose has it
const HUMERUS = 1.6;
const ULNA = 2.45;
const MANUS = 2.65;
const TAIL_ROOT = new Vector3(-3.95, 0.16, 0);

// ---- feathers ---------------------------------------------------------------------------------

/* Shape: length, half widths of leading and trailing vane, tip (where rounding starts), curl (droop
   along the shaft, radians), camber, bow (curve towards the trailing side). `thin` lets sun through. */
export interface Feather {
  length: number;
  lead: number;
  trail: number;
  tip: number;
  curl: number;
  camber: number;
  bow: number;
  thin: number;
  spot: number; // tail window
  wire: number; // drawn out into a streamer
  gloss: number;
  ink: Rgb;
  flex: number; // share of the pose's load it bends by
  seed?: number;
  side?: number; // 1 right, -1 left
  covert?: boolean;
  lining?: number;
}
type Shape = Partial<Feather> & Pick<Feather, 'length' | 'lead' | 'trail' | 'ink'>;
const feather = <T extends Shape>(o: T) => ({
  tip: 0.6,
  curl: 0.12,
  camber: 0.12,
  bow: 0,
  thin: 0,
  spot: 0,
  wire: 0,
  gloss: 0,
  flex: 0,
  ...o,
});
const rand = random(11);

// Primaries P1 (inner) to P9 (outer), then secondaries S1 (outer) to S6, then tertials.
const PRIMARY = {
  along: [0.03, 0.12, 0.22, 0.33, 0.45, 0.58, 0.71, 0.85, 0.98],
  length: [5, 5.45, 6.05, 6.75, 7.55, 8.45, 9.35, 10.1, 10.35],
  spread: [-79, -72.5, -66, -59.5, -53, -46.5, -39.5, -32, -24],
  folded: [-113, -111, -109, -107, -105, -103, -101, -99, -97],
  lead: [0.38, 0.38, 0.37, 0.36, 0.35, 0.33, 0.3, 0.26, 0.18],
  trail: [0.84, 0.88, 0.92, 0.96, 1, 1.02, 1.02, 0.98, 0.9],
};
const SECONDARY = {
  length: [4.75, 4.65, 4.6, 4.55, 4.5, 4.35],
  spread: [-84.5, -88, -91, -94, -97, -100],
};
const TERTIAL = { length: [4.05, 3.55, 2.9], spread: [-103, -106, -110] };

interface Flight extends Feather {
  bone: 'manus' | 'ulna' | 'humerus';
  along: number; // where on the bone it is rooted
  spread: number;
  folded: number;
  shut: number; // folded against the body, where they stack
  hand: number;
  fan: number;
  deep: number;
  roll: number;
  droop?: number;
  ahead?: number;
}
const flight: Flight[] = [];
PRIMARY.length.forEach((length, i) => {
  flight.push(
    feather({
      bone: 'manus',
      along: item(PRIMARY.along, i),
      spread: item(PRIMARY.spread, i) * deg,
      folded: item(PRIMARY.folded, i) * deg,
      shut: (-96 + 0.5 * i) * deg,
      hand: min(1, 0.55 + i * 0.12),
      fan: ((i / 8) ** 1.6 * 9 - 2) * deg,
      length,
      lead: item(PRIMARY.lead, i),
      trail: item(PRIMARY.trail, i),
      tip: 0.66 - i * 0.02,
      bow: 0.05 + i * 0.022,
      curl: 0.13 + i * 0.012 + 0.02 * max(0, 3 - i),
      camber: 0.06,
      droop: max(0, 3 - i) * deg,
      ink: INK.quill,
      gloss: 0.1,
      thin: 1,
      flex: 0.45 + 0.07 * i,
      deep: 0.006 * i,
      roll: 4 * deg,
    }),
  );
});
SECONDARY.length.forEach((length, i) => {
  flight.push(
    feather({
      bone: 'ulna',
      along: 0.93 - i * 0.165,
      spread: item(SECONDARY.spread, i) * deg,
      folded: (-114 - i) * deg,
      shut: (-95 - 0.3 * i) * deg,
      hand: 0.45 - i * 0.09,
      fan: 0,
      length,
      lead: 0.4,
      trail: 0.82,
      tip: 0.72,
      bow: 0.02,
      curl: 0.2,
      camber: 0.07,
      ink: INK.quill,
      gloss: 0.14,
      thin: 0.9,
      flex: 0.3,
      deep: -0.008 * (i + 1),
      roll: 4 * deg,
      droop: 3 * deg,
    }),
  );
});
TERTIAL.length.forEach((length, i) => {
  flight.push(
    feather({
      bone: 'humerus',
      along: 0.95 - i * 0.24,
      spread: item(TERTIAL.spread, i) * deg,
      folded: (-116 - i) * deg,
      shut: (-96 - 0.5 * i) * deg,
      hand: -0.12 * (i + 1),
      fan: 0,
      length,
      lead: 0.5,
      trail: 0.7,
      tip: 0.66,
      curl: 0.16,
      camber: 0.12,
      ink: INK.quill,
      gloss: 0.35,
      thin: 0.5,
      flex: 0.15,
      deep: -0.1 - 0.02 * i,
      roll: 6 * deg,
      droop: 1 * deg,
    }),
  );
});
// Alula: three small feathers on the wrist.
for (let i = 0; i < 3; i++)
  flight.push(
    feather({
      bone: 'manus',
      along: 0.1 + i * 0.09,
      spread: (-34 + i * 7) * deg,
      folded: (-98 + i * 2) * deg,
      shut: -94 * deg,
      hand: 1,
      fan: 0,
      length: 1.55 + i * 0.28,
      lead: 0.15,
      trail: 0.24,
      tip: 0.55,
      curl: 0.12,
      ink: INK.quill,
      gloss: 0.4,
      flex: 0.1,
      deep: -0.14 + i * 0.02,
      roll: 3 * deg,
      ahead: 0.16,
    }),
  );

// Coverts lie on the wing skin at (station t, angle a round the section, 0 = leading edge).
interface Row {
  a: number;
  length: number;
  wide: number;
  gap: number;
  from: number;
  to?: number;
  top?: boolean;
  greater?: boolean;
}
const coverts: Row[] = [];
const row = (o: Row) => coverts.push(o);
// from the leading edge back: angle, length, half width, spacing
for (const [a, length, wide, gap, from] of [
  [-24, 0.5, 0.14, 0.15, 0],
  [0, 0.5, 0.13, 0.13, 0],
  [24, 0.56, 0.16, 0.16, 0],
  [44, 0.68, 0.2, 0.22, 0],
  [64, 0.82, 0.24, 0.27, 0],
  [85, 0.97, 0.27, 0.31, 0],
  [108, 1.15, 0.29, 0.34, 0],
] as const)
  row({ a, length, wide, gap, from, top: true });
// Round the shoulder the rows stand further apart, so more of them fill in.
for (const a of [-12, 12, 34, 54, 74, 96, 122])
  row({ a, length: 0.6, wide: 0.17, gap: 0.17, from: 0, to: 1.3, top: true });
for (const a of [-48, -65, -83, -106])
  row({ a, length: 0.75, wide: 0.22, gap: 0.24, from: 0, to: 1.3 });
row({ a: 138, length: 1.85, wide: 0.36, gap: 0.42, from: 0.16, top: true, greater: true });
for (const [a, length, wide, gap, from] of [
  [-40, 0.6, 0.18, 0.19, 0.1],
  [-56, 0.72, 0.22, 0.24, 0.06],
  [-74, 0.88, 0.25, 0.29, 0.04],
  [-92, 1.05, 0.29, 0.34, 0.03],
  [-120, 1.3, 0.33, 0.38, 0.03],
] as const)
  row({ a, length, wide, gap, from });
row({ a: -146, length: 1.6, wide: 0.36, gap: 0.42, from: 0.2, greater: true });

// Tail feathers T1 (central) to T6 (streamer).
const TAIL = [
  { length: 4.3, lead: 0.55, trail: 0.55, tip: 0.72, spot: 0 },
  { length: 4.55, lead: 0.45, trail: 0.62, tip: 0.7, spot: 0.42 },
  { length: 4.9, lead: 0.4, trail: 0.62, tip: 0.68, spot: 0.62 },
  { length: 5.35, lead: 0.34, trail: 0.6, tip: 0.64, spot: 0.8 },
  { length: 6.1, lead: 0.28, trail: 0.58, tip: 0.56, spot: 0.95 },
  { length: 10.8, lead: 0.24, trail: 0.52, tip: 0.86, spot: 1, wire: 1 },
];
const tail = TAIL.map((t, i) =>
  feather({
    ...t,
    order: i,
    ink: INK.tail,
    gloss: 0.3,
    thin: 0.7,
    curl: 0.02 + 0.01 * i,
    camber: 0.1,
    bow: i === 5 ? -0.1 : 0.03,
    flex: 0.35 + 0.1 * i,
  }),
);

// ---- the wing skin ----------------------------------------------------------------------------

const ring = () => ({
  mid: new Vector3(),
  chord: new Vector3(),
  up: new Vector3(),
  top: 0,
  under: 0,
});
const rings = Array.from({ length: 6 }, ring);

// Loop on the body the wing grows from, and a wider one that sets the slope it leaves with.
function loop(a: number, wide: number, out: Vector3) {
  return skin(-0.2 + 1.55 * wide * cos(a), (13 + 45 * min(1.5, wide) * sin(a)) * deg, out);
}
type Loops = [Vector3, Vector3];
const loopTable = (a: number): Loops => [loop(a, 1.5, new Vector3()), loop(a, 1, new Vector3())];

const c0 = new Vector3();
/** Point on the skin at station t (0 body loop to 6 end of the hand) and section angle a. */
function wingSkin(t: number, a: number, table: Loops, out: Vector3) {
  const i = min(5, Math.floor(t));
  const f = t - i;
  const f2 = f * f;
  const f3 = f2 * f;
  const w: [number, number, number, number] = [
    -0.5 * f3 + f2 - 0.5 * f,
    1.5 * f3 - 2.5 * f2 + 1,
    -1.5 * f3 + 2 * f2 + 0.5 * f,
    0.5 * (f3 - f2),
  ];
  const ca = cos(a) + 0.2 * sin(a) ** 2; // thickest ahead of mid chord
  const sa = sin(a);
  out.set(0, 0, 0);
  for (const k of [0, 1, 2, 3] as const) {
    const r = i + k - 2; // index into rings; -2 and -1 are the loops on the body
    if (r < 0) out.addScaledVector(r === -2 ? table[0] : table[1], w[k]);
    else {
      const s = item(rings, min(5, r));
      c0.copy(s.mid)
        .addScaledVector(s.chord, ca)
        .addScaledVector(s.up, sa * (sa > 0 ? s.top : s.under));
      out.addScaledVector(c0, w[k]);
    }
  }
  return out;
}

const qArm = new Quaternion();
const qHand = new Quaternion();
const qRoot = new Quaternion();
const q1 = new Quaternion();
const q2 = new Quaternion();
const elbow = new Vector3();
const wrist = new Vector3();
const tipOfHand = new Vector3();
const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const v4 = new Vector3();
const turn = (q: Quaternion, axis: Vector3, angle: number) =>
  q.multiply(q2.setFromAxisAngle(axis, angle));
const along = (yaw: number, out: Vector3) => out.set(sin(yaw), 0, cos(yaw));
const identity = new Quaternion();

let open = 1;
let splay = 0;
let load = 0;
let tuck = 0;

/** Places the bones and the skin's cross sections. `bank` lowers this wing and raises the other. */
function bend(pose: Pose, bank: number) {
  open = pose.open;
  splay = pose.splay;
  load = pose.load;
  tuck = pose.tuck;
  // Shut, the wing rides on the flank instead of inside it, and closes in over the rump.
  shoulder.copy(SHOULDER).add(v1.set(-0.7, 0.02, 0.3).multiplyScalar(tuck));
  qArm.setFromAxisAngle(X, -(pose.flap + bank));
  turn(qArm, Y, pose.sweep);
  turn(qArm, Z, pose.twist);
  if (tuck) qArm.premultiply(q2.setFromAxisAngle(Y, -0.12 * tuck));
  const manusYaw = mix(mix(-94, -92, tuck), -13, open) * deg;
  along(mix(mix(-70, -84, tuck), -32, open) * deg, v1).applyQuaternion(qArm);
  elbow.copy(shoulder).addScaledVector(v1, HUMERUS);
  along(mix(mix(62, 76, tuck), 32, open) * deg, v1).applyQuaternion(qArm);
  wrist.copy(elbow).addScaledVector(v1, ULNA);
  // The hand plane tilts and rolls about the manus itself.
  qHand.copy(qArm);
  turn(qHand, Y, manusYaw);
  turn(qHand, X, -pose.hand);
  turn(qHand, Z, pose.roll);
  turn(qHand, Y, -manusYaw);
  along(manusYaw, v1).applyQuaternion(qHand);
  tipOfHand.copy(wrist).addScaledVector(v1, MANUS);

  // Cross sections, body to fingertip: leading point, trailing point, up, thickness.
  const set = (
    i: number,
    lead: Vector3,
    trail: Vector3,
    q: Quaternion,
    top: number,
    under: number,
  ) => {
    const s = item(rings, i);
    s.mid.addVectors(lead, trail).multiplyScalar(0.5);
    s.chord.subVectors(lead, trail).multiplyScalar(0.5);
    s.up.copy(Y).applyQuaternion(q);
    s.top = top;
    s.under = under;
  };
  const slim = 1 - 0.8 * tuck; // no loose shoulder in front of a shut wing
  qRoot.slerpQuaternions(identity, qArm, 0.6);
  set(
    0,
    v1
      .set(0.66 * slim, -0.02, 0.6 * slim)
      .applyQuaternion(qRoot)
      .add(shoulder),
    v2.set(-1.95, -0.12, 0.95).applyQuaternion(qRoot).add(shoulder),
    qRoot,
    0.34,
    0.46,
  );
  const front = v3
    .set(0.5 * slim, 0, 0.3 * slim)
    .applyQuaternion(qArm)
    .add(shoulder);
  const lead = v4.set(0.2, 0, 0).applyQuaternion(qArm).add(wrist); // leading edge at the wrist
  set(
    1,
    v1.lerpVectors(front, lead, 0.4),
    v2.set(-0.62, 0, 0.05).applyQuaternion(qArm).add(elbow),
    qArm,
    0.27,
    0.27,
  );
  v2.lerpVectors(elbow, wrist, 0.52);
  set(
    2,
    v1.lerpVectors(front, lead, 0.74),
    v2.add(c0.set(-0.5, 0, 0.05).applyQuaternion(qArm)),
    qArm,
    0.21,
    0.17,
  );
  q1.slerpQuaternions(qArm, qHand, 0.5);
  set(3, lead, v2.set(-0.5, 0, 0.12).applyQuaternion(q1).add(wrist), q1, 0.16, 0.12);
  along(manusYaw + PI / 2, c0).applyQuaternion(qHand); // forward of the manus
  v1.lerpVectors(wrist, tipOfHand, 0.5).addScaledVector(c0, 0.2);
  v2.lerpVectors(wrist, tipOfHand, 0.5).addScaledVector(c0, -0.3);
  set(4, v1, v2, qHand, 0.11, 0.08);
  v1.copy(tipOfHand).addScaledVector(c0, 0.12);
  v2.copy(tipOfHand).addScaledVector(c0, -0.12);
  set(5, v1, v2, qHand, 0.05, 0.04);
}

// ---- writing transforms -----------------------------------------------------------------------

// Eight floats per feather and instant: root, bend, quaternion. The left side mirrors the right.
function write(
  data: Float32Array,
  at: number,
  p: Vector3,
  q: Quaternion,
  flex: number,
  side: number,
) {
  data[at] = p.x;
  data[at + 1] = p.y;
  data[at + 2] = p.z * side;
  data[at + 3] = flex;
  data[at + 4] = q.x * side;
  data[at + 5] = q.y * side;
  data[at + 6] = q.z;
  data[at + 7] = q.w;
}

const p = new Vector3();
const q = new Quaternion();
const pt = new Vector3();
const pa = new Vector3();
const dir = new Vector3();
const up = new Vector3();
const cross = new Vector3();

function placeFlight(f: Flight) {
  const start = f.bone === 'manus' ? wrist : f.bone === 'ulna' ? elbow : shoulder;
  const end = f.bone === 'manus' ? tipOfHand : f.bone === 'ulna' ? wrist : elbow;
  p.lerpVectors(start, end, f.along);
  // Negative `hand` leans the innermost feathers back towards the body.
  if (f.hand >= 0) q.slerpQuaternions(qArm, qHand, f.hand);
  else q.slerpQuaternions(qArm, identity, -f.hand);
  p.addScaledVector(up.copy(Y).applyQuaternion(q), -f.deep);
  const yaw = mix(mix(f.folded, f.shut, tuck), f.spread, open) + f.fan * splay * open;
  if (f.ahead) p.addScaledVector(along(yaw + PI / 2, dir).applyQuaternion(q), f.ahead);
  turn(q, Y, yaw - PI / 2);
  if (f.droop) turn(q, Z, -f.droop);
  turn(q, X, f.roll);
}

/** Direction the wing's feathers point at a station, as a yaw in the wing plane. */
function flow(t: number) {
  const arm = mix(mix(-114, -94, tuck), -96, open);
  const inner = mix(mix(-112, -96, tuck), -80, open);
  const outer = mix(mix(-98, -94, tuck), -34, open) + 8 * splay * open;
  const yaw =
    t < 3.6 ? mix(arm, inner, max(0, t - 0.6) / 3) : mix(inner, outer, min(1, (t - 3.6) / 2.2));
  return yaw * deg;
}

interface Covert extends Feather {
  t: number; // station along the wing
  a: number; // angle round its section
  flat: number;
  table: Loops;
  aside: Loops;
  outward: number;
  stray: number;
  lift: number;
}
function placeCovert(f: Covert) {
  wingSkin(f.t, f.a, f.table, p);
  const e = 0.06;
  wingSkin(min(6, f.t + e), f.a, f.table, pt).sub(wingSkin(min(6, f.t + e) - e, f.a, f.table, c1));
  wingSkin(f.t, f.a + e, f.aside, pa).sub(p);
  up.crossVectors(pa, pt).normalize();
  const hand = max(0, min(1, (f.t - 2.4) / 1.8));
  q.slerpQuaternions(qArm, qHand, hand);
  // The rear rows lie along the flight feathers, not down the rounded trailing edge.
  up.lerp(
    c1
      .copy(Y)
      .multiplyScalar(f.a > 0 ? 1 : -1)
      .applyQuaternion(q),
    f.flat,
  ).normalize();
  along(flow(f.t) + f.stray, dir).applyQuaternion(q);
  // At the root they turn with the body's feathers, except in front, where those part round the wing.
  const front = up.x * up.x;
  if (f.t < 1) dir.lerp(c1.copy(X).negate(), (1 - f.t) * (1 - front));
  // The marginal coverts lie along the leading edge, pointing to the hand.
  dir.lerp(pt.normalize(), max(f.outward, (1 - f.t) * front) * (1 - tuck));
  // On a shut wing the shoulder lies sleek, every feather towards the tail.
  if (tuck) dir.lerp(c1.copy(X).negate(), tuck * max(0, 1 - f.t / 2.5));
  dir.addScaledVector(up, -dir.dot(up)).normalize();
  // Lift the tip so each row shingles over the next.
  dir.addScaledVector(up, f.lift).normalize();
  up.addScaledVector(dir, -up.dot(dir)).normalize();
  frame(dir, up, q);
  p.addScaledVector(up, -0.03);
  // A shut wing keeps its lining and the front of its shoulder out of sight, inside the body.
  if (tuck && (f.lining || (f.t < 1.5 && f.a < 0.7)))
    p.lerp(c1.set(max(-2.5, min(0.6, p.x)), -0.2, 0), 0.85 * tuck);
}
const c1 = new Vector3();
/** Quaternion whose x axis is `x`, y axis is `y` (orthonormal). */
function frame(x: Vector3, y: Vector3, out: Quaternion) {
  cross.crossVectors(x, y);
  const m00 = x.x,
    m11 = y.y,
    m22 = cross.z;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    out.set((y.z - cross.y) * s, (cross.x - x.z) * s, (x.y - y.x) * s, 0.25 / s);
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    out.set(0.25 * s, (y.x + x.y) / s, (cross.x + x.z) / s, (y.z - cross.y) / s);
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    out.set((y.x + x.y) / s, 0.25 * s, (cross.y + y.z) / s, (cross.x - x.z) / s);
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    out.set((cross.x + x.z) / s, (cross.y + y.z) / s, 0.25 * s, (x.y - y.x) / s);
  }
  return out;
}

function placeTail(
  f: (typeof tail)[number],
  side: number,
  fan: number,
  swing: number,
  twist: number,
) {
  const i = f.order;
  const a = (i === 0 ? 0.03 : 0.03 + 0.19 * i) * fan;
  p.set(0.05 * i - 0.1, 0.05 - 0.028 * i, 0.06 + 0.055 * i);
  q.identity();
  turn(q, Y, -PI + a + swing * side);
  turn(q, X, 5 * deg);
  // Rolling the fan lifts one side of it.
  p.applyAxisAngle(X, -twist * side);
  q.premultiply(q2.setFromAxisAngle(X, -twist * side));
}

// ---- layout -----------------------------------------------------------------------------------

/* Lay the coverts out once, evenly along the skin of a half-raised wing. */
const level: Pose = {
  pitch: 0,
  fan: 0,
  heave: 0,
  tuck: 0,
  grip: 0,
  stow: 1,
  surge: 0,
  flap: 0.1,
  sweep: 0,
  twist: 0,
  open: 0.95,
  hand: 0,
  roll: 0,
  splay: 0.2,
  load: 0,
};
bend(level, 0);
const covertList: Covert[] = [];
for (const r of coverts) {
  const a = r.a * deg;
  const flat = max(0, min(1, (Math.abs(r.a) - 60) / 70));
  const table = loopTable(a);
  const last = new Vector3();
  let walked = rand() * r.gap;
  wingSkin(r.from, a, table, last);
  const aside = loopTable(a + 0.06);
  for (let t = r.from; t < (r.to ?? (r.top ? 5.75 : 4.9)); t += 0.01) {
    wingSkin(t, a, table, p);
    walked += p.distanceTo(last);
    last.copy(p);
    if (walked < r.gap) continue;
    walked -= r.gap * (0.75 + 0.5 * rand());
    const hand = max(0, min(1, (t - 3.6) / 2)); // coverts lengthen over the hand, then taper
    const root = max(0, min(1, 1.35 - t * 0.8)); // and grow into scapulars at the shoulder
    const size =
      (r.greater ? mix(1, 1.18, hand * (1.6 - hand)) : mix(1, 0.72, hand)) *
      (1 + (r.greater ? 0.25 : r.top ? 0.75 : 0.25) * root);
    const pale = 0.88 + 0.12 * rand();
    const edge = Math.abs(r.a) < 30;
    covertList.push(
      feather({
        t,
        a,
        flat,
        table,
        aside,
        outward: 0.85 * max(0, 1 - Math.abs(r.a) / 60),
        stray: (rand() - 0.5) * 0.16,
        length: r.length * size * (0.94 + 0.12 * rand()),
        lead: r.wide * mix(1, 0.8, hand) * (1 + 0.6 * root),
        trail: r.wide * 1.08 * mix(1, 0.86, hand) * (1 + 0.6 * root),
        tip: 0.5,
        lift: r.greater ? (r.top ? 0.05 : 0.12) : 0.07 + (r.top ? 0 : 0.05 * flat),
        // Seen from its own outer face an under covert follows the hollow of the wing.
        curl: edge ? 0.04 : (r.greater ? 0.1 : 0.24) * (r.top ? 1 : -0.4),
        // Bent round the thin leading edge, but nearly flat where the shoulder is broad.
        camber: edge ? mix(0.3, 0.1, root) : r.top ? 0.16 : 0.1,
        // White where the wing leaves the flank, buff further out.
        ink: tinted(
          r.top ? INK.blue : blend(INK.cream, INK.buff, min(1, max(0, t - 0.6))),
          r.a === -40 ? pale * mix(1, 0.4 + 0.5 * rand(), 1 - root) : pale,
        ),
        gloss: r.top ? (r.greater ? 0.8 : 1) : 0,
        thin: r.top ? 0 : 0.35,
        flex: (r.greater ? 0.05 : 0) * (r.top ? 1 : -1),
        covert: true,
        lining: r.top ? 0 : 1,
      }),
    );
  }
}
const both = (list: Feather[]): Feather[] =>
  [1, -1].flatMap((side) => list.map((f) => ({ ...f, side })));
/** Static description of the moving feathers, in the order `solve` writes them. */
export const QUILLS = [...both(flight), ...both(tail)];
export const COVERTS = both(covertList);

/** Skin mesh: a grid of stations by angles for each wing, x y z per vertex. */
export const SKIN = { along: 22, round: 14 };
const angles = Array.from({ length: SKIN.round + 1 }, (_, k) => (k / SKIN.round) * 2 * PI - PI);
const tables = angles.map(loopTable);

/**
 * Writes all moving feathers and both wing skins for one instant.
 * `quills` and `small` hold 16 floats per feather, two instants; `slot` picks 0 or 1.
 */
export interface Extra {
  bank: number;
  tail: number; // pitch of the tail
  rudder: number;
  tilt: number;
  lag: number;
}
export function solve(
  pose: Pose,
  extra: Extra,
  quills: Float32Array,
  small: Float32Array,
  slot: number,
  skins: Float32Array,
) {
  let at = slot * 8;
  let atSmall = slot * 8;
  const vertex = (SKIN.along + 1) * (SKIN.round + 1) * 3;
  for (const side of [1, -1]) {
    bend(pose, -extra.bank * side);
    for (const f of flight) {
      placeFlight(f);
      write(quills, at, p, q, load * f.flex, side);
      at += 16;
    }
    for (const f of covertList) {
      placeCovert(f);
      write(small, atSmall, p, q, load * f.flex, side);
      atSmall += 16;
    }
    let s = side > 0 ? 0 : vertex;
    for (let i = 0; i <= SKIN.along; i++)
      for (let k = 0; k <= SKIN.round; k++) {
        wingSkin((i / SKIN.along) * 5.98, item(angles, k), item(tables, k), p);
        skins[s++] = p.x;
        skins[s++] = p.y;
        skins[s++] = p.z * side;
      }
  }
  q1.setFromAxisAngle(Z, extra.tail);
  for (const side of [1, -1])
    for (const f of tail) {
      placeTail(f, side, pose.fan * 1.05, extra.rudder, extra.tilt);
      p.applyQuaternion(q1).add(TAIL_ROOT);
      q.premultiply(q1);
      write(quills, at, p, q, extra.lag * f.flex, side);
      at += 16;
    }
}
