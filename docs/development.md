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

`src/apps/gps-go/assets/showcase/` holds the Places, running-map and joystick captures behind the store feature graphic (`gps-go/captures/phone/feature-*` in app-assets, `~/Developer/yanerapps-studio/shared/app-assets`), cut to the part each card shows and saved at 2x as WebP. PingDeck's `src/apps/pingdeck/assets/screens/` come the same way from `pingdeck/captures/phone/`: whole screens at 1080 × 2340, plus crops of the notification shade, the latency chart, the top of the dashboard and the Overview widget. `scripts/store-crops.sh` cuts all of them, with each crop listed at the top; re-run it after store-kit recaptures, and re-measure a crop (and the hero card size in `Hero.astro`) when that screen's layout changed.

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

The studio builds the bird in Three.js. The source files live in `src/studio/components/`.

- `swallow-geometry.ts` defines body sections, individual feathers and wing skin weights.
- `swallow-plumage.ts` shades the plumage and bends the outer tail feathers.
- `swallow-model.ts` assembles and poses the rig. `swallow.ts` runs the camera, wind and playback.
- `swallow-eaves.ts` builds the tiled roof. Both the claws and the tiles use the same surface height.
- `swallow-flight.ts` controls the one-time departure and subsequent wingbeats and glides. The bird pushes off after about three seconds. Pausing or leaving the viewport stops the clock. Reduced motion shows the perch.
- Open `/?wing` on the dev server to scrub through takeoff or inspect a frozen beat or camera angle. Run `node scripts/check-swallow-attachment.mjs` to check foot contact, wing seams, shoulder attachment, straight flight and banking.

The home page shows a still until the live model renders. It also keeps the still if JavaScript or WebGL is unavailable. Regenerate the wide (1440 × 640), medium (960 × 640) and narrow (440 × 760) views in both themes after changing the bird, its colours or the framing. The render script needs Google Chrome and `cwebp`.

1. Run `npm run build` and `npm run preview -- --port 4322`.
2. In another terminal, run `npm run sky-poster -- http://localhost:4322`.
3. Build again to include the new files from `public/sky/`.

## Fonts

The studio pages self-host Instrument Sans and Newsreader (both variable) through Fontsource, so there are no external font requests at runtime. GPS-Go's pages use system fonts.
