// Renders two pictures of the homepage's sky to public/sky/*.webp: the still frame (the one reduced
// motion shows), the poster until three.js has drawn its first frame; and the stamp by the contact
// section, the bird gliding, seen from above.
// Needs Google Chrome, cwebp and a running site:
//   npm run build && npm run preview -- --port 4322   (in another shell)
//   npm run sky-poster -- http://localhost:4322
// Re-run whenever the bird, the sky or the hero's layout change.
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const site = process.argv[2] ?? 'http://localhost:4322';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const out = path.resolve(import.meta.dirname, '..', 'public', 'sky');
const port = 9333;

// The hero at common desktop, tablet and phone sizes, as SwallowSky.astro picks them.
const shapes = [
  { name: 'wide', width: 1440, height: 900 },
  { name: 'medium', width: 900, height: 1100 },
  { name: 'narrow', width: 400, height: 740 },
];
// Seconds into the film, and the part of the wide light frame to keep: cloud upper left, blue lower right.
const stamp = { at: 7, clip: { x: 238, y: 240, width: 820, height: 529, scale: 1 } };

const profile = await mkdtemp(path.join(tmpdir(), 'sky-poster-'));
const browser = spawn(chrome, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  'about:blank',
]);
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await new Promise((r) => setTimeout(r, 200));
    target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }) // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request -- local Chrome DevTools endpoint on 127.0.0.1
      .then((r) => r.json())
      .catch(() => undefined);
  }
  if (!target) throw new Error('Chrome did not start');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      const onMessage = ({ data }) => {
        const msg = JSON.parse(data);
        if (msg.id !== n) return;
        ws.removeEventListener('message', onMessage);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result);
      };
      ws.addEventListener('message', onMessage);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) =>
    (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
      .value;

  const shoot = async (name, clip) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip }) });
    const png = path.join(profile, `${name}.png`);
    await writeFile(png, Buffer.from(data, 'base64'));
    const webp = path.join(out, `swallow-${name}.webp`);
    execFileSync('cwebp', ['-quiet', '-q', '82', png, '-o', webp]);
    console.log(path.relative(process.cwd(), webp));
  };

  /** Loads the homepage with nothing but the sky showing, and waits for the bird. */
  const open = async ({ name, width, height }, theme, motion) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-motion', value: motion },
        { name: 'prefers-color-scheme', value: theme },
      ],
    });
    const loaded = new Promise((resolve) => {
      const onLoad = ({ data }) => {
        if (JSON.parse(data).method !== 'Page.loadEventFired') return;
        ws.removeEventListener('message', onLoad);
        resolve();
      };
      ws.addEventListener('message', onLoad);
    });
    await send('Page.navigate', { url: `${site}/` });
    await loaded;
    // The words and buttons keep their places, unseen: they decide where the bird flies.
    const drawn = await evaluate(`new Promise((resolve) => {
      const style = document.createElement('style');
      style.textContent = 'body * { visibility: hidden !important; animation: none !important }' +
        ' .sky canvas { visibility: visible !important; transition: none !important }' +
        ' html { overflow: hidden }';
      document.head.append(style);
      const t0 = Date.now();
      (function wait() {
        if ('live' in document.querySelector('.sky').dataset) resolve(true);
        else if (Date.now() - t0 > 15000) resolve(false);
        else {
          window.stepFilm?.(1);
          setTimeout(wait, 50);
        }
      })();
    })`);
    if (!drawn) throw new Error(`the swallow never drew (${theme}, ${name})`);
  };
  const settle = () => new Promise((r) => setTimeout(r, 500));

  await mkdir(out, { recursive: true });
  await send('Page.enable');
  for (const theme of ['light', 'dark']) {
    for (const shape of shapes) {
      await open(shape, theme, 'reduce');
      await settle();
      await shoot(`${shape.name}-${theme}`);
    }
  }

  // The stamp's film runs on a clock stepped by hand, so it always stops on the same frame.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{
      let now = 0;
      let queue = [];
      performance.now = () => now;
      window.requestAnimationFrame = (run) => queue.push(run);
      window.cancelAnimationFrame = () => {};
      window.stepFilm = (frames) => {
        for (let i = 0; i < frames; i++) {
          now += 1000 / 60;
          const due = queue;
          queue = [];
          for (const run of due) run(now);
        }
      };
    }`,
  });
  await open(shapes[0], 'light', 'no-preference');
  await evaluate(`stepFilm(${stamp.at * 60})`);
  await settle();
  await shoot('stamp', stamp.clip);
  ws.close();
} finally {
  const exited = new Promise((r) => browser.once('exit', r));
  browser.kill();
  await exited; // Chrome keeps writing its profile until it exits
  await rm(profile, { recursive: true, force: true });
}
