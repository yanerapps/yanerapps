// The tile the bird stands on, shared by the roof and the feet. The roof is laid out in units of
// SCALE centimeters. And how a leg folds between the bird and that tile.
import { Vector3 } from 'three';

export const SCALE = 12.5;
export const PERCH_X = -0.035;
export const radius = 0.146;
export const centre = -0.428;

/** Crown of the corner tile, in centimeters, at x centimeters. */
export function tileHeight(x: number) {
  return SCALE * (centre + Math.sqrt(Math.max(0, radius * radius - (x / SCALE - PERCH_X) ** 2)));
}

/** Bones below the knee, in centimeters. The thigh and the knee stay inside the body. */
export const SHIN = 1.32;
export const TARSUS = 1.08;

const STANDING = new Vector3(-0.95, -0.98, 0.48);
const DRAWN = new Vector3(-2, -0.28, 0.42);
const DANGLING = new Vector3(-1.3, -2.2, 0.45);
const STOWED = new Vector3(-2.8, -0.81, 0.35);
const reach = new Vector3();
const target = new Vector3();

export const makeLeg = () => ({ knee: new Vector3(), ankle: new Vector3(), foot: new Vector3() });

/** Places one leg, given where its foot stands in the bird's own frame. The ankle always folds back. */
export function foldLeg(
  { knee, ankle, foot }: ReturnType<typeof makeLeg>,
  stand: Vector3,
  side: number,
  grip: number,
  stow: number,
) {
  const mirror = (v: Vector3) => target.copy(v).setZ(v.z * side);
  knee.copy(mirror(STANDING)).lerp(mirror(DRAWN), stow);
  foot.copy(stand).lerp(mirror(DANGLING), 1 - grip);
  foot.lerp(mirror(STOWED), stow);
  let span = reach.subVectors(foot, knee).length();
  reach.divideScalar(span);
  // At full stretch the thigh swings after the foot.
  const short = Math.max(0, span - 0.995 * (SHIN + TARSUS));
  knee.addScaledVector(reach, short);
  span -= short;
  const along = (SHIN ** 2 - TARSUS ** 2 + span ** 2) / (2 * span);
  const back = Math.sqrt(Math.max(0, SHIN ** 2 - along ** 2));
  const level = Math.hypot(reach.x, reach.y);
  ankle.copy(knee).addScaledVector(reach, along);
  ankle.x += (reach.y / level) * back;
  ankle.y -= (reach.x / level) * back;
}
