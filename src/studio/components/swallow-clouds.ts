import {
  Camera,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  PlaneGeometry,
  ShaderMaterial,
  WebGLRenderTarget,
  type WebGLRenderer,
  Vector3,
} from 'three';

// Clouds are objects in the bird's world, at real depths, shot by the same camera. Parallax, the
// lens pull-back and the pointer lean then come from the projection instead of per-layer offsets.
// Each layer is a field of clouds all round the bird, so the camera can turn to any side. The bird
// flies along +x and the camera travels with it: every cloud streams toward -x and comes round again
// one field length later, fading with distance so it never appears or vanishes in view. `depth` is the
// distance, in body lengths, at which a layer's clouds sit in the frame as described below; nearer ones
// pass under or over it.
interface Layer {
  depth: number;
  count: number; // clouds in view at once, looking square across the flight path
  y: [number, number]; // anchor height, as a fraction of depth (the frame spans about ±0.26)
  width: [number, number]; // cloud width, as a fraction of depth
  rise: number; // height of the heap, as a fraction of its width
  puffs: [number, number];
  alpha: number;
  haze: number; // aerial perspective: how far the layer fades into the sky colour
  kind: 'heap' | 'veil' | 'streak';
}
const LAYERS: Layer[] = [
  {
    depth: 1500,
    count: 12,
    y: [0.02, 0.2],
    width: [0.1, 0.2],
    rise: 0,
    puffs: [4, 6],
    alpha: 0.42,
    haze: 0.1,
    kind: 'streak',
  },
  {
    depth: 1100,
    count: 18,
    y: [-0.32, -0.29],
    width: [0.3, 0.42],
    rise: 0,
    puffs: [2, 3],
    alpha: 0.9,
    haze: 0.4,
    kind: 'veil',
  },
  {
    depth: 1100,
    count: 20,
    y: [-0.29, -0.24],
    width: [0.09, 0.18],
    rise: 0.4,
    puffs: [8, 12],
    alpha: 0.95,
    haze: 0.32,
    kind: 'heap',
  },
  {
    depth: 400,
    count: 7,
    y: [-0.37, -0.28],
    width: [0.3, 0.52],
    rise: 0.5,
    puffs: [20, 28],
    alpha: 1,
    haze: 0.08,
    kind: 'heap',
  },
  {
    depth: 150,
    count: 5,
    y: [-0.36, -0.27],
    width: [0.14, 0.26],
    rise: 0.38,
    puffs: [9, 13],
    alpha: 0.92,
    haze: 0,
    kind: 'heap',
  },
  {
    depth: 40,
    count: 3,
    y: [-0.24, 0.1],
    width: [0.5, 0.8],
    rise: 0,
    puffs: [2, 3],
    alpha: 0.18,
    haze: 0,
    kind: 'veil',
  },
];
/** Cruising speed in body lengths a second (the push-off ends at 4.29), and the seconds over which it is reached. */
const CRUISE = 12;
const RAMP = [1.2, 5] as const;
/** Side of each layer's square field, in depths: clouds fade out by 1.45 depths, inside its half. */
const FIELD = 3;
/** Clouds in the whole field for each one a layer shows in view. */
const SPREAD = 5;

// Four sprites, baked once on the GPU. Red holds the light from above, alpha the density.
const bakeShader = /* glsl */ `
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 a=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
}
float fbm(vec2 p){
  float sum=0., gain=.5;
  for(int i=0;i<5;i++){ sum+=gain*noise(p); p=p*2.03+17.; gain*=.5; }
  return sum;
}
float density(vec2 uv,float id){
  float r=length(uv*vec2(1.,1.08));
  if(id<1.5){
    // Cumulus lump: solid core, cauliflower rim, flatter underneath.
    float f=1.-r+(fbm(uv*2.3+id*31.)-.5)*.6+(fbm(uv*6.5+id*7.)-.5)*.2-.4-.35*smoothstep(-.1,-.8,uv.y);
    return smoothstep(0.,.2,f);
  }
  if(id<2.5){
    float soft=smoothstep(0.,1.,1.-r);
    return soft*soft*(.55+.45*fbm(uv*1.7+5.));
  }
  // Cirrus: fibres combed along x, fading at both ends.
  float fibre=fbm(vec2(uv.x*1.1,uv.y*13.)+9.);
  return smoothstep(.46,.72,fibre)*smoothstep(1.,.2,r)*(1.-uv.y*uv.y);
}
void main(){
  vec2 cell=gl_FragCoord.xy/512.;
  vec2 tile=floor(cell), uv=fract(cell)*2.-1.;
  float id=tile.x+2.*tile.y;
  float d=density(uv,id);
  // Mostly lit; only the undersides and the folds between lumps fall into shade.
  float above=density(uv+vec2(0.,.22),id);
  gl_FragColor=vec4(clamp(.72+1.6*(d-above),0.,1.),0.,0.,d);
}
`;
const vertexShader = /* glsl */ `
attribute vec3 anchor;
attribute vec4 puff;
attribute vec4 look;
attribute vec3 form;
uniform vec3 travel;
uniform float titled;
varying vec2 vUV;
varying vec4 vLook;
varying float vHeight, vEdge;
void main(){
  float depth=form.z, span=depth*${FIELD.toFixed(1)};
  vec3 p=vec3(mod(anchor.xz-travel.xz+.5*span,span)-.5*span,anchor.y-travel.y).xzy;
  vec4 mv=viewMatrix*vec4(p,1.);
  // The whole cloud faces the lens, lumps and all, so it reads the same from every side.
  vec2 q=position.xy*vec2(form.x,1.);
  float c=cos(form.y), s=sin(form.y);
  mv.xy+=puff.xy+mat2(c,s,-s,c)*q*puff.w;
  gl_Position=projectionMatrix*mv;
  vUV=uv;
  vLook=look;
  vHeight=titled*gl_Position.y/gl_Position.w;
  vEdge=1.-smoothstep(1.12,1.45,length(p.xz)/depth);
}
`;
const fragmentShader = /* glsl */ `
uniform sampler2D atlas;
uniform float dusk, fade;
varying vec2 vUV;
varying vec4 vLook;
varying float vHeight, vEdge;
void main(){
  vec2 tile=vec2(mod(vLook.x,2.),floor(vLook.x*.5));
  vec4 s=texture2D(atlas,(tile+vUV)*.5);
  // Thin toward the title, where the page's haze keeps the type legible, and into the distance.
  float a=fade*s.a*vLook.y*(1.-.9*smoothstep(.15,.95,vHeight))*vEdge;
  if(a<.003) discard;
  float lit=clamp(s.r+vLook.w,0.,1.);
  vec3 c=mix(vec3(.45,.56,.82),vec3(1.,.985,.96),lit);
  c=mix(c,vec3(.5,.67,.92),vLook.z);
  c*=mix(vec3(1.),vec3(.2,.25,.4),dusk);
  // Encoded here, not by the renderer: the clouds blend in their own buffer exactly as they would on the page.
  gl_FragColor=sRGBTransferOETF(vec4(c,a));
}
`;

// A small seeded generator: the same sky on every visit, and on the poster.
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeClouds(renderer: WebGLRenderer) {
  const atlas = new WebGLRenderTarget(1024, 1024, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  const bake = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: bakeShader,
    }),
  );
  renderer.setRenderTarget(atlas);
  renderer.render(bake, new Camera());
  renderer.setRenderTarget(null);
  bake.geometry.dispose();
  bake.material.dispose();

  const random = seeded(11);
  const between = ([a, b]: [number, number]) => a + (b - a) * random();
  const anchor: number[] = [],
    puff: number[] = [],
    look: number[] = [],
    form: number[] = [];
  // One entry per cloud: where it is, the side of its layer's field, and its run of sprites.
  const heaps: { x: number; y: number; z: number; span: number; first: number; sprites: number }[] =
    [];
  for (const layer of LAYERS) {
    const { depth, kind } = layer;
    // The thin veils that pass close by keep clear of the bird's own track.
    const clear = layer.depth < 100 ? 0.6 : 0;
    for (let i = 0; i < layer.count * SPREAD; i++) {
      const x = ((i + random()) / (layer.count * SPREAD)) * depth * FIELD;
      const z = (random() < 0.5 ? -1 : 1) * depth * (clear + (FIELD / 2 - clear) * random());
      const y = between(layer.y) * depth;
      const width = between(layer.width) * depth;
      const tall = width * layer.rise * (0.6 + 0.8 * random());
      const tilt = -0.32 + 0.16 * (random() - 0.5);
      const parts: number[][] = [];
      // A soft bright core fills the heap, so sky never shows between its lumps.
      if (kind === 'heap') parts.push([0, tall * 0.2, width * 0.34, 2, 0.16, 1.5, 0]);
      for (let n = Math.round(between(layer.puffs)); n > 0; n--) {
        if (kind === 'heap') {
          const px = (random() - 0.5) * width * 0.86;
          const py = random() ** 1.5 * tall * (1 - ((2 * px) / width) ** 2) ** 0.7;
          const size = width * (0.2 + 0.14 * random()) * (1 - (0.4 * py) / (tall || 1));
          parts.push([
            px,
            py,
            size,
            Math.floor(random() * 2),
            (py / (tall || 1) - 0.45) * 0.5,
            1,
            0,
          ]);
        } else if (kind === 'veil') {
          parts.push([
            (random() - 0.5) * width * 0.6,
            (random() - 0.5) * width * 0.1,
            width * 0.5,
            2,
            0.1,
            1.6,
            0,
          ]);
        } else {
          const along = (random() - 0.5) * width;
          parts.push([
            along * Math.cos(tilt),
            along * Math.sin(tilt) + (random() - 0.5) * width * 0.1,
            width * 0.2,
            3,
            0.5,
            3.4,
            tilt + 0.2 * (random() - 0.5),
          ]);
        }
      }
      // Base first, so the lit tops overlap the shaded lumps below them.
      parts.sort((a, b) => (a[1] as number) - (b[1] as number));
      heaps.push({ x, y, z, span: depth * FIELD, first: anchor.length / 3, sprites: parts.length });
      for (const [px, py, size, tile, bias, stretch, turn] of parts as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ][]) {
        anchor.push(x, y, z);
        puff.push(px, py, 0, size);
        look.push(tile, layer.alpha, layer.haze, bias);
        form.push(stretch, turn, depth);
      }
    }
  }
  const quad = new PlaneGeometry(2, 2);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(quad.getIndex());
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  const count = anchor.length / 3;
  geometry.instanceCount = count;
  // The sprites are translucent, so the clouds must be drawn from the farthest to the nearest, and
  // which is farthest changes as the camera turns and the field streams past. Each attribute keeps
  // its sprites as they were laid out, cloud by cloud, and is refilled every frame in the order of
  // the day.
  const columns = (
    [
      ['anchor', anchor, 3],
      ['puff', puff, 4],
      ['look', look, 4],
      ['form', form, 3],
    ] as const
  ).map(([name, values, size]) => {
    const from = new Float32Array(values);
    const drawn = new InstancedBufferAttribute(new Float32Array(from), size);
    drawn.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, drawn);
    // One view of the laid-out values per cloud, to copy from.
    const parts = heaps.map(({ first, sprites }) =>
      from.subarray(first * size, (first + sprites) * size),
    );
    return { to: drawn.array as Float32Array, drawn, parts };
  });
  const order = Uint16Array.from(heaps, (_, i) => i);
  const laid = new Uint16Array(heaps.length).fill(65535); // the order the buffers hold
  const far = new Float32Array(heaps.length); // each cloud's distance down the lens
  const gaze = new Vector3(),
    eye = new Vector3();
  function arrange(camera: Camera) {
    camera.getWorldDirection(gaze);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const at = uniforms.travel.value;
    for (const [i, { x, y, z, span }] of heaps.entries()) {
      // Where the vertex shader will put it: wrapped into the field around the bird.
      const px = ((((x - at.x + span / 2) % span) + span) % span) - span / 2;
      const pz = ((((z - at.z + span / 2) % span) + span) % span) - span / 2;
      far[i] = (px - eye.x) * gaze.x + (y - at.y - eye.y) * gaze.y + (pz - eye.z) * gaze.z;
    }
    order.sort((a, b) => (far[b] as number) - (far[a] as number));
    // From one frame to the next the order seldom changes; the buffers are refilled only when it has.
    if (order.every((cloud, k) => cloud === laid[k])) return;
    laid.set(order);
    for (const { to, drawn, parts } of columns) {
      let k = 0;
      for (const i of order) {
        const part = parts[i] as Float32Array;
        to.set(part, k);
        k += part.length;
      }
      drawn.needsUpdate = true;
    }
  }
  const uniforms = {
    atlas: { value: atlas.texture },
    travel: { value: new Vector3() },
    titled: { value: 1 },
    dusk: { value: 0 },
    fade: { value: 0 },
  };
  const sky = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    }),
  );
  sky.frustumCulled = false;
  const line = new Vector3(),
    strayed = new Vector3();
  // Clouds are soft, and their overlapping sprites are most of what the GPU fills each frame. They are
  // drawn at half size into their own buffer, which is then laid under the bird in one pass.
  const veil = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  const backdrop = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: { map: { value: veil.texture } },
      vertexShader: 'varying vec2 vUV;void main(){vUV=uv;gl_Position=vec4(position.xy,1.,1.);}',
      fragmentShader:
        'uniform sampler2D map;varying vec2 vUV;void main(){gl_FragColor=texture2D(map,vUV);}',
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  return {
    /** Add this to the scene; hide it to leave the clouds out. */
    backdrop,
    /** Call before the scene is rendered, with the camera that will shoot it. */
    render(camera: Camera) {
      if (!backdrop.visible) return;
      arrange(camera);
      renderer.setRenderTarget(veil);
      renderer.render(sky, camera);
      renderer.setRenderTarget(null);
    },
    /** The size of the canvas's drawing buffer, in pixels. */
    resize(width: number, height: number) {
      veil.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    },
    dusk: uniforms.dusk,
    /** 0 to 1. The still poster has no clouds, so they fade in over it once the canvas is live. */
    fade: uniforms.fade,
    /** Where the bird has got to: `advance` along its heading, `seconds` since it left the eave. */
    travel(advance: number, seconds: number, at?: Vector3) {
      // `advance` holds the push-off speed for ever. Past the eave the bird works up to cruising
      // speed: add the distance that extra speed covers (the integral of its smoothstep ramp).
      const w = Math.min(Math.max((seconds - RAMP[0]) / (RAMP[1] - RAMP[0]), 0), 1);
      const gained = (RAMP[1] - RAMP[0]) * (w ** 3 - w ** 4 / 2) + Math.max(0, seconds - RAMP[1]);
      // The climb levels off; only the first second and a half has the eave to compare against.
      line.set(advance + (CRUISE - 4.29) * gained, 5.2 * (1 - Math.exp(-seconds / 2.7)), 0);
      // Flown by hand the bird is wherever `at` says. What it strayed from the tracking shot's line is
      // kept afterwards, so the sky never jumps when the shot takes over again.
      if (at) strayed.subVectors(at, line);
      uniforms.travel.value.addVectors(line, strayed);
    },
    /** Where the bird is in the cloud field. Read only. */
    place: uniforms.travel.value,
    /** 1 thins the clouds toward the title at the top of the frame; 0 leaves the whole sky. */
    titled: uniforms.titled,
  };
}
