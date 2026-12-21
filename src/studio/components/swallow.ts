import { departure, flightBeat } from './swallow-flight.ts';
import { makeEaves } from './swallow-eaves.ts';
import { buildSwallow, WING } from './swallow-model.ts';
import {
  MathUtils,
  DirectionalLight,
  HemisphereLight,
  Group,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';

export { WING };

// Bird space: x points toward the bill, y up and z toward the near wing.
const FOV = 24; // long lens: the near wing stays close to the far one in size, so the silhouette reads flat
/** Reads an index the caller already keeps in range. */
const at = <T>(list: readonly T[], i: number) => list[i] as T;
// Camera angles are degrees: negative elevation looks up, positive elevation looks down.
export const CAMERA = {
  previewTime: -1,
  drift: true,
  elevation: 1,
  azimuth: 25,
  flightPitch: -6,
  distance: 5.92,
  sharp: false, // debug panel only: draw with a 4.2 MP buffer cap instead of 2.4 MP
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function mount(el: HTMLElement) {
  const clouds = el.parentElement?.querySelector<HTMLElement>('.clouds');
  const canvas = document.createElement('canvas');
  el.append(canvas);
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  } catch {
    return; // no WebGL: the sky keeps its still poster
  }

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motion.matches;
  let paused = false;
  let failed = false;
  const toggle = document.querySelector<HTMLButtonElement>('[data-flight]');
  // A valid context can still reject a material. Never replace the still with a blank frame.
  renderer.debug.onShaderError = () => {
    failed = true;
    delete el.dataset.live;
    if (toggle) toggle.hidden = true;
  };
  canvas.addEventListener('webglcontextlost', () => {
    delete el.dataset.live;
    if (toggle) toggle.hidden = true;
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 16 / 9, 0.1, 60);
  const worldLight = new Vector3(0.4, 0.85, 1).normalize();
  const lightDirection = { value: new Vector3() };

  const flight = new Group();

  scene.add(flight);

  let visible = false;
  let dirty = true;
  let raf = 0;
  let last = 0;

  // Pointer motion adds a small amount of parallax to the tracking shot.
  let aimX = 0; // pointer across the viewport, -1..1
  let aimY = 0;
  let leanX = 0; // eased
  let leanY = 0;
  let breeze = 0; // gust raised by the pointer
  let px: number | null = null;
  let py = 0;
  const onPointer = (e: PointerEvent) => {
    if (reduced || paused) return;
    const nx = (e.clientX / innerWidth) * 2 - 1;
    const ny = (e.clientY / innerHeight) * 2 - 1;
    if (px !== null) breeze = Math.min(0.6, breeze + Math.hypot(nx - px, ny - py) * 0.5);
    px = aimX = nx;
    py = aimY = ny;
  };
  const onLeave = () => {
    aimX = 0;
    aimY = 0;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });
  document.documentElement.addEventListener('mouseleave', onLeave);
  const { bird, pose, update } = buildSwallow(lightDirection);
  const { roof, contact, dusk } = makeEaves(lightDirection);
  scene.add(roof);
  flight.add(bird);
  const sun = new DirectionalLight(0xfff6e3, 2);
  sun.position.copy(worldLight);
  const skyLight = new HemisphereLight(0xeaf6ff, 0xffe7c6, 1.5);
  scene.add(sun, skyLight);
  const focus = new Vector3();
  let elapsed = 0;

  function compose(t: number, dt: number) {
    const shot = departure(t);
    const { seconds, track, advance, height } = shot;
    const k = 1 - Math.exp(-dt * 3);
    leanX += (aimX - leanX) * k;
    leanY += (aimY - leanY) * k;
    breeze = Math.max(0, breeze - dt * 0.6);
    const gust = track * (0.32 + 0.21 * Math.sin(t * 1.25) + breeze * 0.6);
    const cycle = flightBeat(t, WING.beat);
    const beat = WING.freeze
      ? 1 + WING.phase
      : WING.always && track === 1
        ? seconds / WING.beat
        : cycle.beat;
    pose(beat, gust, t, cycle.count, shot);
    el.toggleAttribute('data-airborne', seconds > 0);
    // Drift the distant clouds more slowly than the roof. The fixed haze
    // keeps the type legible as the camera gains altitude.
    if (clouds) {
      const climb = MathUtils.smoothstep(seconds, 0, 2.65);
      const x = -climb * (6 + 5 * Math.sin(seconds * 0.23));
      const y = climb * (8 + 3 * Math.sin(seconds * 0.36));
      clouds.style.transform = climb ? `translate3d(${x}%,${y}%,0) scale(${1 + 0.13 * climb})` : '';
    }
    roof.visible = seconds < 1.6;
    roof.position.set(-advance, -height, 0);
    contact.value = 1 - MathUtils.smoothstep(seconds, 0, 0.19);
    // The opening follows the push off the tiles. During the climb the
    // lens pulls back to admit the whole wingbeat. The roof stays behind.
    const pull = MathUtils.smoothstep(t, 2.734, 3.555);
    const launch = MathUtils.smoothstep(t, 3.02, 3.52) * (1 - track);
    // Settle into a shallow dive after the feet clear the tile. Keep the
    // head to the right and both wings visible throughout the glide.
    const side = shot.clear;
    flight.rotation.z = MathUtils.degToRad(CAMERA.flightPitch) * side;
    flight.position.set(
      0.105 * launch + 0.071 * track * Math.sin(seconds * 0.91),
      0.048 * launch + 0.03 * track * Math.sin(0.87 * seconds),
      0.045 * track * Math.sin(0.52 * seconds),
    );
    const drift = CAMERA.drift ? track : 0;
    const az =
      lerp(0.38, MathUtils.degToRad(CAMERA.azimuth), pull) +
      drift * (0.032 * Math.sin(seconds * 0.53) + 0.04 * leanX);
    const elev =
      lerp(0.056, MathUtils.degToRad(CAMERA.elevation), side) +
      drift * (0.026 * leanY + 0.023 * Math.sin(seconds * 0.68));
    const narrow = 1 - MathUtils.smoothstep(camera.aspect, 1, 1.82);
    const distance =
      lerp(3.22 + 1.28 * narrow, 6.98, pull) +
      track * (CAMERA.distance - 6.98) +
      drift * 0.1 * Math.sin(seconds * 1.23);
    // Allow for the upstroke under the title on wider screens.
    focus.set(
      lerp(-0.035 - 0.186 * narrow, -0.178, pull),
      lerp(-0.078, 0.189, pull) + lerp(0.122, 0.035, narrow) * side,
      0,
    );
    camera.position
      .set(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev))
      .multiplyScalar(distance)
      .add(focus);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    lightDirection.value.copy(worldLight).transformDirection(camera.matrixWorldInverse);
  }
  function draw(dt: number) {
    const time = CAMERA.previewTime >= 0 ? CAMERA.previewTime : reduced ? 0 : elapsed;
    compose(time, dt);
    renderer.render(scene, camera);
    dirty = false;
  }
  function frame(now: number) {
    raf = 0;
    if (!visible) return;
    const dt = Math.min((now - last) / 1000, 0.09);
    last = now;
    if (failed || renderer.getContext().isContextLost()) return;
    const playing = !paused && !reduced && CAMERA.previewTime < 0;
    if (playing && 'live' in el.dataset) elapsed += dt;
    if (playing || dirty) {
      draw(playing ? dt : 0);
      if (failed) return;
      if (!('live' in el.dataset)) {
        el.dataset.live = '';
        if (toggle) toggle.hidden = reduced;
      }
    }
    if (playing) raf = requestAnimationFrame(frame);
  }

  function requestFrame() {
    if (!visible || raf || failed) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  toggle?.addEventListener('click', () => {
    paused = !paused;
    toggle.setAttribute('aria-label', paused ? 'Resume flight' : 'Pause flight');
    toggle.toggleAttribute('data-paused', paused);
    el.toggleAttribute('data-paused', paused);
    if (!paused) requestFrame();
  });
  motion.addEventListener('change', () => {
    reduced = motion.matches;
    dirty = true;
    if (toggle) toggle.hidden = reduced || !('live' in el.dataset);
    requestFrame();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    dirty = true;
    requestFrame();
  });

  function applyTheme() {
    const cs = getComputedStyle(document.documentElement);
    const css = (name: string) => cs.getPropertyValue(name).trim();
    update(css);
    dusk.value = document.documentElement.dataset.theme === 'dark' ? 1 : 0;
    sun.intensity = 2 - dusk.value * 0.7;
    dirty = true;
    requestFrame();
  }
  applyTheme();
  const themeWatch = new MutationObserver(applyTheme);
  themeWatch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener('change', applyTheme);

  // Development only: `?wing` in the URL opens a panel of live sliders for the WING parameters.
  // Vite drops this branch, and the module behind it, from production builds.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('wing')) {
    import('./swallow-debug').then((m) => m.mountWingDebug(WING, CAMERA, () => {
      applyTheme();
      resize();
    }));
  }

  function resize() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    // Bound the backing buffer on Retina displays even though the sky spans the window.
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt((CAMERA.sharp ? 4200000 : 2400000) / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Fit the wings across a portrait screen, and by height on a wide screen.
    camera.zoom = Math.min(0.89, camera.aspect / 1.13);
    camera.filmOffset = -1.15;
    camera.updateProjectionMatrix();
    // setSize clears the canvas. Redraw now, before this frame paints, so a resize never shows a blank frame.
    if (visible && !failed && 'live' in el.dataset && !renderer.getContext().isContextLost()) draw(0);
    else dirty = true;
    requestFrame();
  }
  resize();
  const sizer = new ResizeObserver(resize);
  sizer.observe(el);

  const watcher = new IntersectionObserver((entries) => {
    visible = at(entries, entries.length - 1).isIntersecting;
    requestFrame();
  });
  watcher.observe(el);
}
