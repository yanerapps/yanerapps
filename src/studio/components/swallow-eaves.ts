import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';

// Axial section of the corner barrel tile. The feet use this same crown.
export const PERCH_X = -0.035;
const radius = 0.146,
  centre = -0.446;
export function tileHeight(x: number) {
  return centre + Math.sqrt(Math.max(0, radius * radius - (x - PERCH_X) ** 2));
}

type Point = [number, number, number];
const TAU = 2 * Math.PI;
const { sin, cos } = Math;

// Batch the clay, stamped tile ends and timber mouldings into one static mesh.
export function makeEaves(lightDirection: { value: Vector3 }) {
  const positions: number[] = [],
    colors: number[] = [],
    triangles: number[] = [];
  const clay = 0x435461,
    light = 0x647b89,
    shadow = 0x23303b,
    lip = 0x526874;
  function surface(
    rows: number,
    cols: number,
    color: number,
    point: (v: number, u: number) => Point,
  ) {
    const start = positions.length / 3,
      c = new Color(color);
    for (let r = 0; r <= rows; r++) {
      for (let i = 0; i <= cols; i++) {
        positions.push(...point(r / rows, i / cols));
        colors.push(c.r, c.g, c.b);
        if (r === rows || i === cols) continue;
        const a = start + r * (cols + 1) + i,
          b = a + cols + 1;
        triangles.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  // Concentric, bevelled courses around a carved lotus boss.
  function roundel(x: number, y: number, z: number, r: number, detail: number) {
    function disc(inner: number, outer: number, front: number, back: number, color: number) {
      surface(1, [20, 32, 48][detail] as number, color, (t, u) => {
        const d = r * (inner + t * (outer - inner));
        return [x + d * cos(TAU * u), y + d * sin(TAU * u), z + r * (front + t * (back - front))];
      });
    }
    disc(0, 0.95, 0, 0, shadow);
    disc(0.79, 0.85, 0, 0.088, clay);
    disc(0.85, 0.95, 0.088, 0.086, light);
    disc(0.95, 1, 0.086, 0.034, lip);
    disc(1, 1, 0.034, -0.45, clay);
    disc(0.22, 0.24, 0.12, 0.024, lip);
    disc(0, 0.22, 0.165, 0.12, light);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      surface([4, 6, 8][detail] as number, [2, 4, 6][detail] as number, lip, (v, u) => {
        const l = r * (0.205 + 0.553 * v);
        const w = r * 0.173 * (u * 2 - 1) * Math.pow(sin(v * Math.PI), 0.68);
        const h = r * (0.013 + 0.126 * sin(v * Math.PI) * sin(u * Math.PI));
        return [x + l * cos(a) - w * sin(a), y + l * sin(a) + w * cos(a), z + h];
      });
    }
  }
  // The verge curls up at the hip. Courses behind it return into the
  // building, leaving clear sky just beyond the tip of the eave.
  const rise = (s: number) => -0.207 * (1 - Math.exp(-2.38 * s)) - 0.014 * s;
  const pitch = 0.365;
  const courses = 21;
  const origin = (s: number, d: number): Point => [
    PERCH_X - s - 0.63 * Math.max(0, d - 0.28),
    centre + rise(s) - 0.74 * Math.max(0, d - 0.28),
    0.17 - d - 0.065 * s,
  ];
  for (let i = 0; i < courses; i++) {
    const s = pitch * i,
      [x, y, z] = origin(s, 0);
    const size = i === 0 ? radius : 0.116;
    // The bird's own tile fills a quarter of the frame; the courses behind it shrink toward the edge
    // of the shot, and their faces thin out with them.
    const detail = i === 0 ? 2 : i < 6 ? 1 : 0;
    const arc = [10, 16, 24][detail] as number,
      span = detail === 2 ? 3 : 2;
    for (let j = 0; j < 6; j++) {
      const start = j * 0.27;
      surface(span, arc, (i + j) % 2 === 0 ? clay : 0x394c5b, (v, u) => {
        const [px, py, pz] = origin(s, start + v * 0.286);
        const r = size * (1 - 0.052 * v);
        const a = Math.PI * u;
        return [px + r * cos(a), py + r * sin(a), pz];
      });
      if (j > 0)
        surface(span, arc, lip, (v, u) => {
          const [px, py, pz] = origin(s, start + v * 0.023);
          const r = size * (0.98 + 0.053 * sin(v * Math.PI));
          return [px + r * cos(Math.PI * u), py + r * sin(Math.PI * u), pz];
        });
    }
    roundel(x, y, z + 0.034, size, detail);
    // Dished pan between neighbouring convex tiles. The exposed apron
    // comes down to a point under each channel.
    surface([5, 8, 12][detail] as number, [6, 8, 12][detail] as number, clay, (v, u) => {
      const [px, py, pz] = origin(s + pitch * u, v * 1.64);
      return [px, py - 0.047 * sin(Math.PI * u), pz];
    });
    for (const [top, bottom, c] of [
      [0, 0.81, 0x344554],
      [0.81, 0.9, lip],
      [0.9, 1, shadow],
    ] as const) {
      surface(1, [10, 12, 18][detail] as number, c, (v, u) => {
        const [px, py, pz] = origin(s + pitch * u, 0);
        const k = top + (bottom - top) * v;
        return [
          px,
          py - 0.044 * sin(Math.PI * u) - k * (0.103 + 0.069 * (1 - Math.abs(2 * u - 1)) ** 2),
          pz + 0.012 + 0.024 * k,
        ];
      });
    }
  }
  // Lacquered fascia and the stepped returns under the last tile.
  function beam(top: number, h: number, front: number, end: number, c: number) {
    function path(t: number, v: number, d: number): Point {
      // The beams curl up only near the hip, so that is where their segments gather.
      const s = t ** 1.6 * courses * pitch;
      const [x, y, z] = origin(s, d);
      return [x + end, y + top - v * h, z + front];
    }
    surface(32, 1, c, (t, v) => path(t, v, 0));
    surface(32, 1, c, (t, d) => path(t, 0, d * 1.6));
    surface(32, 1, shadow, (t, d) => path(t, 1, d * 1.6));
    surface(1, 16, c, (v, d) => path(0, v, d * 1.6));
  }
  beam(-0.002, 0.135, -0.026, 0.127, shadow);
  beam(-0.137, 0.035, -0.006, 0.14, lip);
  beam(-0.172, 0.051, -0.04, 0.115, 0x192938);
  beam(-0.223, 0.01, -0.035, 0.118, 0xb98a51);
  beam(-0.233, 0.091, -0.054, 0.102, 0x993d29);
  beam(-0.324, 0.025, -0.04, 0.107, 0x692a21);
  beam(-0.349, 0.07, -0.119, 0.038, 0x20494c);
  beam(-0.419, 0.012, -0.117, 0.04, 0xb98a51);
  beam(-0.431, 0.092, -0.16, -0.045, 0x692a21);
  beam(-0.523, 0.092, -0.26, -0.156, 0x1d2b37);
  beam(-0.615, 0.03, -0.21, -0.149, 0xb88d54);
  beam(-0.645, 0.05, -0.23, -0.16, 0x5f261f);
  beam(-0.695, 1.2, -0.36, -0.28, 0x39252a);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const contact = { value: 1 };
  const dusk = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { lightDirection, contact, dusk },
    side: DoubleSide,
    vertexColors: true,
    vertexShader: /* glsl */ `
    varying vec3 vNormal,vLocal,vCol;
    void main(){
      vNormal=normalMatrix*normal;
      vLocal=position;
      vCol=color;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader: /* glsl */ `
    varying vec3 vNormal,vLocal,vCol;
    uniform vec3 lightDirection;
    uniform float contact,dusk;
    float noiseAt(vec2 p){
      vec3 q=fract(vec3(p.xyx)*vec3(.1371,.1713,.1537));
      q+=dot(q,q.yzx+19.19);
      return fract((q.x+q.y)*q.z);
    }
    void main(){
      vec3 n=normalize(vNormal)*(gl_FrontFacing?1.:-1.);
      float key=dot(n,lightDirection);
      float gloss=pow(max(0.,dot(n,normalize(lightDirection+vec3(0.,0.,1.)))),24.);
      vec2 st=vLocal.xy+vec2(.37,-.63)*vLocal.z;
      float grit=noiseAt(floor(st*425.))-.5;
      float fleck=noiseAt(floor(st*124.))-.5;
      vec2 delta=vLocal.xz+vec2(.055,.01);
      float shade=exp(-dot(delta*vec2(4.,7.),delta*vec2(4.,7.)));
      float occlusion=1.-contact*.69*shade;
      vec3 c=(vCol*(.45+.88*max(0.,key)+grit*.36+fleck*.18)+vec3(.13,.14,.15)*gloss)*occlusion;
      c*=mix(vec3(1.),vec3(.46,.56,.8),dusk);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
  });
  return { roof: new Mesh(geometry, material), contact, dusk };
}
