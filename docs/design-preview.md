# Liora — Design preview

The visual experience lives in `design-preview/`. Only My Universe opens, for the
signed-in owner (`docs/phase-4-owner.md`) and for members with access
(`docs/phase-5-customers.md`). Every other design page returns the Worker's
fail-closed 503, on the live address and on deploy previews alike.

Deploy previews used to publish this folder. Their addresses are public, so
anyone could use the working app there without a membership. They now run the live
site's own functions. To see the design while working on it, serve
`design-preview/public/` on your own computer with any static file server.

- `design-preview/public/` static pages: landing, `/pricing/`, `/system/`, `/app/`
  and `/universe/`. The last two run the same app: `/app/` greets first-time visitors
  with the welcome, `/universe/` opens My Universe directly.
- `tools/skies/` the shaders that pre-rendered the six skies (`render.html`) and the
  larger My Universe cloudscapes (`heaven.html`). Not published.

There are no dependencies and no build step beyond a file copy.

## My Universe
The home page, in `assets/js/views/universe.js`, is one continuous descent rather than a
grid of cards. `orbit.js` draws the day as a 24-hour ring, `starmap.js` draws touchable
constellations, `capture.js` is Quick Capture, `about.js` holds the plain account of
what is real, sample or not built. The earlier widget board remains at `#/today`.
Planner, Habits, Notes, Analytics and Settings are new pages over the same store.

## Timers
Countdowns, Focus and Stopwatch each have a place in the sidebar, lead the mobile More
sheet, and link to one another. My Universe shows chosen countdowns under "Counting Down"
with focus and stopwatch controls beside them.

- `time.js` holds the rules and has no DOM: days and hours left, Pomodoro cycles, stopwatch.
- `focus-timer.js` runs single sessions and Pomodoro cycles; `stopwatch.js` the stopwatch.
- `celestial.js` draws the four styles, `looks.js` the pickers, `timers.css` the colours.

Timers save moments (when something ends or began), never counted ticks. New fields are
optional, so days saved before them load unchanged: keep it that way, and keep
`test/design-timers.test.mjs` passing after every phase. It covers the original timer too.

## Data
Opened this way, everything added stays in the browser tab (sessionStorage) and is
gone when it closes. Only look-and-feel choices use localStorage. Nothing is
encrypted or sent anywhere. All sample people and plans are fictional.

## Validation
`npm run check`, `npm test`. The design tests cover timers, dates and moon phases, orbit
placement, overlapping plans, journey totals, form checks, WCAG AA contrast for all six skies, and that no address publishes this folder.
