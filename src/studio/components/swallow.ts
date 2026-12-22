// The homepage's sky: scene, camera and the frame. A frame is the sum of several sub-frames spread
// over the shutter time, each jittered by part of a pixel, so motion blur and anti-aliasing come from
// the same work.
import {
  AddEquation,
  CustomBlending,
  DirectionalLight,
  HalfFloatType,
  NeutralToneMapping,
  NodeMaterial,
  OneFactor,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  QuadMesh,
  RenderPipeline,
  RenderTarget,
  SRGBColorSpace,
  Scene,
  WebGPURenderer,
} from 'three/webgpu';
import {
  interleavedGradientNoise,
  max,
  mix,
  renderOutput,
  screenCoordinate,
  screenUV,
  smoothstep,
  texture,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { at } from '../../lib/at.ts';
import { createSwallow } from './swallow-bird.ts';
import { makeEaves } from './swallow-eaves.ts';
import { shared } from './swallow-feather.ts';
import { shotAt } from './swallow-camera.ts';
import { LIFT, courseAt, departure, smooth } from './swallow-flight.ts';
import { SUN, createSky, night } from './swallow-sky.ts';

const EXPOSURE = 1 / 90; // seconds the shutter stays open
const SPEED = 40; // meters per second past the clouds; faster than the bird really is, or they seem to stand still
// Pixel ratio cap and sub-frames, best first; a slow machine walks down the list.
const QUALITY: [ratio: number, samples: number][] = [
  [2, 8],
  [2, 5],
  [1.5, 5],
  [1.25, 4],
  [1, 4],
  [1, 2],
];
const CLEAR = LIFT + 1.6; // when the eave has left the shot
const PIXELS = 6e6; // most the canvas is ever drawn at
const STEEPEST = 1.2; // radians; short of straight up or down, where the horizon would spin

function halton(i: number, base: number) {
  let f = 1;
  let r = 0;
  for (; i > 0; i = Math.floor(i / base)) r += (f /= base) * (i % base);
  return r;
}

/** Draws the sky across `el`, with the bird in the middle of `perch`, the space the page leaves it. */
export async function mount(el: HTMLElement, perch: HTMLElement) {
  const renderer = new WebGPURenderer({ powerPreference: 'high-performance' });
  await renderer.init();
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const sky = createSky(renderer);
  const scene = new Scene();
  const { bird, solveAt, setShutter } = createSwallow();
  const sun = new DirectionalLight();
  sun.position.copy(SUN).multiplyScalar(70);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -19,
    right: 19,
    top: 19,
    bottom: -19,
    near: 10,
    far: 130,
  });
  sun.shadow.bias = -0.0004;
  const roof = makeEaves();
  scene.add(bird, roof, sun);
  shared.sun.value.copy(SUN);

  const camera = new PerspectiveCamera(24, 1, 4, 1000);
  const skyCamera = new PerspectiveCamera(24, 1, 1, 9000);

  // Sub-frames land in `beauty` and add up in `sum`; its alpha is how much sky still shows through.
  const beauty = new RenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
  const sum = new RenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false });
  const backdrop = new RenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false });
  const weight = uniform(1);
  const add = new NodeMaterial();
  add.fragmentNode = texture(beauty.texture).mul(weight);
  Object.assign(add, {
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
    depthTest: false,
    depthWrite: false,
  });
  const adder = new QuadMesh(add);

  // Behind the page's words the sky pales into the page; the bird itself stays clear of that haze.
  const calm = uniform(0.5); // height of the clearest sky, 0 top to 1 bottom
  const foot = uniform(1); // haze along the bottom edge
  const floor = uniform(1); // where the perch ends: words below it need a clear ground
  const shot = texture(sum.texture, screenUV);
  const film = renderOutput(
    vec4(shot.rgb.add(texture(backdrop.texture, screenUV).rgb.mul(shot.a)), 1),
    NeutralToneMapping,
    SRGBColorSpace,
  );
  const y = screenUV.y;
  const above = y.div(calm).oneMinus().max(0).pow(1.25);
  const below = y.sub(calm).div(calm.oneMinus()).max(0).pow(1.6).mul(foot);
  // Roof and bird stay out of the haze, down to where the page's own words begin.
  const haze = max(
    above.add(below).mul(shot.a),
    smoothstep(floor.sub(0.16), floor.sub(0.01), y).mul(0.94),
  );
  const page = mix(vec3(0.976, 0.98, 0.984), vec3(0.05, 0.072, 0.108), night);
  const grain = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255); // hides banding
  const pipeline = new RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = vec4(mix(film.rgb, page, haze).add(grain), 1);

  const hero = el.closest<HTMLElement>('.hero') ?? el;
  const toggle = document.querySelector<HTMLButtonElement>('[data-flight]');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motion.matches;
  let paused = false;
  let visible = false;
  let running = false;
  let dirty = true;
  let failed = false;
  let quality = matchMedia('(pointer: coarse)').matches ? 2 : 0;
  let width = 0; // CSS pixels
  let height = 0;
  let shiftX = 0; // from the canvas's middle to the perch's, in CSS pixels
  let shiftY = 0;
  let fit = 1; // how much further off than on a screen that is all perch
  let loose = 1; // how freely the bird drifts in the frame; a phone has little room

  const environments = new PMREMGenerator(renderer);
  let environment: RenderTarget | undefined;
  function relight() {
    const dark = document.documentElement.dataset.theme === 'dark';
    night.value = dark ? 1 : 0;
    sun.color.set(dark ? 0xbccdf5 : 0xffdfb8);
    sun.intensity = dark ? 3.4 : 5;
    scene.environmentIntensity = dark ? 5 : 1;
    environment?.dispose();
    environment = environments.fromScene(sky.scene, 0, 1, 9000);
    scene.environment = environment.texture;
    redraw();
  }

  function resize() {
    const box = el.getBoundingClientRect();
    const slot = perch.getBoundingClientRect();
    if (!box.width || !box.height || !slot.width || !slot.height) return;
    ({ width, height } = box);
    // Where the perch lies on the page at rest: scrolling moves both boxes, but not always alike.
    const top = slot.top - hero.getBoundingClientRect().top;
    shiftX = slot.left + slot.width / 2 - (box.left + width / 2);
    shiftY = top + slot.height / 2 - height / 2;
    const narrow = Math.max(1, (1.2 * slot.height) / slot.width);
    fit = (narrow * height) / slot.height;
    loose = narrow > 1 ? 0.5 : 1;
    calm.value = (top + slot.height / 2) / height;
    const end = (top + slot.height) / height;
    floor.value = end < 0.95 ? end : 2; // nothing to clear on a wide screen
    foot.value = matchMedia('(max-width: 760px)').matches ? 1 : 0.62;

    const [cap] = at(QUALITY, quality);
    renderer.setPixelRatio(Math.min(devicePixelRatio, cap, Math.sqrt(PIXELS / (width * height))));
    renderer.setSize(width, height, false);
    const { width: w, height: h } = renderer.domElement;
    beauty.setSize(w, h);
    sum.setSize(w, h);
    backdrop.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); // the sky is all soft shapes
    camera.aspect = skyCamera.aspect = width / height;
    redraw();
  }

  /** Draws the span t0 to t1 (seconds) as one exposure. */
  function render(t0: number, t1: number, samples: number, phase: number) {
    // While the page scrolls over a sky that stays put, the bird climbs, more slowly than the page.
    const climbed = 0.74 * (el.getBoundingClientRect().top - hero.getBoundingClientRect().top);
    const [x, y] = [-shiftX, climbed - shiftY];
    skyCamera.quaternion.copy(camera.quaternion);
    skyCamera.setViewOffset(width, height, x, y, width, height);
    renderer.setRenderTarget(backdrop);
    renderer.render(sky.scene, skyCamera);

    solveAt(t0, t1);
    const [left, leaving] = [departure(t0), departure(t1)];
    roof.visible = t0 < CLEAR;
    weight.value = 1 / samples;
    const pixel = width / beauty.width;
    for (let i = 0; i < samples; i++) {
      const s = (i + phase) / samples;
      setShutter(s);
      roof.position.set(
        -left.advance - (leaving.advance - left.advance) * s,
        -left.height - (leaving.height - left.height) * s,
        0,
      );
      shared.pass.value = i;
      camera.setViewOffset(
        width,
        height,
        x + (halton(i + 1, 2) - 0.5) * pixel,
        y + (halton(i + 1, 3) - 0.5) * pixel,
        width,
        height,
      );
      renderer.setRenderTarget(beauty);
      renderer.setClearColor(0x000000, 1);
      renderer.autoClear = true;
      renderer.render(scene, camera);
      renderer.setRenderTarget(sum);
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = i === 0;
      adder.render(renderer);
    }
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    pipeline.render();
  }

  // The shot can be turned by hand: drag, or swipe sideways, on any part of the hero that is not a link
  // or a button. Vertical swipes are left to the page (`touch-action: pan-y` on the hero).
  let turnAz = 0; // where the hand has put the camera, radians from the film's own shot
  let turnEl = 0;
  let easedAz = 0;
  let easedEl = 0;
  let idle = Infinity; // seconds since the hand let go
  let filmAz = 0; // the film's own shot in the last frame
  let filmEl = 0;
  let held = -1;
  let turnable = false; // once the eave, built to be seen from one side, is out of the shot
  let lastX = 0; // Safari reports no movementX for a finger, so the travel is measured here
  let lastY = 0;
  hero.addEventListener('pointerdown', (e) => {
    if (!turnable || !e.isPrimary || e.button > 0) return;
    if ((e.target as Element).closest('a, button')) return;
    held = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    hero.setPointerCapture(held);
    hero.toggleAttribute('data-turning', true);
    if (e.pointerType === 'mouse') e.preventDefault(); // no text selection while turning
  });
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerId !== held) return;
    turnAz += ((e.clientX - lastX) / innerWidth) * Math.PI * 2;
    if (e.pointerType === 'mouse') turnEl += ((e.clientY - lastY) / innerHeight) * Math.PI;
    lastX = e.clientX;
    lastY = e.clientY;
    redraw();
  });
  const release = (e: PointerEvent) => {
    if (e.pointerId !== held) return;
    held = -1;
    hero.removeAttribute('data-turning');
  };
  hero.addEventListener('pointerup', release);
  hero.addEventListener('pointercancel', release);

  let last = 0;
  let clock = 0;
  let tick = 0;
  let slow = 0; // milliseconds spent in slow frames, less those in quick ones
  let flownX = 0;
  let flownZ = 0;
  const live = () => 'live' in el.dataset;
  function frame(now: number) {
    const playing = !paused && !reduced;
    if (!playing && !dirty) {
      running = false;
      void renderer.setAnimationLoop(null);
      return;
    }
    dirty = false;
    const gap = now - last;
    last = now;
    const dt = Math.min(0.1, gap / 1000);
    if (playing && live()) {
      clock += dt;
      const { yaw } = courseAt(clock);
      const speed = SPEED * departure(clock).track * dt;
      flownX += speed * Math.cos(yaw);
      flownZ -= speed * Math.sin(yaw);
      sky.drift(flownX, flownZ);
      tick++;
    }
    const shot = shotAt(clock, loose);
    idle = held === -1 ? idle + (playing ? dt : 0) : 0;
    if (idle < 4) {
      // The visitor's view stands still while the film's shot moves on underneath.
      turnAz += filmAz - shot.azimuth;
      turnEl += filmEl - shot.elevation;
      easedAz += filmAz - shot.azimuth;
      easedEl += filmEl - shot.elevation;
    } else if (playing) {
      // Then back to the film, the short way round and no faster than its own moves.
      const lap = Math.round(turnAz / (2 * Math.PI)) * 2 * Math.PI;
      turnAz -= lap;
      easedAz -= lap;
      const pace = smooth(4, 6, idle) * dt;
      turnAz -= Math.sign(turnAz) * Math.min(0.3, 0.9 * Math.abs(turnAz)) * pace;
      turnEl -= Math.sign(turnEl) * Math.min(0.3, 0.9 * Math.abs(turnEl)) * pace;
    }
    [filmAz, filmEl] = [shot.azimuth, shot.elevation];
    turnEl = Math.min(STEEPEST - filmEl, Math.max(-STEEPEST - filmEl, turnEl));
    // Paused, there is no time to ease over: land where the hand is.
    const follow = playing ? 1 - Math.exp(-dt * 14) : 1;
    easedAz += (turnAz - easedAz) * follow;
    easedEl += (turnEl - easedEl) * follow;
    if (turnable !== (clock > CLEAR && !reduced))
      hero.toggleAttribute('data-turnable', (turnable = !turnable));
    const az = filmAz + easedAz;
    const elevation = Math.min(STEEPEST, Math.max(-STEEPEST, filmEl + easedEl));
    camera.position
      .set(
        Math.cos(elevation) * Math.cos(az),
        Math.sin(elevation),
        Math.cos(elevation) * Math.sin(az),
      )
      .multiplyScalar(shot.distance * fit);
    camera.position.x += shot.x;
    camera.position.y += shot.y;
    camera.lookAt(shot.x, shot.y, 0);
    camera.rotateZ(shot.roll);
    // The phase moves on every frame, so the steps in the blur never line up.
    render(clock, clock + EXPOSURE, at(QUALITY, quality)[1], (tick * 0.618034 + 0.5) % 1);
    if (failed) return;
    if (!live()) {
      el.dataset.live = '';
      if (toggle) toggle.hidden = reduced;
    }

    // Below 50 fps for the better part of a second: settle for less. Longer gaps are a hidden tab.
    slow = playing && gap > 20 && gap < 400 ? slow + gap : Math.max(0, slow - gap);
    if (tick > 40 && slow > 800) {
      slow = 0;
      if (quality < QUALITY.length - 1) {
        quality++;
        resize();
      } else setPaused(true); // too slow for film: hold the frame, and leave the play button to the visitor
    }
  }
  function wake() {
    if (running || !visible || failed) return;
    running = true;
    last = performance.now();
    void renderer.setAnimationLoop(frame);
  }
  function redraw() {
    dirty = true;
    wake();
  }
  function setPaused(value: boolean) {
    paused = value;
    slow = 0;
    toggle?.setAttribute('aria-label', paused ? 'Resume flight' : 'Pause flight');
    toggle?.toggleAttribute('data-paused', paused);
    redraw();
  }

  // Without the GPU the still comes back.
  const lost = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    lost.call(renderer, info);
    failed = true;
    void renderer.setAnimationLoop(null);
    delete el.dataset.live;
    turnable = false;
    hero.removeAttribute('data-turnable');
    if (toggle) toggle.hidden = true;
  };

  relight();
  resize();
  // Compiled off the main thread, so the page stays responsive while the still is up.
  renderer.setRenderTarget(beauty);
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  el.append(renderer.domElement);
  toggle?.addEventListener('click', () => setPaused(!paused));
  motion.addEventListener('change', () => {
    reduced = motion.matches;
    if (toggle) toggle.hidden = reduced || !live();
    redraw();
  });
  new MutationObserver(relight).observe(document.documentElement, {
    attributeFilter: ['data-theme'],
  });
  const sizer = new ResizeObserver(resize);
  sizer.observe(el);
  sizer.observe(perch);
  addEventListener('scroll', () => visible && redraw(), { passive: true });
  new IntersectionObserver((entries) => {
    visible = at(entries, entries.length - 1).isIntersecting;
    if (visible) redraw();
    else {
      running = false;
      void renderer.setAnimationLoop(null);
    }
  }).observe(el);
}
