# yanerapps.com

The **Yaner Apps** site: the studio home page, each app's privacy policy and support page, and GPS-Go's product site under `/gps-go`. Built with [Astro](https://astro.build), fully static.

## Develop

Node 26 or later (`.node-version` pins the major version for Cloudflare builds).

```sh
npm install
npm run dev           # http://localhost:4321
npm run check         # astro check, then tsc
npm run lint          # eslint
npm run format:check  # prettier
npm test              # node --test
npm run build         # check, then a static build in dist/
```

Every commit passes `check`, `lint`, `format:check`, `test` and `build`. The tooling matches the PingDeck product site, with one difference: Prettier leaves `.astro` files alone, because `prettier-plugin-astro` pads inline elements with whitespace, which changes how text around links renders.

## Architecture

| Path                   | What lives there                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/pages/`           | Routes only. `/<app>/privacy` and `/<app>/support` exist for every app                                                                                        |
| `src/studio/`          | The studio's look: `layouts/Layout.astro`, `styles/studio.css`, and the swallow in `components/`                                                              |
| `src/apps/registry.ts` | The studio's name, email and URL, and each app's name and Play listing, written once and read by every page                                                   |
| `src/apps/<app>/`      | An app's own product site: components, data, layout, scripts, styles and images                                                                               |
| `src/lib/`             | What both looks share: `SeoHead.astro` (title, description, canonical, Open Graph), `ThemeBoot.astro` and `theme.ts`, `paths.ts` (with its tests) and `at.ts` |

- **URLs drop trailing slashes.** `trailingSlash: 'never'` and `build.format: 'file'` here, `html_handling: drop-trailing-slash` on Cloudflare. Write every link without one; `cleanPath()` in `src/lib/paths.ts` gives a page its published path.
- **English only.** There are no translated pages; `public/_redirects` sends the former `/zh-hans/*` and `/zh` addresses to their English pages.
- **Theme**: `ThemeBoot.astro` sets `data-theme` on `<html>` before first paint, and `initTheme()` in `src/lib/theme.ts` wires every `[data-theme-toggle]`. Only a choice that differs from the system theme is stored (`localStorage` key `theme`), so it carries across the studio and the app pages, and switching back to the system theme follows it again.
- **Navigation** is plain page loads; there is no client router.
- **Home page showcase**: the studio home page lists every app that has a `showcase` entry and a `playStoreUrl` in `src/apps/registry.ts`, in registry order; the first one gets the large tile. A new app also needs its phone capture, alt text and ground color in `tiles` in `src/studio/components/AppShowcase.astro`; the build stops with a message if that entry is missing.
- `compressHTML` is off: Astro 7's compressor drops the space where a line break comes before an inline element.

## Deploy — Cloudflare Workers static assets

`wrangler.jsonc` serves `dist/` as static assets with `drop-trailing-slash` and the `404-page` fallback. Connect the repository under Workers & Pages (Workers Builds) with the build command `npm run build` and the deploy command `npx wrangler deploy`, then add the custom domain `yanerapps.com`.

## GPS-Go product pages

Every `/gps-go` page, privacy and support included, keeps GPS-Go's own look: it uses `src/apps/gps-go/layouts/Base.astro`, not the studio layout. Long documents on either layout take their styles and contents list from `src/lib/ui/ProseToc.astro` (`prose.css`). The footer's first line, "Designed by Yaner Apps. More apps →", leads back to the studio. `base` in `src/apps/gps-go/data/site.ts` is `/gps-go`, so a link is `${base}/guide`.

- **Google Play**: `playStoreUrl` for `gps-go` in `src/apps/registry.ts` is the listing every call to action links to, including the studio home pages, and the product page's structured data gives it as `installUrl`. Set it to `null` and the product pages say "Coming soon to Google Play" while the home pages drop the button.

### How the pages are put together

| Page                   | File                           | Sections                                                                                                       |
| ---------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Home, `/gps-go`        | `src/pages/gps-go/index.astro` | Hero, 01 Why, 02 Features, 03 How it works, 04 Honest, Closing                                                 |
| Guide, `/gps-go/guide` | `src/pages/gps-go/guide.astro` | Its own contents list, then 01 Setup, 02 Mock a place, 03 Joystick, 04 Routes, 05 Library, 06 Realism, Closing |
| FAQ, `/gps-go/faq`     | `src/pages/gps-go/faq.astro`   | FAQ, Closing                                                                                                   |

Every page uses `src/apps/gps-go/layouts/Base.astro`, which takes the page's title and description and adds the app's structured data on the home page only. A section brings its own script, so a page ships only the scripts of the sections on it.

| Section                              | Component          | Content                                                                                                                                                                                                                                  |
| ------------------------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hero                                 | `Hero.astro`       | Headline, lede, the one Play button and Read the guide on the left, in the site's own type and buttons; on the right the store feature graphic's three crops of real captures, light or dark to match the site theme. Stacks below 900px |
| Why                                  | `Why.astro`        | Without / with GPS-Go for the three audiences the store listing names                                                                                                                                                                    |
| Features                             | `Features.astro`   | Four cards (Pick, Routes, Joystick, Library) with cropped app screenshots and links to their guide chapters; the Pick card lists accepted input. Then "And the rest"                                                                     |
| How it works                         | `HowItWorks.astro` | Read-only Svelte Flow diagram of the three location providers; the Astro content remains available while the canvas loads and without JavaScript                                                                                         |
| Honest                               | `Honest.astro`     | What GPS-Go does with data and what apps can tell, matching the listing's Good to know                                                                                                                                                   |
| Closing                              | `Closing.astro`    | Every page ends on one band: the Play button, the setup guide and the developer's email                                                                                                                                                  |
| Tour                                 | `Tour.astro`       | Used twice, for `pointChapters` and `routeChapters` in `data/tour.ts`, in the order of the app's quickstart; sticky phone and scroll-driven highlights on desktop, static annotated crops on mobile (`scripts/tour.ts`)                  |
| Joystick                             | `Anatomy.astro`    | Overlay parts from `data/anatomy.ts` (`scripts/anatomy.ts`)                                                                                                                                                                              |
| Setup (guide), Library, Realism, FAQ | one component each | Copy lives next to the markup; FAQ in `data/faq.ts`                                                                                                                                                                                      |

- All content is in the HTML. With JavaScript off, the provider cards remain readable, and the tour and joystick parts render as plain lists. The provider diagram loads Svelte Flow when it enters the viewport; its visual canvas is hidden from assistive technology in favor of the static content.
- Look: neutral light and dark surfaces, system fonts, a mono `01 · Why` kicker and a gradient heading per section, and one accent, the launcher icon's pin green (`#8cc152` in dark mode, darkened to `#3f7a1a` in light mode so it passes as text). Tokens live in `src/apps/gps-go/styles/global.css`.
- Motion is CSS only: `.reveal` blocks fade up once as they scroll in (an `IntersectionObserver` in `Base.astro`), the tour crossfades its screenshots, the spotlight glides between parts, and the provider diagram animates the flow of location data. `prefers-reduced-motion` turns all of it off.
- The header toggle uses the site-wide theme (see Architecture): the choice carries between the studio and GPS-Go pages. `scripts/theme.ts` keeps the toggle's state and the browser theme colour in sync.
- At widths up to 860px, the header keeps the brand and theme toggle and shows a native disclosure menu for Home, Why, Features, How it works, Guide, FAQ, Privacy and Support. The current page is marked. Escape, outside clicks and link selection close it; keyboard focus can leave the menu without a trap, and leaving closes it. The trigger keeps its visible "Menu" name and reports state through `aria-expanded`. Switching to desktop closes the disclosure and moves focus from the hidden menu to the brand. The links remain usable without JavaScript.

### Screenshots

`src/apps/gps-go/assets/showcase/` holds the Places, running-map and joystick captures behind the store feature graphic (`gps-go/captures/phone/feature-*` in app-assets, `~/Developer/yanerapps-studio/shared/app-assets`), cut to the part each card shows and saved at 2x as WebP. PingDeck's `src/apps/pingdeck/assets/screens/` come the same way from `pingdeck/captures/phone/`: whole screens at 1080 × 2340, plus crops of the notification shade, the latency chart, the top of the dashboard and the Overview widget. The captures are local only: app-assets does not commit `captures/`, so they exist only where someone ran `store-kit capture` in that app's app-assets folder (old ones are in the private repo shichen35/app-assets-archive). `scripts/store-crops.sh` cuts all of them, with each crop listed at the top; it checks every capture first and, if one is missing, names it and stops before writing anything. Re-run it after store-kit recaptures, and re-measure a crop (and the hero card size in `Hero.astro`) when that screen's layout changed.

Everything in `src/apps/gps-go/assets/screens/` comes as a `-light` / `-dark` pair captured from the app itself on the `Galaxy_S26` emulator (1080 × 2340, 420 dpi), and `Screenshot` / `PhoneFrame` take the pair as `src` and `dark` and show the one that matches the site theme. The `GuideScreenshots` instrumented test in the GPS-Go repository (`app/src/androidTest/.../store/`) drives every scene by itself, on the store demo backup with metric units, and cuts the parts the guide shows (the joystick window, settings rows, list pages) from the live layout.

1. `scripts/gps-go/capture-guide.sh` runs that test through store-kit (`uv tool install --editable ~/Developer/yanerapps-studio/shared/store-kit`, once): it builds the `-PstoreDemo=true` app, boots the AVD if needed, sets the demo status bar (9:41, full battery) and puts every device setting back afterwards. Each scene is shot in the light theme, then the system switches to dark and shoots it again, so the pair shares one layout and the hotspots fit both. Raw PNGs go to `scripts/gps-go/captures/guide/` (git-ignored); a failed run leaves `_failure.png` there and the log next to it. Run store-kit's `galaxy-avd-setup.sh` on the AVD once first.
2. `scripts/gps-go/guide-images.sh` converts them into `src/apps/gps-go/assets/screens/`.

When the app's UI changes, fix the scene in `GuideScreenshots`, not the crop here.

Hotspot rectangles in `src/apps/gps-go/data/tour.ts` and `src/apps/gps-go/data/anatomy.ts` are percentages of the image, so re-measure them if the layout on screen changed.

`public/gps-go/og.png` (1200 × 630) and `public/gps-go/apple-touch-icon.png` are generated from the same assets and the launcher icon in `doc/assets/app-icon.svg` in the GPS-Go repository.

### Copy

Product terms follow the app's strings (`app/src/main/res/values/strings.xml`) and `CONTEXT.md` in the GPS-Go repository. The site follows the store listing's scene rules in the first paragraph of `doc/release/store-listing.md` and the word lists in `doc/release/app-naming-and-tags.md` §5: write only the scenes the listing writes, and name no third-party apps or games beyond the map apps GPS-Go accepts shares from. Facts on the page match the listing's Good to know.

## OG image

`public/og.png` is generated by `npm run og` (renders an inline SVG via resvg; fetches Instrument Sans TTF on first run and caches it in `scripts/fonts/`). Re-run only if the wordmark or tagline changes.

## Barn swallow

The bird, the eave and the sky are procedural three.js: WebGPU, with WebGL 2 as the fallback. The source files live in `src/studio/components/` and work in centimeters, x forward, y up, z to the bird's right.

- `swallow-anatomy.ts` holds the body's shape, its colors and the scatter of contour feathers.
- `swallow-flight.ts` is the film as a function of time: the rest on the eave, the push after about three seconds, then a loop of wingbeats and glides keyed from a reference video.
- `swallow-rig.ts` turns a pose into one transform per wing and tail feather.
- `swallow-feather.ts` is the feather's geometry and material. `swallow-bird.ts` assembles the bird, its head and its legs.
- `swallow-perch.ts` gives the tile's crown to both the roof (`swallow-eaves.ts`) and the feet, and folds the legs: bones of fixed length, bent back at the ankle.
- `swallow-sky.ts` draws the sky and its clouds, by day and, in the dark theme, by night.
- `swallow-camera.ts` is the camera as a function of time: level and further off while the wings beat, closer and from above or below, in turn, while they glide. Its keys are timed to the flight loop, so change the two together.
- `swallow.ts` runs the light, playback and the visitor's hand on the camera. A frame adds up several sub-frames spread over the shutter time, which gives motion blur and anti-aliasing together. A slow machine steps down in resolution and sub-frames, and at the last step the film pauses.

`SwallowSky.astro` marks two boxes: `.sky`, which the canvas fills, and `.perch`, the space the layout leaves for the bird. Behind the page's words the sky fades into the page color inside the shader, so the bird itself stays clear. Dragging turns the shot once the eave is out of view; four seconds after the hand lets go, the camera eases back to its own path. Pausing or leaving the viewport stops the clock. Reduced motion shows the perch.

`npm test` checks that the pose never jumps, from the perch through the loop's seam, that the legs fold without stretching, that the camera turns gently and stays clear of raised wings, and that the wings mirror each other.

The home page shows a still of the perch until the live model renders, and keeps it if JavaScript or the GPU is unavailable. Regenerate the stills (wide, medium and narrow in both themes, and the stamp in the contact section, a glide seen from above seven seconds into the film) after changing the bird, the sky or the hero's layout. The render script needs Google Chrome and `cwebp`.

1. Run `npm run build` and `npm run preview -- --port 4322`.
2. In another terminal, run `npm run sky-poster -- http://localhost:4322`.
3. Build again to include the new files from `public/sky/`.

## Fonts

The studio pages self-host Instrument Sans and Newsreader (both variable) through Fontsource, so there are no external font requests at runtime. GPS-Go's pages use system fonts.
