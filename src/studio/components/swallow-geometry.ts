import {
  BufferGeometry,
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Vector3,
  MathUtils,
} from 'three';

const { lerp, smoothstep } = MathUtils;
export const WRIST = 0.54;
export const HAND = 0.91;
// Shoulder joint. It sits high, so the open wing leaves the body level with the back.
export const ROOT = [0.146, 0.06, 0.063] as const;

// Bird coordinates are relative to a unit-length torso. X points
// toward the bill, Y up, Z out along the right wing. Mirror only at the joint.
type Station = [x: number, back: number, belly: number, halfWidth: number];
const trunk: Station[] = [
  [-0.565, 0.026, 0.025, 0.001],
  [-0.48, 0.053, -0.001, 0.043],
  [-0.41, 0.069, -0.014, 0.059],
  [-0.34, 0.082, -0.034, 0.075],
  [-0.22, 0.106, -0.086, 0.104],
  [-0.095, 0.124, -0.138, 0.13],
  [0.055, 0.134, -0.17, 0.147],
  [0.145, 0.136, -0.174, 0.146],
  [0.19, 0.133, -0.168, 0.14],
  [0.225, 0.129, -0.148, 0.128],
  [0.258, 0.127, -0.122, 0.113],
  [0.288, 0.134, -0.103, 0.107],
  [0.326, 0.153, -0.078, 0.103],
  [0.375, 0.163, -0.057, 0.1],
  [0.415, 0.158, -0.044, 0.09],
  [0.447, 0.142, -0.025, 0.073],
  [0.472, 0.108, 0.005, 0.047],
  [0.486, 0.079, 0.026, 0.027],
  [0.489, 0.055, 0.054, 0.001],
];
const culmen: Station[] = [
  [0.421, 0.064, 0.033, 0.041],
  [0.464, 0.076, 0.035, 0.033],
  [0.506, 0.067, 0.04, 0.019],
  [0.54, 0.059, 0.045, 0.008],
  [0.557, 0.048, 0.047, 0.0005],
];
const mandible: Station[] = [
  [0.431, 0.037, 0.022, 0.041],
  [0.469, 0.037, 0.021, 0.033],
  [0.518, 0.046, 0.033, 0.013],
  [0.553, 0.047, 0.046, 0.0005],
];

// Smooth the silhouette and cross sections together, so throat, forehead,
// breast and rump can each have a different offset from the spine.
// `t` runs from the tail end to the bill, `u` once around from the top.
const skin =
  (sections: Station[], body: boolean) =>
  (t: number, u: number): [x: number, y: number, z: number] => {
    const f = Math.min(t, 1 - 1e-9) * (sections.length - 1),
      i = Math.floor(f),
      v = f - i;
    const sample = (column: 0 | 1 | 2 | 3) => {
      const get = (offset: number) =>
        (sections[MathUtils.clamp(i + offset, 0, sections.length - 1)] as Station)[column];
      const a = get(-1),
        b = get(0),
        c = get(1),
        d = get(2);
      return b + 0.5 * v * (c - a + v * (2 * a - 5 * b + 4 * c - d + v * (3 * (b - c) + d - a)));
    };
    const x = sample(0),
      top = sample(1),
      bottom = sample(2),
      w = sample(3);
    const angle = u * Math.PI * 2,
      h = Math.cos(angle);
    const y = lerp(bottom, top, (1 + h) * 0.5);
    if (!body) return [x, y, w * Math.sin(angle)];
    // A bird's trunk is not an ellipse. Across the shoulders the upper half is squared into a broad
    // back the wings run into; under the breast the sides fall straighter to the keel of the sternum.
    const shoulders = smoothstep(x, -0.2, 0) * (1 - smoothstep(x, 0.2, 0.3));
    const breast = smoothstep(x, -0.3, -0.04) * (1 - smoothstep(x, 0.17, 0.3));
    const side = Math.sin(angle);
    const z =
      Math.sign(side) *
      Math.abs(side) ** (1 - 0.38 * shoulders * Math.max(0, h) + 0.42 * breast * Math.max(0, -h));
    return [x, y, w * z * (1 + 0.062 * h)];
  };
/** A point on the trunk's surface. */
export const trunkAt = skin(trunk, true);

export function loft(part: 'body' | 'bill' | 'jaw') {
  const body = part === 'body';
  const sections = body ? trunk : part === 'bill' ? culmen : mandible;
  const at = skin(sections, body);
  const mesh = new Surface();
  // The bill is a few dozen pixels long even at the perch: it needs far fewer faces than the body.
  mesh.grid(
    (sections.length - 1) * (body ? 4 : 3),
    body ? 40 : 12,
    (t, u) => [...at(t, u), t, u, 0, 0],
    true,
  );
  return mesh.geometry();
}

// Small feathers that lie on the trunk with their tips raised, so its outline is feathered instead of
// a clean curve. They stand along the back and under the breast and belly, the two lines a side view
// shows. Each vertex also records the surface point beneath it (`skin`), which is what gets painted:
// a tuft carries exactly the plumage it covers.
export function tuftGeometry() {
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  const point = (t: number, u: number) => new Vector3(...trunkAt(MathUtils.clamp(t, 0, 1), u));
  const positions: number[] = [],
    skins: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  function lay(t: number, u: number, length: number, width: number, lift: number) {
    const e = 1e-3;
    const here = point(t, u);
    const along = point(t - e, u).sub(here),
      around = point(t, u + e).sub(here);
    const normal = around.clone().cross(along).normalize();
    // Out from the spine, whichever way the two tangents happened to wind.
    if (normal.dot(new Vector3(0, here.y - point(t, 0.25).y, here.z)) < 0) normal.negate();
    const dt = (length * e) / along.length(),
      du = (0.5 * width * e) / around.length();
    const start = positions.length / 3;
    // Base tucked under the surface, a broad middle, one tip: three triangles.
    for (const [back, across, raise] of [
      [0, -1, -0.3],
      [0, 1, -0.3],
      [0.55, -0.85, 0.5],
      [0.55, 0.85, 0.5],
      [1, 0, 1],
    ] as const) {
      const tt = t - dt * back,
        uu = u + du * across;
      const on = point(tt, uu);
      skins.push(on.x, on.y, on.z);
      on.addScaledVector(normal, lift * raise);
      positions.push(on.x, on.y, on.z);
      normals.push(normal.x, normal.y, normal.z);
      // The plumage is mirrored about the spine, so a tuft that straddles it reflects instead of wrapping.
      uvs.push(tt, uu < 0 ? -uu : uu > 1 ? 2 - uu : uu);
    }
    indices.push(
      start,
      start + 1,
      start + 2,
      start + 1,
      start + 3,
      start + 2,
      start + 2,
      start + 3,
      start + 4,
    );
  }
  // Rows a feather apart along the body, staggered; `band` is the half-width of each strip in turns.
  const rows = 34;
  for (let row = 0; row < rows; row++) {
    const t = 0.1 + (0.62 * (row + 0.5)) / rows;
    const x = trunkAt(t, 0)[0];
    // Back: sleek, from the rump to the nape and no further (the head is smooth), narrow enough to
    // stay clear of the wing roots.
    if (x < 0.27)
      for (let k = -2; k <= 2; k++) {
        const u = (k + (row % 2 ? 0.5 : 0) + 0.4 * (random() - 0.5)) * 0.03;
        if (Math.abs(u) < 0.075)
          lay(t + 0.006 * random(), u, 0.042, 0.03, 0.0055 + 0.003 * random());
      }
    // Underside: looser, deepest on the breast, from the vent forward to the collar, and short of
    // the flanks the folded wings lie on.
    if (x < 0.2)
      for (let k = -4; k <= 4; k++) {
        const u = 0.5 + (k + (row % 2 ? 0.5 : 0) + 0.4 * (random() - 0.5)) * 0.031;
        const loose = 0.009 + 0.004 * smoothstep(x, -0.3, 0.1) + 0.004 * random();
        lay(t + 0.006 * random(), u, 0.046, 0.034, loose);
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('skin', new Float32BufferAttribute(skins, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  g.setAttribute(
    'plume',
    new Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2),
  );
  g.setIndex(indices);
  return g;
}

// One indexed buffer per moving part. Vanes keep their own continuous UVs
// and layer number, even where a primary overlaps the next one.
type Vertex = [
  x: number,
  y: number,
  z: number,
  cross: number,
  length: number,
  layer: number,
  id: number,
];
class Surface {
  positions: number[] = [];
  uv: number[] = [];
  details: number[] = [];
  triangles: number[] = [];
  grid(rows: number, cols: number, point: (t: number, u: number) => Vertex, reverse = false) {
    const start = this.positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const [x, y, z, u, v, layer, id] = point(row / rows, col / cols);
        this.positions.push(x, y, z);
        this.uv.push(u, v);
        this.details.push(layer, id);
        if (row === rows || col === cols) continue;
        const a = start + row * (cols + 1) + col,
          b = a + cols + 1;
        if (reverse) this.triangles.push(a, a + 1, b, b, a + 1, b + 1);
        else this.triangles.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('plume', new Float32BufferAttribute(this.details, 2));
    g.setIndex(this.triangles);
    g.computeVertexNormals();
    return g;
  }
}

// A single continuous skin spans the arm, wrist and hand. All overlapping
// surfaces at a given distance share weights, including the leading edge.
function bindWing(g: BufferGeometry) {
  const p = g.getAttribute('position'),
    indices: number[] = [],
    weights: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const arm = smoothstep(z, -0.02, 0.105);
    const wrist = smoothstep(z, WRIST - 0.15, WRIST + 0.15);
    const tip = smoothstep(z, HAND - 0.18, HAND + 0.18);
    indices.push(0, 1, 2, 3);
    weights.push(1 - arm, arm - wrist, wrist - tip, tip);
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(indices, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  return g;
}

type Point = [x: number, z: number];
interface Blade {
  from: Point;
  to: Point;
  width: number;
  curve: number;
  layer: number;
  id: number;
  streamer?: boolean;
}
const arch = (z: number) => 0.044 * Math.sin(z * 2.45) - 0.025 * z * z;
const foreEdge = (z: number) => 0.057 + 0.068 * Math.sin(z * 3.6) - 0.046 * z * z;

// A bowed rachis supports two unequal vanes. The shaft is higher than
// either edge. A shallow transverse tilt sets the order of the overlap.
function blade(mesh: Surface, b: Blade) {
  const {
    from: [x0, z0],
    to: [x1, z1],
    layer,
    id,
    streamer,
  } = b;
  const tail = layer === 4;
  const flight = layer === 0;
  const dx = x1 - x0,
    dz = z1 - z0;
  const across = new Vector3(dz, 0, -dx).normalize();
  // Faces go where the outline needs them. Rows crowd toward the rounded tip.
  const rows = streamer ? 22 : flight ? 12 : tail ? 8 : 7;
  mesh.grid(rows, 4, (row, u) => {
    const t = streamer ? row : 1 - (1 - row) ** 1.6;
    const s = u * 2 - 1;
    const shoulder = Math.sin(Math.PI * t);
    const taper = streamer
      ? lerp(1, 0.165, smoothstep(t, 0.26, 0.82))
      : flight
        ? 1 - 0.48 * smoothstep(id, 10, 16) * smoothstep(t, 0.36, 1)
        : 1;
    const width =
      b.width *
      taper *
      (0.52 + 0.48 * smoothstep(t, 0, 0.35)) *
      // Outer primaries end in a point. Inner feathers and coverts stay round-tipped.
      Math.max(0.0001, 1 - t ** (flight ? lerp(6, 2.8, smoothstep(id, 8, 16)) : 5)) ** 0.38;
    const offset = b.curve * shoulder + s * width * (1 - 0.16 * s);
    const x = x0 + dx * t + across.x * offset,
      z = z0 + dz * t + across.z * offset;
    const ridge = width * (0.08 * (1 - s * s) - 0.1 * s);
    let y = arch(z) + 0.075 * x + ridge;
    if (tail)
      y =
        0.014 * shoulder - 0.038 * z * z + 0.012 * t * t + ridge + (streamer ? 0.038 * t ** 3 : 0);
    else if (!flight) {
      const distance = Math.max(0, foreEdge(z) - x);
      const chord = 0.352 * Math.max(0, 1 - ((z + 0.062) / 0.972) ** 2);
      const section = chord > 0 ? MathUtils.clamp(distance / chord, 0, 1) : 1;
      const thickness = ((0.054 - (0.028 * (z + 0.062)) / 0.972) * chord) / 0.352;
      // A covert grows out of the leading edge: its root lies under that surface and it lifts clear along
      // its length, so nothing shows between the two from ahead. Shorter tiers sit higher. Toward the
      // wrist the leading edge thins to nothing, and the coverts settle onto the flight feathers with it,
      // their forward web turned down onto them.
      const full = Math.min(1, thickness / 0.02);
      const clear =
        (lerp(0.008, 0.011, full) +
          lerp(0.0015, 0.004, full) * (layer - 1) +
          0.006 * shoulder * full) *
        (1 - (1 - full) * Math.max(0, s) ** 2);
      y +=
        2 * thickness * Math.sqrt(section * (1 - section)) +
        lerp(-0.012 * full, clear, smoothstep(t, 0, 0.4));
    }
    return [x, y, z, s, t, layer, id];
  });
}

// Secondary tips follow the elbow. Primaries sweep back progressively as
// they fan out from the hand, narrowing to a single pointed outer feather.
const tips: Point[] = [
  [-0.435, 0.058],
  [-0.46, 0.134],
  [-0.467, 0.215],
  [-0.461, 0.296],
  [-0.447, 0.377],
  [-0.426, 0.457],
  [-0.41, 0.536],
  [-0.399, 0.614],
  [-0.397, 0.691],
  [-0.417, 0.77],
  [-0.407, 0.858],
  [-0.394, 0.956],
  [-0.376, 1.054],
  [-0.353, 1.159],
  [-0.326, 1.258],
  [-0.288, 1.352],
  [-0.243, 1.436],
];

// Fold the fan back along the flank. The leading edge rolls under the
// breast, while the long primaries meet above the tail. The folded surface
// has the same vertices and feather coordinates as the extended wing.
function foldWing(wing: BufferGeometry) {
  const folded = new BufferGeometry();
  const p = wing.getAttribute('position');
  const rest = p.clone();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);

    const thickness = y - arch(z) - 0.075 * x;
    const plume = wing.getAttribute('plume'),
      uv = wing.getAttribute('uv');
    const layer = plume.getX(i),
      row = Math.abs(layer),
      id = plume.getY(i);
    const u = uv.getX(i),
      v = uv.getY(i);
    const feather = row < 4;
    // In the closed wing the feather shafts lie almost parallel. The
    // secondaries overlap the back, primaries extend past the rump.
    let along: number, height: number, depth: number;
    if (feather) {
      const flight = row === 0;
      const q = id / (flight ? 16 : 10 + 2 * row);
      const start = 0.059 + 0.024 * q;
      const end = flight
        ? -0.357 - 0.615 * q ** 1.15
        : -0.445 +
          0.098 * (row - 1) +
          0.134 * q -
          0.079 * Math.sin(q * Math.PI) +
          0.058 * smoothstep(q, 0.69, 1) +
          0.008 * Math.sin(id * 2.31 + row);
      const taper = Math.sqrt(Math.max(0.0001, 1 - v ** 6));
      const half = flight ? 0.031 : 0.017;
      along = lerp(start, end, v) + u * half * taper * 0.69;
      const tip = flight ? 0.079 - 0.046 * q : 0.073 - 0.153 * q + row * 0.011;
      height =
        lerp(0.058 - 0.117 * q, tip, v) -
        half * u * taper -
        (flight ? 0.056 : 0.029) * Math.sin(v * Math.PI);
      const flank = 0.034 + 0.119 * smoothstep(along, -0.777, 0.019);
      const tier = flight ? 0.008 : 0.024 + 0.008 * row;
      const arc = 1 - 0.24 * (height / 0.109) ** 2;
      depth = (flank + tier + 0.008 * Math.sin(v * Math.PI) - u * 0.0035) * arc;
      depth -= 0.108 * (1 - smoothstep(v, 0, 0.72)) + (0.055 * smoothstep(q, 0.76, 1) * row) / 3;
    } else {
      const r = (z + 0.062) / 0.972;
      const fullness = Math.sqrt(Math.max(0, 1 - (2 * r - 1) ** 2));
      along = 0.213 - 0.712 * r;
      height = 0.029 - 0.095 * fullness * u - 0.024 * Math.sin(Math.PI * r) + 0.02 * r;
      depth = 0.112 + 0.03 * Math.sin(1.6 * Math.PI * r) + thickness * 1.12 - 0.033 * u * u;
    }
    const fold = feather ? 1 : smoothstep(z, -0.062, 0.026);
    rest.setXYZ(
      i,
      lerp(x, along - ROOT[0], fold),
      lerp(y, height - ROOT[1], fold),
      lerp(z, depth - ROOT[2], fold),
    );
  }
  folded.setIndex(wing.getIndex());
  folded.setAttribute('position', rest);
  folded.computeVertexNormals();
  wing.morphAttributes.position = [rest];
  wing.morphAttributes.normal = [folded.getAttribute('normal')];
}

export interface WingShape {
  rootOffsetX: number;
  rootOffsetZ: number;
}
export function wingGeometry(shape: WingShape) {
  const mesh = new Surface();
  // Closed, elliptical leading edge buried in the shoulder. Rows run
  // spanwise. Its underside is the wing lining; the coverts lie on its upper side only.
  mesh.grid(26, 14, (t, u) => {
    const z = lerp(-0.062, 0.91, t),
      a = u * 2 * Math.PI;
    const taper = Math.max(0.001, 1 - t ** 2);
    const half = 0.176 * taper;
    const x = foreEdge(z) - half * (1 - Math.cos(a));
    const y = arch(z) + 0.075 * x + (0.054 - 0.028 * t) * Math.sin(a) * taper;
    return [x, y, z, Math.cos(a), z, 5, 0];
  });
  for (const [i, to] of tips.entries()) {
    const z = i < 7 ? i * 0.066 : 0.45 + 0.028 * (i - 7);
    blade(mesh, {
      from: [foreEdge(z) - 0.084 + shape.rootOffsetX, z + shape.rootOffsetZ],
      to,
      width: i < 7 ? 0.071 : 0.081,
      curve: 0.013 + 0.045 * smoothstep(i, 7, 16),
      layer: 0,
      id: i,
    });
  }
  for (const [row, count] of [13, 15, 17].entries()) {
    for (let i = 0; i < count; i++) {
      const q = i / (count - 1),
        z = q * (0.78 - 0.07 * row);
      const reach = (0.283 - 0.058 * row) * (1 - 0.72 * q * q) + 0.009 * Math.sin(i * 2.31 + row);
      const swept = q * q * (0.115 - 0.025 * row);
      const x = foreEdge(z) - 0.064;
      blade(mesh, {
        from: [x, z],
        to: [x - reach + swept * 0.42, z + swept + 0.029],
        curve: 0.008,
        width: (0.061 - 0.008 * row) * (1 + 0.21 * q - 0.7 * q ** 3),
        layer: row + 1,
        id: i,
      });
    }
  }
  const wing = bindWing(mesh.geometry());
  foldWing(wing);
  return wing;
}

// Six pairs of rectrices. The outer pair continues past the fan as
// narrow streamers, while the inner five leave a stepped, forked edge.
export function tailGeometry() {
  const mesh = new Surface();
  const fan: Point[] = [
    [-0.39, 0.03],
    [-0.414, 0.086],
    [-0.446, 0.145],
    [-0.49, 0.204],
    [-0.558, 0.269],
    [-1.018, 0.44],
  ];
  for (const [i, to] of fan.entries()) {
    blade(mesh, {
      from: [0, 0.007 * i],
      to,
      width: i === 5 ? 0.065 : 0.051,
      curve: i === 5 ? 0.053 : 0.002,
      layer: 4,
      id: i,
      streamer: i === 5,
    });
  }
  return mesh.geometry();
}
