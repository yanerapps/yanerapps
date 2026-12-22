// The resting body: its skin, its colors and where every contour feather sits.
// Centimeters; x forward, y up, z to the bird's right. The wing joint is near the origin.
import { Color, Vector3 } from 'three';
import { at } from '../../lib/at.ts';

export type Rgb = [number, number, number];

const hex = (value: number): Rgb => {
  const { r, g, b } = new Color(value);
  return [r, g, b];
};
// Linear working colors, sampled from the reference renders and nudged to a live barn swallow.
export const INK = {
  blue: hex(0x262d49), // steel-blue gloss: back, crown, breast band, coverts
  dusk: hex(0x15161c), // lores, feather bases
  rust: hex(0x6e3e2b), // forehead and throat
  cream: hex(0xe4dbcc), // belly and wing lining
  quill: hex(0x313234), // flight feathers
  tail: hex(0x1f2225),
  horn: hex(0x1d2126), // bill
  foot: hex(0x2a1c1b),
};

export function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stations along the spine: x, top, bottom, half width.
type Station = [x: number, top: number, bottom: number, width: number];
const BODY: Station[] = [
  [3.56, 0.24, -0.06, 0.24],
  [3.44, 0.47, -0.13, 0.38],
  [3.18, 0.77, -0.27, 0.56],
  [2.8, 0.99, -0.47, 0.73],
  [2.35, 1.09, -0.7, 0.84],
  [1.75, 1.09, -0.98, 0.91],
  [1.05, 1.07, -1.36, 1.09],
  [0.35, 1.05, -1.68, 1.31],
  [-0.5, 1.01, -1.86, 1.41],
  [-1.4, 0.93, -1.84, 1.4],
  [-2.2, 0.82, -1.62, 1.26],
  [-3, 0.69, -1.24, 1.02],
  [-3.8, 0.55, -0.8, 0.82],
  [-4.5, 0.41, -0.42, 0.62],
  [-5.05, 0.27, -0.12, 0.42],
];
export const NOSE = at(BODY, 0)[0];
export const VENT = at(BODY, BODY.length - 1)[0];

const section: Rgb = [0, 0, 0];
function sectionAt(x: number) {
  let i = 0;
  while (i < BODY.length - 2 && x < at(BODY, i + 1)[0]) i++;
  const p1 = at(BODY, i);
  const p2 = at(BODY, i + 1);
  const p0 = BODY[i - 1] ?? p1;
  const p3 = BODY[i + 2] ?? p2;
  const h = p2[0] - p1[0];
  const t = Math.min(1, Math.max(0, (x - p1[0]) / h));
  for (const k of [1, 2, 3] as const) {
    const m1 = p0 === p1 ? (p2[k] - p1[k]) / h : (p2[k] - p0[k]) / (p2[0] - p0[0]);
    const m2 = p3 === p2 ? (p2[k] - p1[k]) / h : (p3[k] - p1[k]) / (p3[0] - p1[0]);
    const t2 = t * t;
    const t3 = t2 * t;
    section[(k - 1) as 0 | 1 | 2] =
      (2 * t3 - 3 * t2 + 1) * p1[k] +
      (t3 - 2 * t2 + t) * h * m1 +
      (3 * t2 - 2 * t3) * p2[k] +
      (t3 - t2) * h * m2;
  }
  return section;
}

const signedPow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
/** Skin at station x, angle a from the bird's right side (0) up over the back (π/2). */
export function skin(x: number, a: number, out = new Vector3()) {
  const [top, bottom, width] = sectionAt(x);
  const waist = top - 0.46 * (top - bottom);
  const s = Math.sin(a);
  return out.set(
    x,
    waist + (s > 0 ? top - waist : waist - bottom) * signedPow(s, 0.94),
    width * signedPow(Math.cos(a), 0.94),
  );
}

const du = new Vector3();
const da = new Vector3();
const here = new Vector3();
/** Skin point with its outward normal and the direction feathers lie in (towards the tail). */
export function skinFrame(x: number, a: number, point: Vector3, normal: Vector3, flow: Vector3) {
  const e = 0.02;
  skin(x, a, point);
  skin(Math.max(VENT, x - e), a, du).sub(skin(Math.max(VENT, x - e) + e, a, here));
  skin(x, a + e, da).sub(skin(x, a - e, here));
  normal.crossVectors(da, du).normalize();
  flow.copy(du).normalize();
}

const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

export const tinted = ([r, g, b]: Rgb, by: number): Rgb => [r * by, g * by, b * by];

/** Plumage color at a skin point: [r, g, b, gloss]. `jitter` ruffles the borders feather by feather. */
export function plumage(p: Vector3, jitter = 0): [...Rgb, gloss: number] {
  const x = p.x + jitter * 0.09;
  const y = p.y + jitter * 0.07;
  const z = Math.abs(p.z);
  // Blue above, cream below; the line runs up into the wing root and closes in on the tail.
  const line = -0.2 + 0.35 * step(-1.7, 0, x) - 0.03 * Math.max(0, -1 - x);
  let blue = step(line - 0.05, line + 0.05, y);
  blue = Math.max(blue, step(0.98, 1.06, x)); // breast band, neck and head
  if (jitter) blue = Math.round(blue); // a feather is one or the other
  let c = blend(INK.cream, INK.blue, blue);
  let gloss = blue;
  // Rust throat, below the gape line and ahead of the band.
  const gape = -0.12 - 0.33 * Math.max(0, 3.05 - x);
  const throat = step(1.67, 1.7, x + 0.12 * z) * (1 - step(gape - 0.03, gape, y));
  // Rust forehead, narrowing towards the eye.
  const brow = step(2.9, 2.93, x - 0.3 * Math.max(0, z - 0.2)) * step(0.33, 0.36, y);
  const rust = Math.max(throat, brow);
  c = blend(c, INK.rust, rust);
  gloss *= 1 - rust;
  // Dark lores between bill and eye.
  const lores = step(2.62, 2.75, x) * (1 - step(0.3, 0.4, y)) * step(gape - 0.02, gape + 0.06, y);
  c = blend(c, INK.dusk, lores * 0.92);
  gloss *= 1 - 0.8 * lores;
  return [...c, gloss];
}

/** Spacing of the contour feathers: velvet on the face, broad on the belly. */
function spacing(x: number) {
  if (x > 3) return 0.055 + 0.04 * (3.52 - x);
  if (x > 1.6) return 0.076 + 0.045 * (3 - x);
  if (x > 0) return 0.139 + 0.045 * (1.6 - x);
  if (x > -3.4) return 0.21;
  return 0.21 - 0.03 * (-3.4 - x);
}

interface Contour {
  point: Vector3;
  x: number;
  a: number;
  r: number;
  seed: number;
}
/** Blue-noise scatter of contour feathers over the skin. */
export function scatterFeathers() {
  const rand = random(7);
  const cell = 0.22;
  const grid = new Map<string, Contour[]>();
  const key = (x: number, y: number, z: number) =>
    `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const feathers: Contour[] = [];
  const p = new Vector3();
  const eye = new Vector3(EYE.x, EYE.y, EYE.z);
  // More tries towards the nose, where feathers are small.
  for (let i = 0; i < 90000; i++) {
    const x = VENT + (NOSE - VENT) * rand() ** 0.62;
    const a = rand() * Math.PI * 2;
    skin(x, a, p);
    eye.z = Math.sign(p.z) * EYE.z;
    if (p.distanceTo(eye) < EYE.r * 1.02) continue;
    const r = spacing(x);
    let free = true;
    for (let dx = -1; dx <= 1 && free; dx++)
      for (let dy = -1; dy <= 1 && free; dy++)
        for (let dz = -1; dz <= 1 && free; dz++) {
          const near = grid.get(key(p.x + dx * cell, p.y + dy * cell, p.z + dz * cell));
          if (near) free = near.every((f) => f.point.distanceToSquared(p) > r * r);
        }
    if (!free) continue;
    const feather = { point: p.clone(), x, a, r, seed: rand() };
    const k = key(p.x, p.y, p.z);
    const cellmates = grid.get(k);
    if (cellmates) cellmates.push(feather);
    else grid.set(k, [feather]);
    feathers.push(feather);
  }
  return feathers;
}

export const EYE = { x: 2.84, y: 0.2, z: 0.61, r: 0.215 };
