import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';

// The swallow, flown by hand. Loaded only when the visitor takes over, so the page never pays for it
// otherwise. Distances are body lengths, which the page calls metres; angles are radians.
//
// Flight is an energy budget, not aerodynamics: a dive trades height for speed, a climb spends it,
// drag bleeds it, and a wingbeat adds some. Lanes of wind blow along +x. Flown with the wind, one
// carries the bird (speed and lift, no flapping needed); flown against, it holds the bird back.

const SPACING = 70; // between neighbouring lanes, across the wind
const RADIUS = 7; // of a lane
const CRUISE = 12;
const BANK = 0.7; // the steepest turn, radians of roll

/** The centre of lane `i` where it crosses `x`, and how strongly it blows there (lanes come in stretches). */
export function lane(i: number, x: number) {
  return {
    y: 7 * Math.sin(x * 0.011 + i * 1.7) + 9 * Math.sin(i * 4.1),
    z: (i + 0.5) * SPACING + 16 * Math.sin(x * 0.017 + i * 2.4),
    blow: smooth(-0.15, 0.35, Math.sin(x * 0.006 + i * 1.9)),
  };
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The lane nearest a point, as an index, and the wind's strength at the point, 0 to 1. */
export function windAt(x: number, y: number, z: number) {
  const near = Math.round(z / SPACING - 0.5);
  let strength = 0;
  for (let i = near - 1; i <= near + 1; i++) {
    const c = lane(i, x);
    const reach = Math.hypot(y - c.y, z - c.z);
    strength = Math.max(strength, c.blow * (1 - smooth(0.45 * RADIUS, RADIUS, reach)));
  }
  return { near, strength };
}

export interface Flight {
  x: number;
  y: number;
  z: number;
  yaw: number; // heading about +y: 0 flies along +x, positive turns toward -z (left)
  pitch: number; // positive climbs
  roll: number; // positive banks right
  speed: number;
  wind: number; // strength of the lane the bird is in
}
export interface Controls {
  turn: number; // -1 left to 1 right
  climb: number; // -1 dive to 1 climb
  flap: boolean; // a wingbeat is pushing right now
}
/** Advances the flight by `dt` seconds. */
export function fly(f: Flight, c: Controls, dt: number) {
  const ease = (rate: number) => 1 - Math.exp(-dt * rate);
  // Too slow to hold the air: the nose drops whatever the hand asks.
  const climb = f.speed < 5 ? Math.min(c.climb, -0.4) : c.climb;
  f.roll += (c.turn * BANK - f.roll) * ease(4);
  f.pitch += (climb * 0.6 - f.pitch) * ease(3);
  f.yaw -= (f.roll / BANK) * 1.5 * dt;
  const hx = Math.cos(f.yaw) * Math.cos(f.pitch),
    hy = Math.sin(f.pitch),
    hz = -Math.sin(f.yaw) * Math.cos(f.pitch);
  f.wind = windAt(f.x, f.y, f.z).strength;
  f.speed +=
    (-9 * hy - 0.022 * f.speed * f.speed + (c.flap ? 7 : 0) + 5 * f.wind * Math.cos(f.yaw)) * dt;
  f.speed = Math.min(26, Math.max(3, f.speed));
  // A glide sinks; a wingbeat or a lane of wind holds the bird up, and a strong lane lifts it.
  const sink = c.flap ? 0 : 0.9 * (1 - 1.3 * f.wind);
  f.x += hx * f.speed * dt;
  f.y += (hy * f.speed - sink) * dt;
  f.z += hz * f.speed * dt;
  // Soft floor over the cloud deck and a soft ceiling under the cirrus: the air pushes back.
  f.y += (4 * smooth(-22, -34, f.y) - 4 * smooth(55, 70, f.y)) * dt;
}

// Streaks that show the lanes: thin ribbons carried along +x, drawn only near the bird.
const WINDOW = 170; // metres of each lane shown, centred on the bird
const vertexShader = /* glsl */ `
attribute vec4 streak; // lane offset from the nearest, place along the window, and two offsets across
uniform vec3 at;
uniform float near, time, shown;
varying float vAlpha, vAcross;
float blow(float i,float x){ return smoothstep(-.15,.35,sin(x*.006+i*1.9)); }
vec3 centre(float i,float x){
  return vec3(x,7.*sin(x*.011+i*1.7)+9.*sin(i*4.1),(i+.5)*${SPACING}.+16.*sin(x*.017+i*2.4));
}
void main(){
  float i=near+streak.x, w=${WINDOW}.;
  float x=at.x+mod(streak.y*w+time*22.-at.x+.5*w,w)-.5*w;
  vec3 off=vec3(0.,streak.zw*${RADIUS}.*.62);
  vec4 a=viewMatrix*vec4(centre(i,x)+off-at,1.);
  vec4 b=viewMatrix*vec4(centre(i,x+5.)+off-at,1.);
  // A ribbon between the two ends, turned to face the lens, never thinner than a pixel or so.
  vec2 along=normalize(b.xy/-b.z-a.xy/-a.z+1e-6);
  vec4 p=mix(a,b,position.x*.5+.5);
  p.xy+=vec2(-along.y,along.x)*position.y*(.03-.0016*p.z);
  gl_Position=projectionMatrix*p;
  float ends=1.-abs(x-at.x)/(.5*w);
  vAlpha=shown*blow(i,x)*smoothstep(0.,.25,ends)*(.35+.4*fract(streak.y*7.3));
  vAcross=position.y;
}
`;
const fragmentShader = /* glsl */ `
uniform vec3 tint;
varying float vAlpha, vAcross;
void main(){
  gl_FragColor=vec4(tint,vAlpha*(1.-vAcross*vAcross));
  #include <colorspace_fragment>
}
`;

export function makeGame() {
  const quad = new PlaneGeometry(2, 2);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(quad.getIndex());
  geometry.setAttribute('position', quad.getAttribute('position'));
  const streaks: number[] = [];
  for (let k = -1; k <= 1; k++)
    for (let n = 0; n < 46; n++) {
      const angle = n * 2.399,
        reach = Math.sqrt((n + 0.5) / 46);
      streaks.push(k, (n * 0.618 + k * 0.37) % 1, reach * Math.cos(angle), reach * Math.sin(angle));
    }
  geometry.setAttribute('streak', new InstancedBufferAttribute(new Float32Array(streaks), 4));
  geometry.instanceCount = streaks.length / 4;
  const uniforms = {
    at: { value: new Vector3() },
    near: { value: 0 },
    time: { value: 0 },
    shown: { value: 0 },
    tint: { value: new Vector3(1, 1, 1) },
  };
  const wind = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    }),
  );
  wind.frustumCulled = false;

  const flight: Flight = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: CRUISE, wind: 0 };
  // The wingbeat, in the terms swallow-model's pose() takes: a bout of `count` beats, then a glide.
  const wing = { beat: -1, count: 0, glide: 0 };
  let clock = 0,
    glided = 0, // metres since the last wingbeat
    best = 0;
  return {
    /** Add to the scene. */
    wind,
    flight,
    wing,
    /** Metres glided since the last wingbeat, and the longest such glide. */
    get glided() {
      return glided;
    },
    get best() {
      return best;
    },
    /** Takes over from the tracking shot at `from`, level and at cruising speed along +x. */
    start(from: Vector3) {
      Object.assign(flight, { x: from.x, y: from.y, z: from.z, yaw: 0, pitch: 0, roll: 0 });
      flight.speed = CRUISE;
      Object.assign(wing, { beat: -1, count: 0, glide: 1 });
      glided = 0;
    },
    /**
     * One frame. `beatSeconds` is the length of a wingbeat; `shown` fades the streaks in and out;
     * `dusk` is 0 by day and 1 at dusk.
     */
    step(
      turn: number,
      climb: number,
      flap: boolean,
      beatSeconds: number,
      dt: number,
      shown: number,
      dusk: number,
    ) {
      // A press starts a bout, or keeps it going; letting go finishes the stroke in hand.
      const beating = wing.beat >= 0 && wing.beat < wing.count;
      if (flap) {
        if (!beating) wing.beat = 0;
        wing.count = Infinity;
      } else if (beating && wing.count === Infinity) wing.count = Math.floor(wing.beat) + 1;
      const pushing = wing.beat >= 0 && wing.beat < wing.count;
      if (pushing) wing.beat += dt / beatSeconds;
      wing.glide = pushing ? 0 : wing.glide + dt;
      const x = flight.x,
        z = flight.z;
      fly(flight, { turn, climb, flap: pushing }, dt);
      glided = pushing ? 0 : glided + Math.hypot(flight.x - x, flight.z - z);
      best = Math.max(best, glided);
      clock += dt;
      uniforms.at.value.set(flight.x, flight.y, flight.z);
      uniforms.near.value = windAt(flight.x, flight.y, flight.z).near;
      uniforms.time.value = clock;
      uniforms.shown.value = shown;
      uniforms.tint.value.setScalar(1 - 0.12 * dusk);
      wind.visible = shown > 0;
    },
  };
}
