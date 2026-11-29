# sheet

A single page. Open `dist/index.html` on a phone or a laptop and use a finger or a mouse.

It runs entirely offline once loaded: one HTML file with its scripts, font and
textures inside it. Sound starts after the first touch.

## Build

```
npm install
npm run build        # writes dist/index.html (standalone) and dist/artifact.html (body only)
```

## Run locally

```
npm run serve        # http://localhost:8765/index.html
```

## Tests

```
node tests/geometry.mjs          # shapes in, layouts out (no browser)
npm run serve &                  # then the browser tests:
node tests/edges.mjs             # awkward hands, fresh launch
node tests/flow.mjs rect         # phone, touch
node tests/return.mjs rect       # phone, touch
KIND=laptop node tests/laptop.mjs
KIND=narrow node tests/flow.mjs rect
```

Browser tests drive Chromium through Playwright with touch or mouse input and
write screenshots to `SHEET_OUT` (a scratch folder by default). Add `?test` to
the URL to expose the page's state to the tests; the page never needs it.
