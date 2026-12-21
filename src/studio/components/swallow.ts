import { makeClouds } from './swallow-clouds.ts';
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
  const camera = new PerspectiveCamera(FOV, 16 / 9, 0.1, 4000); // far enough for the generated clouds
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

  // Once the eave is out of the shot the camera can be turned by hand: drag, or swipe sideways, on any
  // part of the hero that is not a link or a button. A full turn takes about one viewport of travel.
  // Vertical swipes are left to the page (`touch-action: pan-y` on the hero), so a finger turns the
  // shot around the bird and a mouse can also tilt it.
  const hero = el.closest<HTMLElement>('.hero');
  const wind = el.querySelector<HTMLElement>('.wind');
  let turnAz = 0, // where the hand has put the camera, radians from the tracking shot
    turnEl = 0,
    orbitAz = 0, // eased toward it
    orbitEl = 0,
    turnable = false,
    held = -1,
    lastX = 0, // Safari reports no movementX for a finger, so the travel is measured here
    lastY = 0,
    heading = 2; // the bird's travel across the screen, +1 left to right; 2 forces the first write
  hero?.addEventListener('pointerdown', (e) => {
    if (!turnable || flying || !e.isPrimary || e.button > 0) return;
    if ((e.target as Element).closest('a, button, input, select, textarea')) return;
    held = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    hero.setPointerCapture(held);
    hero.toggleAttribute('data-turning', true);
    if (e.pointerType === 'mouse') e.preventDefault(); // no text selection while turning
  });
  hero?.addEventListener('pointermove', (e) => {
    if (e.pointerId !== held) return;
    turnAz -= ((e.clientX - lastX) / innerWidth) * Math.PI * 2;
    if (e.pointerType === 'mouse') turnEl += ((e.clientY - lastY) / innerHeight) * Math.PI;
    lastX = e.clientX;
    lastY = e.clientY;
    dirty = true;
    requestFrame();
  });
  const release = (e: PointerEvent) => {
    if (e.pointerId !== held) return;
    held = -1;
    hero?.removeAttribute('data-turning');
  };
  hero?.addEventListener('pointerup', release);
  hero?.addEventListener('pointercancel', release);

  // Taking over: the visitor flies the swallow. swallow-game.ts holds the flight itself and loads on
  // the first take-over; here are the controls, the chase camera and the hand-over each way.
  //   steer   move the pointer (or a finger) off the middle of the screen, or the arrow keys
  //   flap    hold the mouse button or Space; a finger held high, or a second finger
  //   leave   Escape, or the Hand back button
  const takeover = hero?.querySelector<HTMLButtonElement>('[data-takeover]');
  const flightUi = hero?.querySelector<HTMLElement>('[data-flight-ui]');
  const glideOut = flightUi?.querySelector<HTMLElement>('[data-glide]');
  const bestOut = flightUi?.querySelector<HTMLElement>('[data-best]');
  let game: ReturnType<typeof import('./swallow-game.ts').makeGame> | undefined;
  let flying = false,
    hand = 0, // 0 the tracking shot has the bird, 1 the visitor does; eased between
    lens = -1, // the `hand` the projection was last set for
    baseZoom = 1,
    stickX = 0, // pointer: -1 left to 1 right, and -1 down to 1 up
    stickY = 0,
    pressed = false,
    fingers = 0,
    chaseYaw = 0,
    chasePitch = 0,
    shownGlide = -1,
    shownBest = -1;
  const keys = new Set<string>();
  const chase = new Vector3(),
    ahead = new Vector3();
  const stick = (e: PointerEvent) => {
    const dead = (v: number) =>
      MathUtils.clamp(Math.sign(v) * Math.max(0, Math.abs(v) - 0.06) * 1.7, -1, 1);
    stickX = dead((e.clientX / innerWidth) * 2 - 1);
    stickY = dead(1 - (e.clientY / innerHeight) * 2);
  };
  window.addEventListener('pointermove', (e) => flying && stick(e), { passive: true });
  hero?.addEventListener('pointerdown', (e) => {
    if (!flying || (e.target as Element).closest('a, button')) return;
    if (e.pointerType === 'mouse') pressed = true;
    else fingers++;
    stick(e);
    e.preventDefault();
  });
  const lift = (e: PointerEvent) => {
    if (!flying) return;
    if (e.pointerType === 'mouse') pressed = false;
    else if ((fingers = Math.max(0, fingers - 1)) === 0) stickX = stickY = 0; // a lifted finger flies level
  };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);
  const FLIGHT_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '];
  window.addEventListener('keydown', (e) => {
    if (!flying) return;
    if (e.key === 'Escape') handBack();
    else if (FLIGHT_KEYS.includes(e.key)) keys.add(e.key);
    else return;
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key));
  async function takeOver() {
    if (flying || !turnable) return;
    if (!game) {
      game = (await import('./swallow-game.ts')).makeGame();
      scene.add(game.wind);
    }
    game.start(clouds.place);
    chaseYaw = chasePitch = stickX = stickY = fingers = 0;
    pressed = false;
    keys.clear();
    flying = true;
    clouds.close(true);
    if (paused) toggle?.click();
    hero?.toggleAttribute('data-flying', true);
    if (flightUi) flightUi.hidden = false;
    // The whole first screen is the sky while the visitor flies; the page waits underneath.
    scrollTo(0, 0);
    document.documentElement.style.overflow = 'hidden';
    requestFrame();
  }
  function handBack() {
    if (!flying || !game) return;
    flying = false;
    clouds.close(false);
    // Unwind whole turns, so the bird eases back the short way to its heading.
    const turns = Math.round(game.flight.yaw / (2 * Math.PI)) * 2 * Math.PI;
    game.flight.yaw -= turns;
    chaseYaw -= turns;
    hero?.removeAttribute('data-flying');
    if (flightUi) flightUi.hidden = true;
    document.documentElement.style.overflow = '';
    takeover?.focus();
  }
  takeover?.addEventListener('click', takeOver);
  flightUi?.querySelector('[data-handback]')?.addEventListener('click', handBack);
  const { bird, pose, update } = buildSwallow(lightDirection);
  const { roof, contact, dusk } = makeEaves(lightDirection);
  scene.add(roof);
  flight.add(bird);
  flight.rotation.order = 'YZX'; // heading, then climb, then bank
  const sun = new DirectionalLight(0xfff6e3, 2);
  sun.position.copy(worldLight);
  const skyLight = new HemisphereLight(0xeaf6ff, 0xffe7c6, 1.5);
  scene.add(sun, skyLight);
  const focus = new Vector3();
  let elapsed = 0;
  let airborne = false;
  const clouds = makeClouds(renderer, lightDirection, worldLight);
  scene.add(clouds.backdrop);

  function compose(t: number, dt: number) {
    const shot = departure(t);
    const { seconds, track, advance, height } = shot;
    const k = 1 - Math.exp(-dt * 3);
    leanX += (aimX - leanX) * k;
    leanY += (aimY - leanY) * k;
    breeze = Math.max(0, breeze - dt * 0.6);
    const gust = track * (0.32 + 0.21 * Math.sin(t * 1.25) + breeze * 0.6);
    if (dt > 0) hand += ((flying ? 1 : 0) - hand) * (1 - Math.exp(-dt * 3.5));
    if (!flying && hand < 0.002) hand = 0;
    if (flying && game) {
      const turn = stickX + (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      const climb = stickY + (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      const flap = pressed || keys.has(' ') || fingers > 1 || (fingers > 0 && stickY > 0.45);
      game.step(
        MathUtils.clamp(turn, -1, 1),
        MathUtils.clamp(climb, -1, 1),
        flap,
        WING.beat,
        dt,
        hand,
        dusk.value,
      );
      const glide = Math.round(game.glided),
        best = Math.round(game.best);
      if (glideOut && glide !== shownGlide) glideOut.textContent = String((shownGlide = glide));
      if (bestOut && best !== shownBest) bestOut.textContent = String((shownBest = best));
    } else if (game) game.step(0, 0, false, WING.beat, 0, hand, dusk.value);
    const cycle = flying && game ? game.wing : flightBeat(t, WING.beat);
    const beat = WING.freeze
      ? 1 + WING.phase
      : WING.always && track === 1
        ? seconds / WING.beat
        : cycle.beat;
    pose(beat, gust, t, cycle.count, cycle.glide, shot);
    if (airborne !== seconds > 0) el.toggleAttribute('data-airborne', (airborne = seconds > 0));
    // The clouds stream past at their own depths. The page's fixed haze keeps the type legible.
    clouds.travel(
      advance,
      seconds,
      flying && game ? chase.set(game.flight.x, game.flight.y, game.flight.z) : undefined,
    );
    clouds.titled.value = 1 - hand;
    roof.visible = seconds < 1.6;
    if (turnable !== (!roof.visible && !reduced)) {
      hero?.toggleAttribute('data-turnable', (turnable = !roof.visible && !reduced));
      if (takeover) takeover.hidden = !turnable;
    }
    if (!turnable || flying) turnAz = turnEl = 0;
    // Follow the hand closely; when the film is paused there is no time step, so land on it at once.
    const follow = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
    orbitAz += (turnAz - orbitAz) * follow;
    orbitEl += (turnEl - orbitEl) * follow;
    roof.position.set(-advance, -height, 0);
    contact.value = 1 - MathUtils.smoothstep(seconds, 0, 0.19);
    // The opening follows the push off the tiles. During the climb the
    // lens pulls back to admit the whole wingbeat. The roof stays behind.
    const pull = MathUtils.smoothstep(t, 2.734, 3.555);
    const launch = MathUtils.smoothstep(t, 3.02, 3.52) * (1 - track);
    // Settle into a shallow dive after the feet clear the tile. Keep the
    // head to the right and both wings visible throughout the glide.
    const side = shot.clear;
    // Flown by hand, the bird banks, turns and climbs as the flight says; `hand` eases it in and out.
    const flown = game?.flight;
    flight.rotation.set(
      hand * (flown?.roll ?? 0),
      hand * (flown?.yaw ?? 0),
      MathUtils.degToRad(CAMERA.flightPitch) * side + hand * (flown?.pitch ?? 0),
    );
    flight.position.set(
      0.105 * launch + 0.071 * track * Math.sin(seconds * 0.91),
      0.048 * launch + 0.03 * track * Math.sin(0.87 * seconds),
      0.045 * track * Math.sin(0.52 * seconds),
    );
    const drift = CAMERA.drift ? track : 0;
    const az =
      lerp(0.38, MathUtils.degToRad(CAMERA.azimuth), pull) +
      drift * (0.032 * Math.sin(seconds * 0.53) + 0.04 * leanX) +
      orbitAz;
    // Short of straight up or down, where the horizon would spin.
    const tilt = lerp(0.056, MathUtils.degToRad(CAMERA.elevation), side);
    turnEl = MathUtils.clamp(turnEl, -1.2 - tilt, 1.2 - tilt);
    const elev = tilt + drift * (0.026 * leanY + 0.023 * Math.sin(seconds * 0.68)) + orbitEl;
    // The streaks of wind on the page run against the bird: reversed from its far side, gone head-on.
    const across = Math.round(Math.cos(az) * (1 - hand) * 20) / 20;
    if (wind && across !== heading) {
      heading = across;
      wind.style.setProperty('--across', String(across));
    }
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
    if (hand > 0 && flown) {
      // The chase: behind and a little above, swinging round after the bird a moment late.
      if (dt > 0) {
        chaseYaw += (flown.yaw - chaseYaw) * (1 - Math.exp(-dt * 4.5));
        chasePitch += (flown.pitch * 0.55 - chasePitch) * (1 - Math.exp(-dt * 3.5));
      }
      ahead.set(
        Math.cos(chaseYaw) * Math.cos(chasePitch),
        Math.sin(chasePitch),
        -Math.sin(chaseYaw) * Math.cos(chasePitch),
      );
      camera.position.lerp(
        chase
          .copy(ahead)
          .multiplyScalar(-6)
          .setY(chase.y + 1.5),
        hand,
      );
      focus.lerp(
        chase
          .copy(ahead)
          .multiplyScalar(3)
          .setY(chase.y + 0.3),
        hand,
      );
    }
    if (lens !== hand) {
      // A long lens for the portrait, a wider one from behind, where it is the sky that moves.
      lens = hand;
      camera.fov = lerp(FOV, 46, hand);
      camera.zoom = lerp(baseZoom, 1, hand);
      camera.filmOffset = lerp(-1.15, 0, hand);
      camera.updateProjectionMatrix();
    }
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    lightDirection.value.copy(worldLight).transformDirection(camera.matrixWorldInverse);
  }
  function draw(dt: number) {
    const time = CAMERA.previewTime >= 0 ? CAMERA.previewTime : reduced ? 0 : elapsed;
    compose(time, dt);
    clouds.render(camera);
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
    clouds.fade.value = playing ? Math.min(1, clouds.fade.value + dt / 0.8) : 1;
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
    dusk.value = clouds.dusk.value = document.documentElement.dataset.theme === 'dark' ? 1 : 0;
    sun.intensity = 2 - dusk.value * 0.7;
    clouds.backdrop.visible = !('poster' in el.dataset); // scripts/sky-poster.mjs shoots the still without them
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
    import('./swallow-debug').then((m) =>
      m.mountWingDebug(WING, CAMERA, () => {
        applyTheme();
        resize();
      }),
    );
  }

  function resize() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    // Bound the backing buffer on Retina displays even though the sky spans the window.
    renderer.setPixelRatio(
      Math.min(devicePixelRatio, 2, Math.sqrt((CAMERA.sharp ? 4200000 : 2400000) / (w * h))),
    );
    renderer.setSize(w, h, false);
    clouds.resize(canvas.width, canvas.height);
    camera.aspect = w / h;
    // Fit the wings across a portrait screen, and by height on a wide screen.
    baseZoom = Math.min(0.89, camera.aspect / 1.13);
    lens = -1; // compose() sets the projection, for the tracking shot or the chase
    // setSize clears the canvas. Redraw now, before this frame paints, so a resize never shows a blank frame.
    if (visible && !failed && 'live' in el.dataset && !renderer.getContext().isContextLost())
      draw(0);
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
