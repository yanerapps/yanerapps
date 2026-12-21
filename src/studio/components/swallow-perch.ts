// The tile the bird stands on, shared by the roof and the feet. The roof is laid out in units of
// SCALE centimetres.
export const SCALE = 12.5;
export const PERCH_X = -0.035;
export const radius = 0.146;
export const centre = -0.428;

/** Crown of the corner tile, in centimetres, at x centimetres. */
export function tileHeight(x: number) {
  return SCALE * (centre + Math.sqrt(Math.max(0, radius * radius - (x / SCALE - PERCH_X) ** 2)));
}
