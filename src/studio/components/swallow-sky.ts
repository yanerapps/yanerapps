// The sky: a clear morning, or a moonlit night in the dark theme. The clouds are ray-marched once, at start-up, into a small atlas that stores how each
// one looks lit from six directions; after that any sun angle costs two texture reads.
import {
  BackSide,
  ClampToEdgeWrapping,
  CustomBlending,
  Data3DTexture,
  DoubleSide,
  DynamicDrawUsage,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  type Node,
  NodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  QuadMesh,
  RGFormat,
  RenderTarget,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  attribute,
  cameraPosition,
  cross,
  exp,
  float,
  floor,
  max,
  mix,
  positionLocal,
  smoothstep,
  texture,
  texture3D,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { random } from './swallow-anatomy.ts';

type Vec3 = Node<'vec3'>;

export const SUN = new Vector3(0.754, 0.643, 0.133).normalize(); // ahead of the bird, 40 degrees up
const sun = uniform(SUN);
/** 0 by day, 1 at night. */
export const night = uniform(0);
const sunlight = mix(vec3(1, 0.86, 0.68), vec3(0.1, 0.13, 0.2), night);

/** Radiance of the clear sky, without the sun's disc (the directional light is that). */
export const skyColor = Fn(([dir]: [Vec3]) => {
  const h = dir.y;
  const up = h.max(0);
  const clear = vec3(0.045, 0.15, 0.42)
    .add(vec3(0.2, 0.33, 0.37).mul(exp(up.mul(-2.4))))
    .add(vec3(0.42, 0.29, 0.1).mul(exp(up.mul(-9))));
  const haze = mix(vec3(0.28, 0.4, 0.58), vec3(0.665, 0.77, 0.89), exp(h.min(0).mul(6)));
  const dark = mix(vec3(0.05, 0.08, 0.15), vec3(0.006, 0.013, 0.034), up.pow(0.55));
  const c = mix(h.greaterThan(0).select(clear, haze), dark, night);
  const near = dir.dot(sun).max(0);
  return c.add(
    sunlight.mul(near.pow(5).mul(0.16).add(near.pow(60).mul(0.5)).add(near.pow(900).mul(2.5))),
  );
});

/** Tiling cellular noise, billows of two sizes. */
function billows() {
  const n = 40;
  const rand = random(3);
  const octave = (cells: number) => {
    const at = Float32Array.from({ length: cells ** 3 * 3 }, rand);
    const item = (i: number) => at[i] as number;
    return (x: number, y: number, z: number) => {
      let best = 9;
      const [cx, cy, cz] = [Math.floor(x * cells), Math.floor(y * cells), Math.floor(z * cells)];
      for (let i = cx - 1; i <= cx + 1; i++)
        for (let j = cy - 1; j <= cy + 1; j++)
          for (let k = cz - 1; k <= cz + 1; k++) {
            const wrap = (v: number) => (v + cells) % cells;
            const c = 3 * (wrap(i) + cells * (wrap(j) + cells * wrap(k)));
            best = Math.min(
              best,
              (i + item(c) - x * cells) ** 2 +
                (j + item(c + 1) - y * cells) ** 2 +
                (k + item(c + 2) - z * cells) ** 2,
            );
          }
      return Math.max(0, 1 - Math.sqrt(best)) * 255;
    };
  };
  const [large, small] = [octave(4), octave(8)];
  const data = new Uint8Array(n ** 3 * 2);
  for (let z = 0, i = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        data[i++] = large(x / n, y / n, z / n);
        data[i++] = small(x / n, y / n, z / n);
      }
  const map = new Data3DTexture(data, n, n, n);
  map.format = RGFormat;
  map.minFilter = map.magFilter = LinearFilter;
  map.wrapS = map.wrapT = map.wrapR = RepeatWrapping;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  return map;
}

const COLUMNS = 4;
const ROWS = 2;
const CELL = 256;

/** Two textures: light arriving from right, top, front (first) or left, bottom, back; alpha in both. */
function bakeClouds(renderer: WebGPURenderer): [Texture, Texture] {
  const map = billows();
  const noise = (p: Vec3) => texture3D(map, p, 0);
  const density = Fn(([p, seed]: [Vec3, Vec3]) => {
    const y = p.y.add(0.34).toVar();
    y.assign(y.lessThan(0).select(y.mul(2.8), y).div(0.8)); // a flat foot
    // Thinned out before the edge of the atlas cell, which would cut a stray puff in half.
    const edge = smoothstep(0.6, 0.94, max(p.x.abs(), p.y.abs())).mul(0.7);
    const shape = vec3(p.x.div(0.9), y, p.z.div(0.9)).length().oneMinus().sub(edge);
    // Large billows build the body; finer ones only eat into it, so no crumbs float around.
    const body = shape.add(noise(p.mul(0.4).add(seed)).r.sub(0.5).mul(0.95));
    const bite = noise(p.mul(0.9).add(seed.mul(1.7)))
      .g.oneMinus()
      .mul(0.34)
      .add(
        noise(p.mul(2.3).add(seed.mul(2.9)))
          .g.oneMinus()
          .mul(0.2),
      );
    return smoothstep(0, 0.3, body.sub(bite));
  });
  const side = uniform(1);
  const march = new NodeMaterial();
  march.fragmentNode = Fn(() => {
    const at = uv().mul(vec2(COLUMNS, ROWS));
    const cell = floor(at);
    const seed = vec3(
      cell.x.mul(0.37).add(0.11),
      cell.y.mul(0.53).add(cell.x.mul(0.19)),
      cell.x.mul(0.71).add(cell.y.mul(0.29)),
    );
    const q = at.sub(cell).mul(2).sub(1);
    const steps = 56;
    const thick = 2 / steps;
    const clear = float(1).toVar();
    const lit = vec3(0).toVar();
    Loop(steps, ({ i }) => {
      const p = vec3(q.x, q.y.negate(), float(1).sub(float(i).add(0.5).mul(thick)));
      const d = density(p, seed).toVar();
      If(d.greaterThan(0.004), () => {
        // Optical depth towards three of the six lights, in lengthening strides.
        const depth = vec3(0).toVar();
        const s = float(0.03).toVar();
        Loop(5, () => {
          const reach = s.mul(1.4).mul(side);
          depth.addAssign(
            vec3(
              density(p.add(vec3(reach, 0, 0)), seed),
              density(p.add(vec3(0, reach, 0)), seed),
              density(p.add(vec3(0, 0, reach)), seed),
            ).mul(s),
          );
          s.mulAssign(1.8);
        });
        // Single scattering plus two softer orders.
        const light = exp(depth.mul(-14))
          .mul(0.62)
          .add(exp(depth.mul(-4)).mul(0.3))
          .add(exp(depth.mul(-1)).mul(0.14));
        const pass = exp(d.mul(thick * -16));
        lit.addAssign(light.mul(clear).mul(pass.oneMinus()));
        clear.mulAssign(pass);
      });
    });
    return vec4(lit, clear.oneMinus());
  })();
  const quad = new QuadMesh(march);
  const bake = (sign: number) => {
    const target = new RenderTarget(COLUMNS * CELL, ROWS * CELL, {
      type: HalfFloatType,
      depthBuffer: false,
    });
    Object.assign(target.texture, {
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      wrapS: ClampToEdgeWrapping,
    });
    side.value = sign;
    renderer.setRenderTarget(target);
    quad.render(renderer);
    return target.texture;
  };
  const textures: [Texture, Texture] = [bake(1), bake(-1)];
  renderer.setRenderTarget(null);
  march.dispose();
  map.dispose();
  return textures;
}

/** Sky dome and clouds around the origin. `drift(x, z)` moves the field and orders it for blending. */
export function createSky(renderer: WebGPURenderer) {
  const scene = new Scene();
  const dome = new Mesh(
    new SphereGeometry(5000, 48, 32),
    new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, depthTest: false }),
  );
  dome.material.colorNode = skyColor(positionLocal.normalize());
  dome.renderOrder = -1;
  scene.add(dome);

  const [first, second] = bakeClouds(renderer);
  const rand = random(21);
  interface Cloud {
    x: number;
    y: number;
    z: number;
    size: number;
    reach: number;
    weight: number;
    cell: number;
    flip: number;
    at: [number, number, number];
    far: number;
    show: number;
  }
  const clouds: Cloud[] = [];
  // Meters. Each layer repeats beyond its reach: a broken floor below, loose clouds, wisps close by,
  // and a thin deck overhead for the shots from below.
  const layer = (
    count: number,
    reach: number,
    [low, high]: [number, number],
    [small, large]: [number, number],
    weight: number,
  ) => {
    for (let i = 0; i < count; i++)
      clouds.push({
        x: (rand() * 2 - 1) * reach,
        y: low + (high - low) * rand(),
        z: (1 - rand() * 2) * reach,
        size: small + (large - small) * rand(),
        reach,
        weight,
        cell: clouds.length % (COLUMNS * ROWS),
        flip: rand() < 0.5 ? -1 : 1,
        at: [0, 0, 0],
        far: 0,
        show: 0,
      });
  };
  layer(80, 2800, [-480, -190], [460, 1050], 1);
  layer(26, 2600, [-120, 520], [260, 740], 1);
  layer(18, 850, [-130, 170], [90, 230], 0.6);
  layer(26, 1700, [430, 950], [220, 560], 0.6);

  const plane = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(plane.index);
  geometry.setAttribute('position', plane.getAttribute('position'));
  const place = new InstancedBufferAttribute(new Float32Array(clouds.length * 4), 4).setUsage(
    DynamicDrawUsage,
  );
  const kind = new InstancedBufferAttribute(new Float32Array(clouds.length * 4), 4).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute('place', place);
  geometry.setAttribute('kind', kind);

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
  });
  // The maps are premultiplied already; the material's own flag would do it twice.
  Object.assign(material, {
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const at = attribute('place', 'vec4');
  const look = attribute('kind', 'vec4'); // cell, flip, opacity
  const corner = attribute('position', 'vec3').xy;
  const toEye = cameraPosition.sub(at.xyz).normalize();
  const right = cross(vec3(0, 1, 0), toEye).normalize();
  const top = cross(toEye, right);
  const world = at.xyz.add(right.mul(corner.x.mul(at.w))).add(top.mul(corner.y.mul(at.w)));
  material.positionNode = world;
  const vUv = varying(vec2(corner.x.mul(look.y).add(0.5), float(0.5).sub(corner.y)));
  const vCell = varying(vec2(look.x.mod(COLUMNS), floor(look.x.div(COLUMNS))));
  const vSun = varying(vec3(right.dot(sun).mul(look.y), top.dot(sun), toEye.dot(sun)));
  const vWorld = varying(world);
  const vShow = varying(look.z);
  material.fragmentNode = Fn(() => {
    const spot = vUv.clamp(0.004, 0.996).add(vCell).div(vec2(COLUMNS, ROWS));
    const a = texture(first, spot);
    const b = texture(second, spot);
    // Six-way lighting: squared direction cosines blend the baked maps.
    const l = vSun.normalize();
    const w = l.mul(l);
    const map = l.greaterThan(0).select(a.rgb, b.rgb);
    const direct = map.dot(w);
    const silver = l.z.negate().max(0).pow(6).mul(1.4).add(1); // backlit edges
    const ambient = a.g
      .mul(vec3(0.2, 0.3, 0.46))
      .add(b.g.mul(vec3(0.16, 0.2, 0.26)))
      .add(a.b.mul(vec3(0.1, 0.13, 0.18)))
      .mul(mix(1, 0.24, night));
    const color = sunlight.mul(direct).mul(silver).mul(1.6).add(ambient);
    // Distance dissolves a cloud into the sky behind it.
    const far = vWorld.sub(cameraPosition);
    const veil = exp(far.length().mul(-1 / 2300));
    const alpha = a.a.mul(vShow);
    const air = skyColor(far.normalize());
    return vec4(mix(air.mul(a.a), color, veil.mul(0.85).add(0.05)).mul(vShow), alpha);
  })();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  geometry.instanceCount = clouds.length;
  scene.add(mesh);

  const wrap = (v: number, r: number) => ((((v + r) % (2 * r)) + 2 * r) % (2 * r)) - r;
  const fade = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  /** Shifts the clouds by how far the bird has flown, in meters, and orders them back to front. */
  function drift(x: number, z: number) {
    for (const c of clouds) {
      c.at = [wrap(c.x - x, c.reach), c.y, wrap(c.z - z, c.reach)];
      c.far = Math.hypot(...c.at);
      c.show =
        c.weight *
        (1 - fade(0.7 * c.reach, 0.98 * c.reach, Math.hypot(c.at[0], c.at[2]))) *
        fade(0.45, 1, c.far / c.size);
    }
    clouds.sort((a, b) => b.far - a.far);
    clouds.forEach((c, i) => {
      place.array.set([...c.at, c.size], i * 4);
      kind.array.set([c.cell, c.flip, c.show, 0], i * 4);
    });
    place.needsUpdate = kind.needsUpdate = true;
  }
  drift(0, 0);
  return { scene, drift };
}
