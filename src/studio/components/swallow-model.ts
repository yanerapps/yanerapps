import {
  Bone,
  CylinderGeometry,
  Quaternion,
  MathUtils,
  CatmullRomCurve3,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import {
  loft,
  tailGeometry,
  tuftGeometry,
  wingGeometry,
  HAND,
  ROOT,
  WRIST,
} from './swallow-geometry.ts';
import { plumage } from './swallow-plumage.ts';

import { PERCH_X, tileHeight } from './swallow-eaves.ts';
import { type Departure, FIRST_STROKE } from './swallow-flight.ts';
const { smoothstep, lerp } = MathUtils;

// Everything that shapes the wingbeat, in one place. The dev-only panel in swallow-debug.ts edits
// these live; the values here are the shipped ones. Angles are radians, lags are in beats.
export const WING = {
  beat: 0.266, // seconds per wingbeat; a real swallow is ~2x faster, too quick to read
  downstroke: 0.36, // share of each beat spent on the power stroke: a quick beat down, a slower recovery
  hold: 0.2, // share of each beat the arm waits at the top while the hand and tip catch up and spread
  flap: 0.63, // up-and-down amplitude at the shoulder
  dihedral: 0.1, // wings raised this much in the glide
  linger: 0.5, // the last stroke of a bout waits at the bottom before rising into the glide; 0 to 1
  overshoot: 0.22, // the wings rise this far past the glide's dihedral as a bout ends
  settle: 0.45, // and sink back to it with this time constant, in seconds
  lead: 0.4, // the back-sweep runs a little ahead of the up-and-down, peaking at the bottom of the stroke
  sweepRoot: 0.3, // back-sweep through the power stroke, per section
  sweepMid: 0.12,
  sweepTip: 0.045,
  reachRoot: 0.08, // forward reach past the resting line on the way up, per section; the tip leads
  reachMid: 0.1,
  reachTip: 0.08,
  reachPeak: 1.9, // where the reach peaks, in half-strokes: 1 = bottom, 1.5 = level, 2 = top
  lagMid: 0.05, // the hand trails the arm by this many beats
  lagTip: 0.128, // the tip trails the arm by this many beats
  whipMid: 0.55, // how much of the flap each section's up-and-down lags the one before by
  whipTip: 0.52,
  fold: 0.335, // a shallow hand fold on the recovery
  foldSweep: 0.14, // and a touch back
  splay: 0.14, // the primaries fan apart by this much at the outermost feather through the power stroke
  tuck: 0.28, // how far the whole wing folds toward its perched shape in mid-recovery; 0 leaves it spread
  twistRoot: 0.04, // leading edge pitched down through the power stroke, per section
  twistMid: 0.155,
  twistTip: 0.12,
  glideSweep: 1, // scales the resting sweep of the three sections
  feet: true, // show the feet tucked under the belly
  bob: 0.015, // body thrown up by each power stroke
  sink: 0.03, // in a glide the body settles this far, in body lengths, and the next bout lifts it back
  nod: 0.07, // the head lowers by this much while gliding
  fan: 0.14, // and the tail spreads this much wider
  pitch: 0.03, // and nosed up
  always: false, // flap continuously instead of alternating with glides
  freeze: false, // hold the wing at `phase` of a beat
  phase: 0.3,
  wedgeReach: 0.49, // covert wedge: how far out along the leading edge it reaches
  wedgeRoot: 0.61, // and the chord fraction it leaves uncovered at the root
  fluff: 2, // how far the feather tips along the back and the underside stand out of the outline; 0 removes them
  unify: false, // one feather size curve and one set of edge, relief and grain rules; false paints each part its old way
  relief: 0, // how far the feathers stand out of the surface under the light; 0 paints them flat
  rootOffsetX: 0, // live offsets for the distributed flight-feather attachment line
  rootOffsetZ: 0,
};
/**
 * Stroke angle for a beat position: 0 at the top, π at the bottom. The downstroke takes
 * WING.downstroke of the cycle, the recovery follows, and WING.hold of it is spent back at the top.
 */
function phase(beat: number) {
  const d = WING.downstroke;
  const up = Math.max(0.05, 1 - d - WING.hold);
  const c = beat - Math.floor(beat);
  return c < d ? (Math.PI * c) / d : Math.PI + Math.PI * Math.min(1, (c - d) / up);
}

function face(bird: Group) {
  const gaze = new Group();
  gaze.position.set(0.265, 0.047, 0);
  bird.add(gaze);
  const skull = new Group();
  skull.position.copy(gaze.position).negate();
  gaze.add(skull);
  const eyes: Group[] = [];
  const horn = new MeshPhongMaterial({ color: 0x1a1b26, specular: 0x44434a, shininess: 28 });
  const jaw = new MeshPhongMaterial({ color: 0x393039 });
  skull.add(new Mesh(loft('bill'), horn), new Mesh(loft('jaw'), jaw));
  const sphere = new SphereGeometry(1, 24, 16);
  const rim = new MeshPhongMaterial({ color: 0x463633, specular: 0x654632, shininess: 18 });
  const black = new MeshPhongMaterial({ color: 0x04040a, specular: 0x778595, shininess: 94 });
  const sparkle = new MeshBasicMaterial({ color: 0xfff8e7 });
  for (const side of [1, -1]) {
    const eye = new Group();
    eye.position.set(0.402, 0.06, 0.086 * side);
    eye.rotation.y = side * 0.34;
    eye.scale.z = side;
    const socket = new Mesh(sphere, rim);
    socket.scale.set(0.0225, 0.021, 0.0105);
    const pupil = new Mesh(sphere, black);
    pupil.scale.set(0.019, 0.018, 0.012);
    pupil.position.z = 0.0035;
    const glint = new Mesh(sphere, sparkle);
    glint.position.set(0.005, 0.007, 0.0138);
    glint.scale.setScalar(0.0034);
    const nostril = new Mesh(sphere, black);
    nostril.position.set(0.484, 0.063, 0.022 * side);
    nostril.scale.set(0.008, 0.002, 0.004);
    eye.add(socket, pupil, glint);
    skull.add(eye, nostril);
    eyes.push(eye);
  }
  return { gaze, eyes };
}

// The feet are locked to the crown while the hip moves. Solve the hock
// from two segment lengths and release the grip only after push-off.
function legs(bird: Group) {
  const feet = new Group();
  bird.add(feet);
  const horn = new MeshPhongMaterial({ color: 0x372729, specular: 0x514143, shininess: 20 });
  const bone = new CylinderGeometry(0.006, 0.008, 1, 8);
  const up = new Vector3(0, 1, 0);
  const axis = new Vector3();
  function link(segment: Mesh, start: Vector3, end: Vector3) {
    segment.position.lerpVectors(start, end, 0.5);
    axis.subVectors(end, start);
    segment.scale.y = axis.length() + 0.004;
    segment.quaternion.setFromUnitVectors(up, axis.normalize());
  }
  const pairs = [-1, 1].map((side) => {
    const shin = new Mesh(bone, horn),
      shank = new Mesh(bone, horn),
      foot = new Group();
    foot.name = 'foot-' + side;
    feet.add(shin, shank, foot);
    const x = PERCH_X - 0.023 * side;
    const toeY = tileHeight(x);
    const target = new Vector3(x, toeY + 0.004, 0.048 * side);
    for (const i of [-1, 0, 1, 2]) {
      const length = i === 2 ? -0.055 : i === 0 ? 0.078 : 0.063;
      const splay = i === 2 ? 0 : i * 0.032;
      const points = [0, 0.4, 0.77, 0.96, 1].map((u, k) => {
        const px = u * length;
        return new Vector3(
          px,
          tileHeight(x + px) - toeY + (k === 4 ? -0.004 : 0.006 * Math.sin(u * Math.PI)),
          splay * u,
        );
      });
      foot.add(
        new Mesh(
          new TubeGeometry(new CatmullRomCurve3(points), 9, i === 0 ? 0.0048 : 0.0037, 6),
          horn,
        ),
      );
    }
    const hip = new Vector3(-0.076, -0.119, side * 0.049);
    const folded = new Vector3(-0.196, -0.124, side * 0.046);
    const knee = new Vector3(),
      direction = new Vector3();
    return (grip: number, tuck: number) => {
      foot.position.copy(target).sub(bird.position).applyQuaternion(inverse);
      foot.position.lerp(trailing.set(-0.19, -0.286, side * 0.046), 1 - grip).lerp(folded, tuck);
      rotation.setFromAxisAngle(sideAxis, -1.08 * (1 - grip) - 1.77 * tuck);
      foot.quaternion.copy(inverse).slerp(rotation, 1 - grip);
      direction.subVectors(foot.position, hip);
      const bend =
        Math.sqrt(Math.max(0, 0.102 ** 2 - direction.lengthSq() * 0.25)) * (1 - 0.79 * tuck);
      knee.lerpVectors(hip, foot.position, 0.5);
      direction.normalize();
      knee.x += direction.y * bend;
      knee.y -= direction.x * bend;
      knee.y -= 0.028 * tuck;
      link(shin, hip, knee);
      link(shank, knee, foot.position);
    };
  });
  const inverse = new Quaternion(),
    rotation = new Quaternion(),
    trailing = new Vector3(),
    sideAxis = new Vector3(0, 0, 1);
  return (grip: number, tuck: number) => {
    feet.visible = WING.feet;
    inverse.copy(bird.quaternion).invert();
    for (const step of pairs) step(grip, tuck);
  };
}

export function buildSwallow(lightDirection: { value: Vector3 }) {
  const bird = new Group();
  bird.rotation.order = 'YZX';
  const paint = plumage(lightDirection);
  const body = new Mesh(loft('body'), paint.body);
  const tufts = new Mesh(tuftGeometry(), paint.tufts);
  const setFeet = legs(bird);
  bird.add(body, tufts);
  const { gaze, eyes } = face(bird);
  const tail = new Group();
  tail.position.set(-0.31, 0.015, 0);
  bird.add(tail);
  const fan = tailGeometry();
  let vanes = wingGeometry(WING);
  let offsetX = WING.rootOffsetX,
    offsetZ = WING.rootOffsetZ;
  const wings = [1, -1].map((side) => {
    const half = new Mesh(fan, paint.feathers);
    half.scale.z = side;
    tail.add(half);
    const root = new Group();
    root.position.set(ROOT[0], ROOT[1], ROOT[2] * side);
    root.scale.z = side;

    const mesh = new SkinnedMesh(vanes, paint.feathers);
    mesh.frustumCulled = false;
    const anchor = new Bone(),
      shoulder = new Bone(),
      sweeper = new Bone(),
      wrist = new Bone(),
      outer = new Bone();
    wrist.position.set(0.04, 0.037, WRIST);
    outer.position.set(-0.1, -0.04, HAND - WRIST);
    anchor.add(shoulder);
    shoulder.add(sweeper);
    sweeper.add(wrist);
    wrist.add(outer);
    mesh.add(anchor);
    mesh.bind(new Skeleton([anchor, sweeper, wrist, outer]));
    root.add(mesh);
    bird.add(root);
    return { side, mesh, shoulder, sweeper, wrist, outer };
  });

  function update(css: (key: string) => string) {
    paint.update(css, WING);
    tufts.visible = WING.fluff > 0;
    if (offsetX === WING.rootOffsetX && offsetZ === WING.rootOffsetZ) return;
    vanes.dispose();
    vanes = wingGeometry(WING);
    for (const wing of wings) {
      wing.mesh.geometry = vanes;
      wing.mesh.updateMorphTargets();
    }
    offsetX = WING.rootOffsetX;
    offsetZ = WING.rootOffsetZ;
  }
  // From the perch the arm lifts first and the wrist unfurls last.
  // Once airborne, each joint trails its parent through the recovery.
  function pose(
    beat: number,
    gust: number,
    t: number,
    beats: number,
    glide: number,
    shot: Departure,
  ) {
    const { open, clear, retract, crouch, push, track, seconds } = shot;
    paint.closed.value = 1 - open;
    const W = WING;
    const launch = t < FIRST_STROKE + W.beat;
    const total = W.always || W.freeze ? Infinity : beats;
    const active = beat >= 0 && beat < total;
    // Entering the glide: the recovery of the last stroke starts late, so the wings hang at the bottom.
    const last = beat - (total - 1);
    if (W.linger && active && last > W.downstroke) {
      const rest = 1 - W.downstroke;
      beat = total - rest + rest * ((last - W.downstroke) / rest) ** (1 + 3 * W.linger);
    }
    // Then they swing up past the glide's dihedral and sink back to it.
    const swung =
      W.overshoot *
      (active ? 1 - smoothstep(total - beat, 0, 0.74) : 1) *
      Math.exp(-glide / W.settle);
    const env = active
      ? Math.min(launch ? 1 : smoothstep(beat, 0, 0.58), smoothstep(total - beat, 0, 0.74))
      : 0;
    const arm = active ? phase(beat) : 0;
    const hand = active ? phase(beat - W.lagMid) : 0;
    const tip = active ? phase(beat - W.lagTip) : 0;
    const down = env * Math.sin(arm);
    const fold = env * Math.max(0, -Math.sin(hand)) ** 2;
    // The arm draws in before the hand does, so the tuck follows the arm's phase.
    const tuck = W.tuck * env * Math.max(0, -Math.sin(arm)) ** 2;
    // Spread widest early in the downstroke, gathered again by the middle of the recovery.
    paint.splay.value = W.splay * env * open * (0.5 + 0.5 * Math.cos(tip - 1));
    const sweep = (p: number) => 0.5 * (1 - Math.cos(p + W.lead));
    const reach = (p: number) => Math.max(0, -Math.sin(p + (1.5 - W.reachPeak) * Math.PI)) ** 2;
    const bank = track * (0.115 * Math.sin(seconds * 1.29) + gust * 0.145 * Math.sin(t * 4.2));
    const amplitude = W.flap + 0.14 * (1 - track);
    const lift =
      open * (W.dihedral + amplitude * env * Math.cos(arm) + swung) +
      // Raise the wings into a shallow V when gliding in profile.
      clear * lerp(0.292, 0.112, env) +
      0.055 * track * Math.sin(seconds * 2.35);
    paint.raise.value = Math.max(0, lift);
    for (const w of wings) {
      const asymmetry = bank * w.side;
      if (w.mesh.morphTargetInfluences)
        w.mesh.morphTargetInfluences[0] = Math.min(1, 1 - open + open * tuck);
      w.shoulder.rotation.x = -lift - asymmetry * 0.22;
      w.shoulder.rotation.z = -W.twistRoot * down * open;
      w.sweeper.rotation.y =
        -(0.04 * W.glideSweep + env * (W.sweepRoot * sweep(arm) - W.reachRoot * reach(arm))) * open;
      w.wrist.rotation.x =
        open *
          (0.064 + W.fold * fold - W.whipMid * amplitude * env * (Math.cos(hand) - Math.cos(arm))) +
        0.17 * open * (1 - open);
      w.wrist.rotation.y =
        -(
          0.08 * W.glideSweep +
          env * (W.sweepMid * sweep(arm) - W.reachMid * reach(arm)) +
          W.foldSweep * fold +
          asymmetry * 0.15
        ) * open;
      w.wrist.rotation.z = -W.twistMid * env * Math.sin(hand) * open;
      w.outer.rotation.x =
        open *
        (0.04 + 0.13 * fold - W.whipTip * amplitude * env * (Math.cos(tip) - Math.cos(hand)));
      w.outer.rotation.y =
        -(0.03 * W.glideSweep + env * (W.sweepTip * sweep(hand) - W.reachTip * reach(hand))) * open;
      w.outer.rotation.z = -W.twistTip * env * Math.sin(tip) * open;
    }
    const breathing = Math.sin(t * 4.35);
    const look = smoothstep(t, 0.46, 0.69) - smoothstep(t, 1.38, 1.69);
    const brace = smoothstep(t, 2.04, 2.31) - smoothstep(t, 2.77, 3.04);
    const pitch = lerp(
      0.317 + 0.009 * breathing - 0.154 * crouch + 0.082 * push,
      0.108 + 0.052 * env + W.pitch * down,
      clear,
    );
    const dip = (1 - clear) * (0.005 * breathing - 0.063 * crouch + 0.025 * push);
    // How settled the glide is: it eases in after a bout, and the first two beats of the next undo it.
    const eased = track * (active ? 1 - smoothstep(beat, 0, 2) : 1 - Math.exp(-glide / 0.5));
    const bob = -W.bob * env * Math.cos(arm - 0.42) * clear;
    bird.rotation.set(-0.066 * track + bank, 0.06 * bank, pitch);
    bird.position.set(0.035 * crouch + 0.055 * push * (1 - clear), dip + bob - W.sink * eased, 0);
    setFeet(1 - smoothstep(seconds, 0, 0.15), retract);
    // A small saccade, a blink and a look down the eave precede launch.
    gaze.rotation.set(
      -bank * 0.58,
      lerp(-0.048 - 0.338 * look + 0.16 * brace, -0.19 * bank, clear),
      lerp(
        -pitch + 0.07 + 0.076 * look - 0.105 * brace + 0.19 * push,
        -0.051 - 0.025 * down - W.nod * eased,
        clear,
      ),
      'YZX',
    );
    gaze.updateMatrix();
    paint.gaze.setFromMatrix4(gaze.matrix);
    const blink = Math.max(0, 1 - Math.abs(t - 0.74) / 0.065, 1 - Math.abs(t - 2.18) / 0.059);
    for (const eye of eyes) eye.scale.y = 1 - 0.96 * blink;
    tail.scale.z =
      lerp(0.31, 1.04 - 0.18 * env + 0.1 * Math.sin(seconds * 1.5) + 0.14 * gust, open) +
      0.29 * open * (1 - track) +
      W.fan * eased;
    paint.tailBend.set(t * 8.2, 0.009 + open * (0.027 + 0.047 * gust + 0.03 * env));
    tail.rotation.set(
      -bank * 0.7,
      0.03 * Math.sin(1.7 * t) * open,
      lerp(
        0.026 - 0.012 * breathing + 0.029 * crouch,
        -0.05 * down + 0.03 * Math.sin(seconds * 2.3),
        clear,
      ),
    );
  }
  return { bird, body, wings, tail, pose, update };
}
