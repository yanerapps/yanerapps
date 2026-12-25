// One feather, instanced a few thousand times. The outline is real geometry, bent in the vertex
// shader; barbs, shaft, splits, tail windows, gloss and light shining through are shaded.
import {
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  type Material,
  MeshPhysicalNodeMaterial,
  type Node,
  type NodeBuilder,
  OneFactor,
  PhysicalLightingModel,
  Vector3,
  Vector4,
  ZeroFactor,
} from 'three/webgpu';
import {
  Fn,
  If,
  attribute,
  cameraViewMatrix,
  cos,
  cross,
  float,
  floor,
  fract,
  hash,
  interleavedGradientNoise,
  max,
  mix,
  modelWorldMatrix,
  normalView,
  positionViewDirection,
  positionWorld,
  screenCoordinate,
  sin,
  smoothstep,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Feather } from './swallow-rig.ts';

type Float = Node<'float'>;
type Vec3 = Node<'vec3'>;
type Vec4 = Node<'vec4'>;

/** Shared by every material of the bird. `shutter` runs 0 to 1 between the two solved instants. */
export const shared = {
  shutter: uniform(0),
  head: uniform(new Vector4(0, 0, 0, 1)),
  tail: uniform(new Vector4(0, 0, 0, 1)),
  pass: uniform(0), // index of the sub-frame, spreads soft alpha over the passes
  sun: uniform(new Vector3(0, 1, 0)),
  sky: uniform(0.35),
};

/** smoothstep falling from 1 at `low` to 0 at `high` (WGSL forbids reversed edges). */
const fall = (low: Float | number, high: Float | number, x: Float) =>
  smoothstep(low, high, x).oneMinus();

export const rotate = Fn(([v, q]: [Vec3, Vec4]) =>
  v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2)),
);

export const NECK: [number, number, number] = [1.25, 0.3, 0];
const RUMP: [number, number, number] = [-2.4, 0.4, 0];
const partial = (q: Vec4, w: Float) => mix(vec4(0, 0, 0, 1), q, w).normalize();
/** Bends the resting body: the head turns about the neck, the rump follows the tail. */
export const bendBody = Fn(([p]: [Vec3]) => {
  const head = partial(shared.head, smoothstep(0.7, 2.5, p.x));
  const tail = partial(shared.tail, fall(-4.4, -2.2, p.x));
  const a = rotate(p.sub(vec3(...NECK)), head).add(vec3(...NECK));
  return rotate(a.sub(vec3(...RUMP)), tail).add(vec3(...RUMP));
});
export const turnBody = Fn(([v, x]: [Vec3, Float]) =>
  rotate(
    rotate(v, partial(shared.head, smoothstep(0.7, 2.5, x))),
    partial(shared.tail, fall(-4.4, -2.2, x)),
  ),
);

/** Grid along the shaft by across the vanes, instanced once per entry of `list`. */
export function featherGeometry(list: Feather[], rows: number, across: number[], dynamic: boolean) {
  const geometry = new InstancedBufferGeometry();
  const grid: number[] = [];
  for (let i = 0; i <= rows; i++)
    for (const v of across) grid.push(1 - (1 - i / rows) ** 1.55, v, 0); // finer towards the tip
  const index: number[] = [];
  const w = across.length;
  for (let i = 0; i < rows; i++)
    for (let k = 0; k < w - 1; k++) {
      const a = i * w + k;
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  geometry.setIndex(index);
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(grid), 3));

  const still = new Float32Array(list.length * 20);
  list.forEach((f, i) => {
    still.set(
      [
        f.length,
        f.lead,
        f.trail,
        f.side ?? 1,
        f.curl,
        f.camber,
        f.bow,
        f.tip,
        ...f.ink,
        f.gloss,
        f.seed ?? (i * 0.754877) % 1,
        f.thin,
        f.spot,
        f.wire,
        f.covert ? 1 : 0,
        f.lining ?? 0,
        0,
        0,
      ],
      i * 20,
    );
  });
  const a = new InstancedInterleavedBuffer(still, 20);
  ['size', 'form', 'ink', 'look', 'kind'].forEach((name, i) =>
    geometry.setAttribute(name, new InterleavedBufferAttribute(a, 4, i * 4)),
  );
  const moving = new InstancedInterleavedBuffer(new Float32Array(list.length * 16), 16);
  if (dynamic) moving.setUsage(DynamicDrawUsage);
  ['root0', 'turn0', 'root1', 'turn1'].forEach((name, i) =>
    geometry.setAttribute(name, new InterleavedBufferAttribute(moving, 4, i * 4)),
  );
  geometry.instanceCount = list.length;
  return { geometry, moving };
}

/** Adds sunlight that enters the far side of a thin vane and leaves towards the eye. */
class VaneLighting extends PhysicalLightingModel {
  through: Vec3;
  constructor(through: Vec3) {
    super();
    this.through = through;
  }
  override direct(input: Parameters<PhysicalLightingModel['direct']>[0], builder: NodeBuilder) {
    super.direct(input, builder);
    const lightDirection = input.lightDirection as Vec3;
    const lightColor = input.lightColor as Vec3;
    const directDiffuse = input.reflectedLight.directDiffuse as Vec3;
    const behind = normalView.dot(lightDirection).negate().max(0);
    const ahead = positionViewDirection
      .dot(lightDirection)
      .negate()
      .max(0)
      .pow(5)
      .mul(1.6)
      .add(0.55);
    directDiffuse.addAssign(lightColor.mul(this.through).mul(behind.mul(ahead)).div(Math.PI));
  }
}

class VaneMaterial extends MeshPhysicalNodeMaterial {
  throughNode: Vec3 = vec3(0);
  override setupLightingModel() {
    return new VaneLighting(this.throughNode);
  }
}

/** Covered samples write alpha 0 over a target cleared to 1, so alpha ends up as exact transparency. */
export function punch<T extends Material>(material: T) {
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = ZeroFactor;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = ZeroFactor;
  return material;
}

export function featherMaterial({ body = false } = {}) {
  const size = attribute('size', 'vec4');
  const form = attribute('form', 'vec4');
  const inkIn = attribute('ink', 'vec4');
  const lookIn = attribute('look', 'vec4');
  const kindIn = attribute('kind', 'vec4');

  const vane = varyingProperty('vec4', 'vVane'); // u, v, half width here, length
  const ink = varyingProperty('vec4', 'vInk');
  const look = varyingProperty('vec4', 'vLook');
  const kind = varyingProperty('vec2', 'vKind');
  const covert = kind.x;
  const vN = varyingProperty('vec3', 'vFeatherN');
  const vT = varyingProperty('vec3', 'vFeatherT');
  const vB = varyingProperty('vec3', 'vFeatherB');

  const material = new VaneMaterial({ side: DoubleSide });
  punch(material);

  material.positionNode = Fn(() => {
    const u = attribute('position', 'vec3').x;
    const v = attribute('position', 'vec3').y;
    const r0 = attribute('root0', 'vec4');
    const r1 = attribute('root1', 'vec4');
    const root = mix(r0, r1, shared.shutter).toVar();
    const q = mix(attribute('turn0', 'vec4'), attribute('turn1', 'vec4'), shared.shutter)
      .normalize()
      .toVar();
    const side = size.w;

    // The shaft: pitch and yaw grow along it; two-point quadrature keeps its length.
    const heading = (s: Float) => {
      const pitch = root.w.mul(s).mul(s).sub(form.x.mul(s));
      const yaw = form.z.mul(s).mul(s).mul(side);
      return vec3(cos(pitch).mul(cos(yaw)), sin(pitch), cos(pitch).mul(sin(yaw)));
    };
    const shaft = heading(u.mul(0.2113))
      .add(heading(u.mul(0.7887)))
      .mul(u.mul(size.x).mul(0.5));
    const T = heading(u).toVar();
    const B = vec3(T.z.negate(), 0, T.x).normalize().toVar(); // towards +v on the right side
    const N = cross(B, T).toVar();

    // Outline: quill, full vane, rounded or drawn-out tip.
    const close = u.sub(form.w).max(0).div(form.w.oneMinus());
    const tip = close.pow(2.3).oneMinus().max(0).pow(0.62);
    const base = smoothstep(-0.04, 0.2, u).mul(0.9).add(0.1);
    const wire = mix(1, 0.26, lookIn.w.mul(smoothstep(0.3, 0.6, u)));
    const wide = mix(size.y, size.z, v.greaterThan(0).select(1, 0))
      .mul(tip)
      .mul(base)
      .mul(wire)
      .toVar();
    const reach = v.mul(wide).mul(side);
    const sag = form.y.mul(v).mul(v).mul(wide);
    const local = shaft.add(B.mul(reach)).sub(N.mul(sag)).toVar();
    // Small feathers are shaded closer to the skin they cover, or the plumage turns to scales.
    const n = mix(N.add(B.mul(form.y.mul(v).mul(side).mul(2))), vec3(0, 1, 0), kindIn.x.mul(0.68))
      .normalize()
      .toVar();

    vane.assign(vec4(u, v, wide, size.x));
    ink.assign(inkIn);
    look.assign(lookIn);
    kind.assign(kindIn.xy);

    let p = root.xyz.add(rotate(local, q));
    let normal = rotate(n, q);
    let tangent = rotate(T, q);
    let across = rotate(B.mul(side), q);
    if (body) {
      // Bent point by point like the skin below, so no feather dives under its neighbours when the head turns.
      const x = p.x.toVar();
      p = bendBody(p);
      normal = turnBody(normal, x);
      tangent = turnBody(tangent, x);
      across = turnBody(across, x);
    }
    const toView = (d: Vec3) => cameraViewMatrix.mul(modelWorldMatrix).mul(vec4(d, 0)).xyz;
    vN.assign(toView(normal));
    vT.assign(toView(tangent));
    vB.assign(toView(across));
    return p;
  })();

  // ---- fragment
  const u = vane.x;
  const v = vane.y;
  const seed = look.x;
  const reach = v.abs().mul(vane.z); // cm from the shaft
  const s = u.mul(vane.w); // cm along it
  const hand = v.sign();
  const N0 = vN.normalize().toVar('featherN');
  const upper = N0.dot(positionViewDirection).greaterThan(0).select(1, 0).toVar('featherUpper'); // 1 seen from its outer face
  const N = N0.mul(upper.mul(2).sub(1)).toVar('featherFace');

  // Barbs leave the shaft at about 42 degrees; the belly's are softer, and lie closer along it.
  const pale = smoothstep(0.2, 0.6, ink.y).mul(covert).toVar('pale');
  const pitch = mix(30, 42, covert);
  const line = s.sub(reach.mul(mix(1.1, 2.6, pale))).toVar('barbLine');
  const barb = line.mul(pitch).toVar('barb');
  const crisp = fall(0.3, 1.1, barb.fwidth()).toVar('barbCrisp');
  const groove = sin(barb.mul(Math.PI * 2));
  // Down hangs in fine strands of uneven weight.
  const strand = Fn(() => {
    const at = line.mul(13).add(seed.mul(83)).add(hand.mul(17)).add(200);
    const t = smoothstep(0, 1, fract(at));
    return mix(hash(floor(at)), hash(floor(at).add(1)), t);
  })().toVar('strand');

  // Splits: here and there the barbs let go and leave a notch that opens towards the edge.
  const pace = mix(1.15, 2.4, covert);
  const bay = line.mul(pace).add(seed.mul(37)).toVar('bay');
  const lot = hash(
    floor(bay)
      .add(100)
      .add(hand.mul(41))
      .add(floor(seed.mul(997)).mul(13)),
  ).toVar('lot');
  const depth = fract(lot.mul(7.3)).mul(0.42).add(0.1);
  const opening = smoothstep(depth.oneMinus(), 1.05, v.abs()).mul(0.09);
  const notch = lot.greaterThan(mix(0.93, 0.5, covert)).select(opening, 0);
  const gap = fract(bay).sub(0.5).abs();
  const split = notch
    .greaterThan(0.004)
    .select(smoothstep(notch.sub(gap.fwidth()), notch.add(0.02), gap), 1);
  // The outermost barbs fray; contour feathers dissolve over most of the tip.
  const outer = max(v.abs(), smoothstep(0.5, 1, u).mul(covert).mul(0.98));
  const rim = smoothstep(mix(0.9, mix(0.7, 0.5, pale), covert), 1, outer);
  const loose = rim.mul(mix(0.45, 0.85, covert)).oneMinus();
  const comb = smoothstep(rim.sub(0.35), rim.add(0.05), groove.mul(0.5).add(0.5));
  const fray = mix(loose, comb.mul(0.4).add(loose.mul(0.6)), crisp);

  // Shaft.
  const girth = mix(0.048, 0.014, covert).mul(u.mul(0.8).oneMinus());
  const soft = reach.fwidth().max(0.002);
  const rachis = fall(girth.sub(soft), girth.add(soft), reach)
    .mul(mix(1, 0.6, covert))
    .mul(pale.mul(0.8).oneMinus())
    .toVar('rachis');

  // Stochastic alpha: each pass keeps a different slice, so the sum blends feathers in true order.
  const alpha = max(split.mul(fray), rachis);
  const slice = fract(
    interleavedGradientNoise(screenCoordinate.xy).add(seed.mul(7.7)).add(shared.pass.mul(0.618034)),
  );
  material.maskNode = alpha.greaterThan(slice.mul(0.98).add(0.01));

  material.normalNode = Fn(() => {
    const face = upper.mul(2).sub(1);
    const rise = vT.sub(vB.mul(hand).mul(1.1)).normalize();
    const n = N.sub(
      rise.mul(
        cos(barb.mul(Math.PI * 2))
          .mul(0.13)
          .mul(crisp),
      ),
    ).toVar();
    // Clumps of barbs tilt together, which breaks up the sheen.
    n.addAssign(rise.mul(lot.sub(0.5).mul(mix(mix(0.1, 0.16, covert), 0.05, pale))));
    n.addAssign(rise.mul(strand.sub(0.5).mul(pale).mul(0.18)));
    n.addAssign(
      vB.mul(
        rachis
          .mul(v.mul(vane.z).div(girth.add(0.001)).clamp(-1, 1))
          .mul(0.8)
          .mul(face),
      ),
    );
    return n.normalize();
  })();

  const facing = normalView.dot(positionViewDirection).abs().toVar('featherFacing');

  // Pigment.
  const paint = Fn(() => {
    const c = ink.xyz.toVar();
    const quill = covert.oneMinus();
    // Flight feathers: brown-black above with a paler inner web. Underneath, silvery brown, the inner
    // web pale as far as the next feather's edge shows through it.
    const under = mix(
      vec3(0.17, 0.148, 0.13),
      mix(vec3(0.042, 0.036, 0.032), vec3(0.125, 0.1, 0.079), fall(0.4, 0.58, v)),
      smoothstep(0.05, 0.8, u),
    );
    // A worn, paler hem along both edges tells one dark feather from the next.
    const hem = smoothstep(0.8, 0.98, v.abs())
      .mul(fall(0.9, 1, u))
      .mul(1.1)
      .add(1);
    const above = c.mul(mix(1, 1.6, smoothstep(0.1, 0.9, v))).mul(hem);
    c.assign(mix(c, mix(under, above, upper), quill));
    // The wing lining is pale only on the face it shows; its back stays dark in the gaps above.
    c.assign(mix(c, vec3(0.022, 0.024, 0.045), kind.y.mul(upper.oneMinus())));
    // Tail windows on the inner web.
    If(look.z.greaterThan(0.01), () => {
      const at = mix(float(1).sub(float(1.55).div(vane.w)), 0.44, look.w);
      const long = mix(float(0.62).div(vane.w), 0.085, look.w).mul(look.z.mul(0.5).add(0.5));
      const e = vec2(
        u.sub(at).sub(v.mul(0.02)).div(long),
        v.sub(0.42).div(mix(0.42, 0.62, look.z)),
      );
      const window = fall(0.8, 1.05, e.dot(e));
      c.assign(mix(c, vec3(0.74, 0.74, 0.7), window));
    });
    // Contour feathers: a dark downy base and a hair of shade along the rim, both faint when pale.
    // On the belly the shade reaches out to where the feather ahead ends, which sets the two apart.
    const down = smoothstep(mix(0.15, 0.5, pale), mix(0.6, 0.94, pale), u);
    c.mulAssign(mix(1, mix(mix(vec3(0.5), vec3(0.88, 0.855, 0.83), pale), 1, down), covert));
    c.mulAssign(
      mix(
        1,
        smoothstep(0.7, 1, outer)
          .mul(mix(0.22, 0.05, pale))
          .oneMinus(),
        covert,
      ),
    );
    c.mulAssign(
      lot
        .sub(0.5)
        .mul(mix(0.16, 0.04, pale))
        .add(1),
    );
    c.mulAssign(strand.sub(0.5).mul(pale).mul(0.15).add(1));
    c.mulAssign(groove.mul(0.08).mul(crisp).add(1));
    // Shaft: dark and horny above, pale below.
    const horn = mix(vec3(0.2, 0.17, 0.14), vec3(0.064, 0.058, 0.05), upper);
    c.assign(mix(c, mix(horn, c.mul(0.72), covert), rachis));
    return c;
  })().toVar('pigment');

  // Structural color: violet at a glancing angle, steel blue face on, only on the outer face.
  // On the body it is a sheen over black: strongest along the hem, and no two feathers alike.
  const sheen = smoothstep(0.35, 0.85, u).mul(hash(seed.mul(9973)).mul(0.6).add(0.4));
  const gloss = ink.w
    .mul(mix(1, sheen, covert))
    .mul(mix(upper, 1, covert))
    .toVar('gloss');
  const steel = mix(
    vec3(0.062, 0.06, 0.1),
    vec3(0.044, 0.066, 0.108),
    smoothstep(0.15, 0.8, facing),
  );
  const flash = mix(steel, vec3(0.018, 0.045, 0.062), covert.oneMinus().mul(0.7)); // greener on the quills
  material.colorNode = vec4(mix(paint, flash, gloss.mul(0.82)), 1);
  material.metalnessNode = gloss.mul(0.72);
  material.roughnessNode = mix(mix(0.62, 0.85, covert), mix(0.46, 0.56, covert), gloss).sub(
    rachis.mul(0.2),
  );
  material.specularIntensityNode = mix(0.25, 0.45, covert);

  // Overlap darkens what the neighbour covers: bases, and the web tucked under the next feather.
  const tuckedAbove = smoothstep(-0.1, 0.9, v).mul(0.42);
  const tuckedBelow = fall(-0.8, 0.1, v).mul(0.3);
  const webs = mix(tuckedBelow, tuckedAbove, upper).mul(fall(0.55, 1, u));
  const quillShade = smoothstep(0.02, 0.4, u).mul(0.35).add(0.65).mul(webs.oneMinus());
  const covertShade = mix(
    smoothstep(0.2, 0.75, u).mul(0.5).add(0.5),
    1,
    smoothstep(0.08, 0.5, paint.g).mul(0.6),
  );
  const occlusion = mix(quillShade, covertShade, covert).toVar('featherAO');
  material.aoNode = occlusion;

  // Light through the vane: one layer near the tips and edges, several near the base.
  // The inner web glows as far as the next feather's edge behind it.
  const layers = smoothstep(0.12, 0.75, u).mul(fall(0.4, 0.58, v).mul(0.8).add(0.2));
  const amber = mix(vec3(0.3, 0.225, 0.155), vec3(0.95, 0.85, 0.7), smoothstep(0.1, 0.5, paint.g));
  material.throughNode = amber
    .mul(look.y)
    .mul(mix(layers, 0.4, covert))
    .mul(rachis.mul(0.8).oneMinus());
  material.emissiveNode = material.throughNode.mul(shared.sky).mul(0.12);

  // Read the shadow map from just off the feather towards the sun, so a vane never shades itself.
  material.receivedShadowPositionNode = positionWorld.add(shared.sun.mul(mix(0.32, 0.2, covert)));
  return material;
}
