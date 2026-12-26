# Liora — Design preview

The visual experience lives in `design-preview/` and is published by Netlify
deploy previews only. Production and branch deploys keep their original
settings, so every path there still returns the Worker's fail-closed 503.
Merging this folder does not open the live site.

- `design-preview/public/` static pages: landing, `/pricing/`, `/system/`, `/app/`.
- `design-preview/functions/worker.mjs` serves static files first and passes
  every other path to the unchanged Worker.
- `tools/skies/` the shader that pre-rendered the six sky images. Not published.

There are no dependencies and no build step beyond a file copy.

## Data
Everything added in the preview stays in the browser tab (sessionStorage) and is
gone when it closes. Only look-and-feel choices use localStorage. Nothing is
encrypted or sent anywhere. All sample people and plans are fictional.

## Before going live
Replace the browser-only store with authenticated, encrypted storage; confirm
real prices (`/pricing/` shows placeholders); then decide deliberately to publish
by changing the production settings in `netlify.toml`.

## Validation
`npm run check`, `npm test`. The design tests cover dates and moon phases, form
checks, WCAG AA contrast for all six skies, and preview isolation.
