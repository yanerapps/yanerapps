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
varying float vHeight, vEdge, vTurn;
void main(){
  float depth=form.z, span=depth*${FIELD.toFixed(1)};
  vec3 p=vec3(mod(anchor.xz-travel.xz+.5*span,span)-.5*span,anchor.y-travel.y).xzy;
  // Each lump has its own place in the cloud and turns to the lens by itself, so a cloud shows
  // its sides and its far lumps slide behind its near ones as the camera passes.
  vec4 mv=viewMatrix*vec4(p+puff.xyz,1.);
  vec2 q=position.xy*vec2(form.x,1.);
  float c=cos(form.y), s=sin(form.y);
  // A lump the lens is about to enter thins away; the mist in makeClouds takes over from it.
  vEdge=smoothstep(.8,2.4,-mv.z/puff.w);
  mv.xy+=mat2(c,s,-s,c)*q*puff.w;
  vTurn=form.y;
  gl_Position=projectionMatrix*mv;
  vUV=uv;
  vLook=look;
  vHeight=titled*gl_Position.y/gl_Position.w;
  vEdge*=1.-smoothstep(1.12,1.45,length(p.xz)/depth);
}
`;
const fragmentShader = /* glsl */ `
uniform sampler2D atlas;
uniform float dusk, fade;
uniform vec3 lightDirection;
varying vec2 vUV;
varying vec4 vLook;
varying float vHeight, vEdge, vTurn;
void main(){
  vec2 tile=vec2(mod(vLook.x,2.),floor(vLook.x*.5));
  vec4 s=texture2D(atlas,(tile+vUV)*.5);
  // Thin toward the title, where the page's haze keeps the type legible, and into the distance.
  float a=fade*s.a*vLook.y*(1.-.9*smoothstep(.15,.95,vHeight))*vEdge;
  if(a<.003) discard;
  // Round the lump: a sphere's normal across the sprite, under the sun as the lens sees it. Lumps
  // take the full effect, the flat veils and streaks a little. Against the light the rims glow.
  vec2 d=vUV*2.-1.;
  float ct=cos(vTurn), st=sin(vTurn);
  vec3 n=vec3(mat2(ct,st,-st,ct)*d,sqrt(max(0.,1.-dot(d,d))));
  float full=vLook.x<1.5?1.:.25;
  float lit=clamp(s.r+vLook.w+full*(.3*(dot(n,lightDirection)-.3)
    +.55*pow(1.-n.z,3.)*max(0.,-lightDirection.z)),0.,1.);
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

/**
 * `lightDirection` is the sun as the camera sees it, kept up to date by the caller; `sun` is the same
 * sun in the world, which never moves.
 */
export function makeClouds(
  renderer: WebGLRenderer,
  lightDirection: { value: Vector3 },
  sun: Vector3,
) {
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
  const heaps: {
    x: number;
    y: number;
    z: number;
    span: number;
    first: number;
    sprites: number;
    reach: [number, number, number] | undefined;
    thick: number;
  }[] = [];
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
      const bearing = random() * Math.PI * 2; // which way a streak of cirrus runs
      // How much of the sun a lump sees from its place in the cloud: the sunward, upper side is bright.
      const sunlit = (px: number, py: number, pz: number) =>
        0.32 *
        ((px / (width / 2)) * sun.x +
          (py / (tall || 1) - 0.4) * sun.y +
          (pz / (width * 0.3)) * sun.z);
      const parts: number[][] = [];
      // A soft bright core fills the heap, so sky never shows between its lumps.
      if (kind === 'heap') parts.push([0, tall * 0.2, 0, width * 0.34, 2, 0.16, 1.5, 0]);
      for (let n = Math.round(between(layer.puffs)); n > 0; n--) {
        if (kind === 'heap') {
          const px = (random() - 0.5) * width * 0.86;
          const py = random() ** 1.5 * tall * (1 - ((2 * px) / width) ** 2) ** 0.7;
          const size = width * (0.2 + 0.14 * random()) * (1 - (0.4 * py) / (tall || 1));
          const pz = (random() - 0.5) * width * 0.6 * Math.sqrt(1 - ((2 * px) / width) ** 2);
          parts.push([px, py, pz, size, Math.floor(random() * 2), sunlit(px, py, pz), 1, 0]);
        } else if (kind === 'veil') {
          parts.push([
            (random() - 0.5) * width * 0.6,
            (random() - 0.5) * width * 0.1,
            (random() - 0.5) * width * 0.5,
            width * 0.5,
            2,
            0.1,
            1.6,
            0,
          ]);
        } else {
          const along = (random() - 0.5) * width;
          parts.push([
            along * Math.cos(tilt) * Math.cos(bearing),
            along * Math.sin(tilt) + (random() - 0.5) * width * 0.1,
            along * Math.cos(tilt) * Math.sin(bearing),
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
      heaps.push({
        x,
        y,
        z,
        span: depth * FIELD,
        first: anchor.length / 3,
        sprites: parts.length,
        // Heaps are thick enough to fly into: their half-extents, and how dense the mist inside is.
        reach: kind === 'heap' ? [width * 0.5, tall * 0.75, width * 0.36] : undefined,
        thick: layer.alpha,
      });
      for (const [px, py, pz, size, tile, bias, stretch, turn] of parts as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ][]) {
        anchor.push(x, y, z);
        puff.push(px, py, pz, size);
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
    return { to: drawn.array as Float32Array, drawn, parts, size };
  });
  const puffs = columns[1] as (typeof columns)[number];
  const close = new Uint8Array(heaps.length); // 1 for a heap near enough to sort lump by lump
  const ranks = heaps.map(({ sprites }) => Uint8Array.from({ length: sprites }, (_, j) => j));
  const order = Uint16Array.from(heaps, (_, i) => i);
  const laid = new Uint16Array(heaps.length).fill(65535); // the order the buffers hold
  const far = new Float32Array(heaps.length); // each cloud's distance down the lens
  const gaze = new Vector3(),
    eye = new Vector3(),
    dim = new Vector3(0.48, 0.54, 0.67); // the mist at dusk
  function arrange(camera: Camera) {
    camera.getWorldDirection(gaze);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const at = uniforms.travel.value;
    let mist = 0,
      anyClose = false;
    for (const [i, { x, y, z, span, reach, thick }] of heaps.entries()) {
      // Where the vertex shader will put it: wrapped into the field around the bird.
      const px = ((((x - at.x + span / 2) % span) + span) % span) - span / 2 - eye.x;
      const py = y - at.y - eye.y;
      const pz = ((((z - at.z + span / 2) % span) + span) % span) - span / 2 - eye.z;
      far[i] = px * gaze.x + py * gaze.y + pz * gaze.z;
      close[i] = 0;
      if (!reach) continue;
      // A heap near the lens is seen lump by lump: its own lumps go back to front as well.
      if (Math.hypot(px, py, pz) < 5 * reach[0]) {
        close[i] = 1;
        anyClose = true;
        const lumps = puffs.parts[i] as Float32Array;
        const rank = ranks[i] as Uint8Array;
        for (let j = 0; j < rank.length; j++) {
          const depth = (n: number) =>
            (lumps[n * 4] as number) * gaze.x +
            (lumps[n * 4 + 1] as number) * gaze.y +
            (lumps[n * 4 + 2] as number) * gaze.z;
          // Insertion sort, farthest first; the ranks barely change from one frame to the next.
          const lump = rank[j] as number;
          let k = j;
          for (; k > 0 && depth(rank[k - 1] as number) < depth(lump); k--)
            rank[k] = rank[k - 1] as number;
          rank[k] = lump;
        }
      }
      // How deep the lens is inside this heap: 1 at its heart, 0 at its skin.
      const inside =
        1 - Math.hypot(px / reach[0], (py + 0.45 * reach[1]) / reach[1], pz / reach[2]);
      if (inside > 0) mist = Math.max(mist, thick * Math.min(1, inside * 2.2));
    }
    fog.mist.value = mist;
    order.sort((a, b) => (far[b] as number) - (far[a] as number));
    // From one frame to the next the order seldom changes; the buffers are refilled only when it has.
    if (!anyClose && order.every((cloud, k) => cloud === laid[k])) return;
    if (anyClose) laid.fill(65535);
    else laid.set(order);
    for (const { to, drawn, parts, size } of columns) {
      let k = 0;
      for (const i of order) {
        const part = parts[i] as Float32Array;
        if (close[i])
          for (const lump of ranks[i] as Uint8Array)
            for (let c = 0; c < size; c++) to[k++] = part[lump * size + c] as number;
        else {
          to.set(part, k);
          k += part.length;
        }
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
    lightDirection,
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
  // The mist the lens is in, 0 to 1, and its colour (display-referred, like the cloud buffer).
  const fog = { mist: { value: 0 }, tint: { value: new Vector3(0.98, 0.975, 0.965) } };
  const backdrop = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: { map: { value: veil.texture }, ...fog },
      vertexShader: 'varying vec2 vUV;void main(){vUV=uv;gl_Position=vec4(position.xy,1.,1.);}',
      // Inside a heap the sky is lost in mist.
      fragmentShader:
        'uniform sampler2D map;uniform float mist;uniform vec3 tint;varying vec2 vUV;' +
        'void main(){gl_FragColor=mix(texture2D(map,vUV),vec4(tint,1.),mist*.92);}',
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  // And the bird, a few lengths ahead of the lens, is veiled by it.
  const haze = new Mesh(
    backdrop.geometry,
    new ShaderMaterial({
      uniforms: fog,
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:
        'uniform float mist;uniform vec3 tint;void main(){gl_FragColor=vec4(tint,mist*.38);}',
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  haze.frustumCulled = false;
  haze.renderOrder = 9;
  backdrop.add(haze);
  let wide = 1,
    high = 1,
    share = 0.5;
  const fit = () =>
    veil.setSize(Math.max(1, Math.round(wide * share)), Math.max(1, Math.round(high * share)));
  return {
    /** Add this to the scene; hide it to leave the clouds out. */
    backdrop,
    /** Call before the scene is rendered, with the camera that will shoot it. */
    render(camera: Camera) {
      if (!backdrop.visible) return;
      arrange(camera);
      fog.tint.value.set(0.98, 0.975, 0.965).lerp(dim, uniforms.dusk.value);
      renderer.setRenderTarget(veil);
      renderer.render(sky, camera);
      renderer.setRenderTarget(null);
    },
    /** The size of the canvas's drawing buffer, in pixels. */
    resize(width: number, height: number) {
      wide = width;
      high = height;
      fit();
    },
    /** Half size does for the distant sky of the tracking shot; flown through, the clouds need more. */
    close(on: boolean) {
      share = on ? 0.75 : 0.5;
      fit();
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
