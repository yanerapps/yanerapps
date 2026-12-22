// Puts the swallow together and moves it. Every frame is solved at two instants, shutter open and
// shutter close; the GPU blends between them, so a frame can be sampled many times for free.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  CatmullRomCurve3,
  Vector3,
} from 'three/webgpu';
import {
  attribute,
  mix,
  normalGeometry,
  normalView,
  positionGeometry,
  smoothstep,
  transformNormalToView,
  vec3,
  vertexColor,
} from 'three/tsl';
import {
  EYE,
  INK,
  NOSE,
  VENT,
  plumage,
  scatterFeathers,
  skinFrame,
  tinted,
} from './swallow-anatomy.ts';
import {
  NECK,
  bendBody,
  featherGeometry,
  featherMaterial,
  punch,
  shared,
  turnBody,
} from './swallow-feather.ts';
import { courseAt, filmAt, makePose, smooth } from './swallow-flight.ts';
import { PERCH_X, SCALE, tileHeight } from './swallow-perch.ts';
import { COVERTS, QUILLS, SKIN, solve, type Extra, type Feather } from './swallow-rig.ts';

const { PI, sin, cos } = Math;

/** Triangles for a grid of (rows + 1) by (columns + 1) vertices. */
function gridIndex(rows: number, columns: number, start = 0, index: number[] = []) {
  const w = columns + 1;
  for (let i = 0; i < rows; i++)
    for (let k = 0; k < columns; k++) {
      const a = start + i * w + k;
      index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  return index;
}

function bodySkin() {
  const rows = 48;
  const columns = 32;
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const p = new Vector3();
  const n = new Vector3();
  const flow = new Vector3();
  for (let i = 0; i <= rows; i++)
    for (let k = 0; k <= columns; k++) {
      skinFrame(NOSE + (VENT - NOSE) * (i / rows), (k / columns) * 2 * PI, p, n, flow);
      const [r, g, b] = plumage(p);
      p.addScaledVector(n, -0.03);
      position.push(p.x, p.y, p.z);
      normal.push(n.x, n.y, n.z);
      color.push(r * 0.85, g * 0.85, b * 0.85);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  geometry.setIndex(gridIndex(rows, columns));
  const material = punch(new MeshStandardNodeMaterial({ roughness: 0.8, side: DoubleSide }));
  material.colorNode = vertexColor();
  material.positionNode = bendBody(positionGeometry);
  material.normalNode = transformNormalToView(turnBody(normalGeometry, positionGeometry.x));
  return new Mesh(geometry, material);
}

function contourFeathers() {
  const p = new Vector3();
  const n = new Vector3();
  const flow = new Vector3();
  const n2 = new Vector3();
  const p2 = new Vector3();
  const f2 = new Vector3();
  const across = new Vector3();
  const q = new Quaternion();
  const eye = new Vector3();
  const list = scatterFeathers().flatMap((f): (Feather & typeof f)[] => {
    skinFrame(f.x, f.a, p, n, flow);
    let length = Math.min(1.15, f.r * 4) * (0.92 + 0.16 * f.seed);
    length *= 1 + 0.55 * smooth(3.3, 4.6, -f.x); // tail coverts
    // Feathers ahead of the eye stop short of it.
    eye.set(EYE.x, EYE.y, Math.sign(p.z) * EYE.z).sub(p);
    const ahead = eye.dot(flow);
    const off = EYE.r ** 2 * 1.05 - (eye.lengthSq() - ahead * ahead);
    if (ahead > 0 && off > 0) length = Math.min(length, ahead - Math.sqrt(off));
    if (length < 0.05) return [];
    const wide = f.r * 1.12;
    // Curl and camber follow the curvature of the skin below, so the plumage reads as one surface.
    skinFrame(Math.max(VENT, f.x - length), f.a, p2, n2, f2);
    const curl = Math.max(
      -0.35,
      Math.min(0.9, -n2.dot(flow) < 0 ? Math.asin(Math.min(1, n2.dot(flow))) : -0.1),
    );
    skinFrame(f.x, f.a + 0.1, p2, n2, f2);
    const bendAcross = Math.acos(Math.min(1, n2.dot(n))) / Math.max(0.02, p2.distanceTo(p));
    // Colored by where its visible half lies.
    const [r, g, b, gloss] = plumage(
      p2.copy(p).addScaledVector(flow, length * 0.5),
      f.seed * 2 - 1,
    );
    const shade = 0.9 + 0.2 * ((f.seed * 7.13) % 1);
    return [
      {
        ...f,
        length,
        lead: wide,
        trail: wide,
        tip: 0.42,
        curl,
        camber: Math.min(0.5, bendAcross * wide * 0.5),
        bow: 0,
        ink: [r * shade, g * shade, b * shade],
        gloss,
        thin: gloss > 0.5 ? 0 : 0.2,
        spot: 0,
        wire: 0,
        covert: true,
        flex: 0,
        side: 1,
      },
    ];
  });
  const { geometry, moving } = featherGeometry(list, 4, [-1, 0, 1], false);
  const lift = new Quaternion();
  const basis = new Matrix4();
  const zAxis = new Vector3(0, 0, 1);
  const yAxis = new Vector3(0, 1, 0);
  list.forEach((f, i) => {
    skinFrame(f.x, f.a, p, n, flow);
    p.addScaledVector(n, -0.03);
    across.crossVectors(flow, n);
    q.setFromRotationMatrix(basis.makeBasis(flow, n, across));
    q.multiply(lift.setFromAxisAngle(yAxis, (f.seed - 0.5) * 0.16));
    q.multiply(lift.setFromAxisAngle(zAxis, 0.1));
    const at = [p.x, p.y, p.z, 0, q.x, q.y, q.z, q.w];
    moving.array.set(at, i * 16);
    moving.array.set(at, i * 16 + 8);
  });
  return new Mesh(geometry, featherMaterial({ body: true }));
}

function billHalf(up: boolean) {
  const rows = 10;
  const columns = 8;
  const position: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const x = 3.2 + (up ? 0.92 : 0.87) * t;
    const wide = 0.37 * (1 - t) ** 1.3 + 0.05 * (1 - t) + 0.006;
    const mouth = -0.075 + 0.055 * t - 0.05 * t * t;
    const ridge = up
      ? mouth + 0.25 * (1 - t ** 1.6) + 0.012
      : mouth - 0.12 * (1 - t) ** 0.8 - 0.006;
    for (let k = 0; k <= columns; k++) {
      const a = (k / columns) * PI;
      position.push(x, mouth + (ridge - mouth) * sin(a) ** 0.85, wide * cos(a));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(gridIndex(rows, columns));
  geometry.computeVertexNormals();
  return geometry;
}

function head() {
  const pivot = new Group();
  const inner = new Group();
  pivot.position.set(...NECK);
  inner.position.copy(pivot.position).negate();
  pivot.add(inner);
  const horn = punch(new MeshPhysicalNodeMaterial({ roughness: 0.38, side: DoubleSide }));
  horn.color = new Color(...INK.horn);
  inner.add(new Mesh(billHalf(true), horn), new Mesh(billHalf(false), horn));

  const ball = new SphereGeometry(EYE.r, 24, 16);
  const wet = punch(
    new MeshPhysicalNodeMaterial({ color: 0x080504, roughness: 0.12, specularIntensity: 0.7 }),
  );
  // A catchlight that stays in sight whichever way the head is seen; the sun's own often is not.
  const outward = transformNormalToView(vec3(0, 0, 1))
    .mul(0.75)
    .add(vec3(0, 0.42, 0.5))
    .normalize();
  wet.emissiveNode = vec3(0.42, 0.48, 0.55).mul(smoothstep(0.975, 0.993, normalView.dot(outward)));
  const lid = punch(new MeshStandardNodeMaterial({ color: 0x24262b, roughness: 0.6 }));
  const eyes: Mesh[] = [];
  for (const side of [1, -1]) {
    const eye = new Mesh(ball, wet);
    eyes.push(eye);
    eye.position.set(EYE.x, EYE.y, EYE.z * side);
    eye.rotation.y = side > 0 ? 0 : PI;
    eye.scale.z = 0.86;
    const ring = new Mesh(new TorusGeometry(EYE.r * 0.9, 0.024, 6, 32), lid);
    ring.position.set(EYE.x + 0.01, EYE.y, (EYE.z + 0.085) * side);
    ring.rotation.y = 0.2 * side;
    ring.scale.set(1.04, 0.94, 1);
    inner.add(eye, ring);
  }
  return { skull: pivot, eyes };
}

/** Legs that stand on the tile, push off and fold away. `step` places them for the bird's pose. */
function makeLegs(bird: Group) {
  const horn = punch(new MeshStandardNodeMaterial({ roughness: 0.6 }));
  horn.color = new Color(...INK.foot);
  const legs = new Group();
  const upright = new Vector3(0, 1, 0);
  const span = new Vector3();
  const link = (bone: Mesh, from: Vector3, to: Vector3) => {
    span.subVectors(to, from);
    bone.scale.y = span.length();
    bone.position.lerpVectors(from, to, 0.5);
    bone.quaternion.setFromUnitVectors(upright, span.normalize());
  };
  const pairs = [1, -1].map((side) => {
    const thigh = new Mesh(new CylinderGeometry(0.075, 0.062, 1, 9), horn);
    const shank = new Mesh(new CylinderGeometry(0.06, 0.052, 1, 9), horn);
    const foot = new Group();
    legs.add(thigh, shank, foot);
    // Toes bent over the tile's crown, three ahead and one behind, each ending in a claw.
    const x = SCALE * PERCH_X + 0.28 * side;
    const ground = tileHeight(x);
    for (const i of [-1, 0, 1, 2]) {
      const long = i === 2 ? -0.7 : i === 0 ? 1.05 : 0.85;
      const points = [0, 0.4, 0.77, 0.94, 1].map(
        (u, k) =>
          new Vector3(
            u * long,
            tileHeight(x + u * long) - ground + (k === 4 ? -0.05 : 0.09 * sin(u * PI)),
            (i === 2 ? 0 : i * 0.4) * u,
          ),
      );
      foot.add(
        new Mesh(
          new TubeGeometry(new CatmullRomCurve3(points), 9, i === 0 ? 0.052 : 0.044, 6),
          horn,
        ),
      );
    }
    const stand = new Vector3(x, ground + 0.05, 0.56 * side);
    const hip = new Vector3(-0.95, -1.42, 0.58 * side);
    const dangling = new Vector3(-2.1, -3.2, 0.5 * side);
    const stowed = new Vector3(-2.65, -1.52, 0.42 * side);
    const knee = new Vector3();
    return (grip: number, stow: number) => {
      foot.position.copy(stand).sub(bird.position).applyQuaternion(inverse);
      foot.position.lerp(dangling, 1 - grip).lerp(stowed, stow);
      swing.setFromAxisAngle(forward, -1.1 * (1 - grip) - 1.95 * stow);
      foot.quaternion.copy(inverse).slerp(swing, 1 - grip);
      foot.scale.set(1 - 0.25 * stow, 1, 1 - 0.7 * stow); // the toes close
      const reach = span.subVectors(foot.position, hip).length();
      const bend = Math.sqrt(Math.max(0, 1.12 ** 2 - reach * reach * 0.25)) * (1 - 0.7 * stow);
      span.normalize();
      knee.lerpVectors(hip, foot.position, 0.5);
      knee.x += span.y * bend;
      knee.y -= span.x * bend + 0.12 * stow;
      link(thigh, hip, knee);
      link(shank, knee, foot.position);
    };
  });
  const inverse = new Quaternion();
  const swing = new Quaternion();
  const step = (grip: number, stow: number) => {
    inverse.copy(bird.quaternion).invert();
    for (const place of pairs) place(grip, stow);
  };
  return { legs, step };
}

const attitude = new Euler(0, 0, 0, 'YZX');
const instant = () => ({
  place: new Vector3(),
  turn: new Quaternion(),
  head: new Quaternion(),
  tail: new Quaternion(),
  tuck: 0,
  grip: 0,
  stow: 1,
});
const pose = makePose();
const extra: Extra = { bank: 0, tail: 0, rudder: 0, tilt: 0, lag: 0 };
const spare = new Quaternion();
const look = new Quaternion();
const forward = new Vector3(0, 0, 1);

export function createSwallow() {
  const bird = new Group();
  const body = bodySkin();
  const down = contourFeathers();

  const shape = [-1, 0, 0.5, 1];
  const quills = featherGeometry(QUILLS, 14, shape, true);
  const coverts = featherGeometry(COVERTS, 5, [-1, 0, 1], true);
  const paint = featherMaterial();
  const quillMesh = new Mesh(quills.geometry, paint);
  const covertMesh = new Mesh(coverts.geometry, paint);

  // Wing skin, both sides in one mesh.
  const count = 2 * (SKIN.along + 1) * (SKIN.round + 1);
  const web = new BufferGeometry();
  const start = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
  const end = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
  web.setAttribute('position', start);
  web.setAttribute('later', end);
  const tint = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = ((i % (SKIN.round + 1)) / SKIN.round) * 2 - 1;
    tint.set(tinted(a > -0.2 ? INK.blue : INK.cream, 0.8), i * 3);
  }
  web.setAttribute('color', new BufferAttribute(tint, 3));
  web.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage),
  );
  web.setIndex(gridIndex(SKIN.along, SKIN.round, count / 2, gridIndex(SKIN.along, SKIN.round)));
  const hide = punch(new MeshStandardNodeMaterial({ roughness: 0.85, side: DoubleSide }));
  hide.colorNode = vertexColor();
  // Drawn a little inside the surface the coverts are seated on, so it only shows as shade between
  // them. Both wings are wound alike, so the mirrored one has its normals inside out.
  hide.positionNode = mix(positionGeometry, attribute('later', 'vec3'), shared.shutter).sub(
    normalGeometry.mul(positionGeometry.z.sign().mul(0.055)),
  );
  const webMesh = new Mesh(web, hide);

  const { skull, eyes } = head();
  const { legs, step } = makeLegs(bird);
  bird.add(body, down, quillMesh, covertMesh, webMesh, skull, legs);
  bird.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.frustumCulled = false; // vertices move in the shader
    o.castShadow = true;
    o.receiveShadow = true;
  });

  const instants: [ReturnType<typeof instant>, ReturnType<typeof instant>] = [instant(), instant()];
  /** Solves both instants. Times in seconds. */
  function solveAt(t0: number, t1: number) {
    instants.forEach((at, slot) => {
      const t = slot ? t1 : t0;
      filmAt(t, pose);
      const { bank, yaw, climb, lookYaw, lookPitch, wave, blink } = courseAt(t);
      extra.bank = bank * 0.16;
      extra.tail = -pose.pitch * 0.7 * (1 - pose.grip) + 0.03 * wave;
      extra.rudder = -bank * 0.12;
      extra.tilt = -bank * 0.35;
      extra.lag = -pose.load * 0.22;
      solve(
        pose,
        extra,
        quills.moving.array as Float32Array,
        coverts.moving.array as Float32Array,
        slot,
        (slot ? end : start).array as Float32Array,
      );
      at.turn.setFromEuler(attitude.set(bank, yaw, pose.pitch + climb));
      // The head holds still while the body rocks under it.
      spare.setFromEuler(attitude.set(bank * 0.85, yaw * 0.2, (pose.pitch + climb) * 0.9)).invert();
      look.setFromEuler(attitude.set(0, lookYaw, lookPitch));
      at.head.copy(spare).multiply(look);
      at.tail.setFromAxisAngle(forward, extra.tail * 0.8);
      at.place.set(pose.surge, pose.heave, 0);
      at.tuck = pose.tuck;
      at.grip = pose.grip;
      at.stow = pose.stow;
      for (const eye of eyes) eye.scale.y = 1 - 0.94 * blink;
    });
    quills.moving.needsUpdate = true;
    coverts.moving.needsUpdate = true;
    start.needsUpdate = true;
    end.needsUpdate = true;
    web.computeVertexNormals();
  }
  /** Moves the bird to a moment between the two instants. */
  function setShutter(s: number) {
    const [a, b] = instants;
    shared.shutter.value = s;
    bird.position.lerpVectors(a.place, b.place, s);
    bird.quaternion.slerpQuaternions(a.turn, b.turn, s);
    shared.head.value.copy(skull.quaternion.slerpQuaternions(a.head, b.head, s));
    shared.tail.value.copy(spare.slerpQuaternions(a.tail, b.tail, s));
    webMesh.visible = a.tuck < 0.02; // crumpled under the feathers of a shut wing, and in their way
    step(a.grip + (b.grip - a.grip) * s, a.stow + (b.stow - a.stow) * s);
  }
  return { bird, solveAt, setShutter };
}
