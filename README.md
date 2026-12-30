# VKP Taxi — Coming Soon

A single-screen showcase for **VKP Taxi**: one big, bold **COMING SOON** headline and a
procedurally built 3D luxury sedan turning on an illuminated showroom turntable.
Nothing else — no countdown, no forms, no extra copy.

Every visual is generated in code. The page needs no image assets.

## Run it

Open `index.html` directly in a browser — it works from the file system with no build
step or server. (For a local server: run `python3 -m http.server` in this folder, then
visit `http://localhost:8000`.)

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Minimal markup: headline, 3D stage canvas, static fallback, favicon, font links |
| `style.css` | Obsidian + champagne-gold styling, headline typography, ambient backdrop, responsive + reduced-motion rules |
| `scene.js` | Three.js showroom: hand-built sedan, canvas-drawn `ashikmd7` lettering, turntable, studio lighting, particles, drag orbit |
| `vendor/three.min.js` | Local Three.js r149 (MIT) — no CDN dependency at runtime |

The `*.jpg` and `*.png` files in this folder are unrelated source artwork and are not
referenced by the page.

## Customisation

- **Headline** — edit the two `<span>` words inside `.headline` in `index.html`. Sizes and
  gradients live under the `.headline` rules in `style.css`.
- **Car lettering** — the gold `ashikmd7` script on both doors is drawn in
  `makeSideDecalTexture()`; the rear-deck signature and the small `A7` grille monogram
  come from `makeBadgeTexture(label, script)` in `scene.js`. Both redraw automatically
  once Google Fonts arrive.
- **Showroom** — colours and finishes live in the `M` material map and
  `createEnvironment()` in `scene.js`. The resting angle is `baseRotation`, camera
  framing is handled by `frameCamera()`, and the drag range is `ROTATION_LIMIT`.

## Behaviour & accessibility

- **Mobile-first** — tuned for a 390 × 844 phone, scaling from 320 px up to wide
  desktops and landscape phones. The page never scrolls; the composition is a single
  screen at every size.
- **Interaction** — drag (mouse or touch) to spin the car; it settles with inertia and
  keeps a soft idle sway. `touch-action: pan-y` keeps vertical page gestures untouched.
- **Performance** — pixel ratio is capped (1.6 on phones, 2 on larger screens), particle
  counts are halved on mobile, rendering pauses when the stage is hidden, and resolution
  steps down if frames run slow.
- **Reduced motion** — `prefers-reduced-motion` stops ambient animation, the idle sway
  and the entrance reveal; the scene renders a single frame and stays draggable.
- **Fallbacks** — if WebGL is unavailable (or the context is lost) the canvas is swapped
  for a static gold medallion; with JavaScript disabled a `<noscript>` style does the
  same. Both keep the headline intact.
- **Fonts** — Manrope and Cormorant Garamond load from Google Fonts with system
  fallbacks; the layout and canvas lettering still look right offline.

## Credits

Designed & developed by **ASHIKMD7**. Built with [Three.js](https://threejs.org/) r149 (MIT).
