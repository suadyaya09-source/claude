# The Infinite Secret

A ten-second black-and-white film in which **every one of its 600 frames is a
different, working QR code**, and each code opens its own small website. To
anyone watching, the film is abstract computational art: an eye, a black hole,
a tunnel, a portal, an eclipse, a sea of code, an impossible staircase, a
fractal collapse, a storm, and the eye again, looping seamlessly. Pause it on
any frame and scan it, and you arrive somewhere made for one person: Lina,
لينا.

> Every possible moment leads to a different expression of the same love.

The film never shows her name or any text. The meaning lives only behind the
codes.

---

## What is in this folder

| Part | Where | What it is |
|---|---|---|
| 600 destinations | `sites/`, built into `dist/<slug>/` | 20 hand-built flagship experiences and 580 generated ones. Every folder is a self-contained site with its own runtime, fonts, styles and content. |
| Content | `content/` | Every word in one place: `identity.json` (her name, optional signature), `lines.en.txt` / `lines.ar.txt` (one message per generated site), `flagship/NN.json` (each flagship's writing), `vocabulary.json` (the poetic site names). |
| Manifest | `manifest/destinations.json` | The single source of truth: frame *i* → destination *i* (slug, URL, recipe, language, titles). |
| QR engine | `engine/qr/` | A from-scratch ISO/IEC 18004 encoder, an image-guided optimiser, and a sub-module halftone renderer. |
| Film engine | `engine/film/` | Procedural scenes, choreography, frame compositor, soundtrack, encoder. |
| Validation | `engine/validate/`, `tests/` | Three independent decoders; checks every PNG frame and every frame of both encoded videos. |
| Private QA dashboard | `dashboard/` | Local only, never deployed. |
| Deployment | `../.github/workflows/infinite-secret-pages.yml`, `tools/check_live.mjs` | Builds and publishes `dist/`; checks every live URL afterwards. |

## How the QR codes work

**The codes are real.** The encoder in `engine/qr/encoder.py` was written for
this project and is checked bit-for-bit against `python-qrcode` across all 40
versions, all 4 error-correction levels and every mask (`tests/test_encoder.py`).

**The art does not rely on error correction.** `engine/qr/qart.py` uses the fact
that Reed-Solomon is linear over GF(2): every module of a symbol is an affine
function of the data bits. Each payload is the destination URL, then a `#`, then a
run of digits in a numeric segment. Those digits are free: they never reach the
server, and the page strips them from the address bar on arrival. Solving a
GF(2) system, block by block and in order of visual importance, picks the digits
so that thousands of modules take the colour the scene asks for. The result is a
symbol with **zero data errors**, so its full error-correction budget is still
available for cameras, screens and video compression. The real encoder then
re-encodes the payload, and the result must match the model exactly.

**The picture is drawn by the code.** `engine/qr/halftone.py` draws each module as
a 6×6 grid of micro-cells. The central 2×2 cells carry the module's true value,
which is where decoders sample. The surrounding cells reproduce the scene through
a stable blue-noise threshold, so the image moves smoothly through a fixed lattice
of information. A module that disagrees with the picture gets a slightly wider
data halo. Finder, alignment, format and version patterns stay solid, and the
standard 4-module quiet zone is always pure white. The decorative stipple outside
fades out before it, so the functional code stays optically separate.

**Decoder feedback, not hope.** Every frame is decoded straight after rendering,
by zxing and zbar, first on its own and then as a full frame at 1080p. If either
decoder fails, the frame is rebuilt with a calmer surround, then with safer module
styles. A temporal smoothing pass (`tools/smooth_tiers.py`) spreads any escalation
across neighbouring frames, so the look changes in deliberate blocks instead of
flickering. Settings: version 15, level M, mask 2, 3840×2160 at 60 fps.

## The film

Ten movements in one continuous loop (`engine/film/timeline.py`). Transitions are
spatial fronts with noisy edges (radial, square, tidal, diagonal) so information
appears to re-encode itself across the frame; there are no crossfades. Outside the
code, the same scene continues as a halftone whose dots morph between discs and
squares. Small "courier" modules follow each movement's flow (orbit, inflow,
outflow, drift, vortex) and are absorbed at the edge of the code. Their paths are
integrated analytically from birth, so every frame renders independently and in
parallel.

The soundtrack (`engine/film/sound.py`) is synthesised from scratch: a loopable
drone, clicks whose density follows the motion, a near-subliminal heartbeat under
the eye, a Shepard-Risset glissando for the endless staircase, a chord at
totality, and more. Its last second is cross-faded into its first.

Outputs (in `out/film/`): `the-infinite-secret-2160p60.mp4` (H.264 CRF 14,
about 185 MB), `the-infinite-secret-1080p60.mp4` (CRF 20, about 86 MB) and
`the-infinite-secret-1080p60-share.mp4` (CRF 23, about 43 MB). The shareable cut
is committed in `media/`, together with a poster, a contact sheet of the ten
movements, the soundtrack and the validation report.

## Validation (latest run)

| Check | Result |
|---|---|
| PNG frames read by zxing **and** zbar (as a 1080p screenshot) | 600 / 600 |
| PNG frames read by zxing at full 4K | 600 / 600 |
| Every 10th frame after 50% / 35% downscale, blur, JPEG 55, simulated phone capture | 60 / 60 each |
| 2160p60 video, every frame, zxing **and** zbar | 600 / 600 |
| 1080p60 video, every frame, zxing **and** zbar | 600 / 600 |
| 1080p60 shareable cut, every frame, zxing **and** zbar | 600 / 600 |
| Payloads unique; frame *i* opens destination *i* | yes; yes |
| Flash safety (no opposing >10% full-frame swings) | pass (largest frame-to-frame change 5.5%) |
| Destinations built / smoke-tested without console errors | 600 / 600; 36 / 36 (every flagship, one site per world) |

Full report: `media/validation-report.md`, or browse frame by frame in the
private dashboard.

## The websites

**Flagships** (`sites/flagship/NN-slug/`), each its own design, interaction and
type pairing. Every flagship has its frame at a multiple of 30 (every half second).

| # | Experience | Language | Made of |
|---|---|---|---|
| 01 | The Universe That Knows Your Name | AR / EN | Three.js sky of 9,000 twinkling stars; message stars; her name forms as a constellation |
| 02 | The Museum of You | EN | Walkable Three.js gallery, six procedurally painted works with plaques, a gilded final room |
| 03 | A Thousand Things I Could Say | AR / EN | 3D field of 60 words, each unfolding into its own sentence |
| 04 | The Eclipse | AR | Drag the moon; the sky darkens, the corona and the diamond ring appear |
| 05 | The Unwritten Book | AR / EN | 3D page-turning book: invisible ink, warmed ink, gold leaf, mirrored and slow pages |
| 06 | The Ocean of Everything | AR | Wave simulation that refracts a seabed where a message surfaces where the water moved |
| 07 | The Infinite Corridor | EN | Endless Three.js colonnade of floating doors, each opening onto a painted world |
| 08 | The Digital Orchestra | AR / EN | Eight voices; find the hidden phrase and the orchestra answers |
| 09 | The Secret Garden | AR | Procedural stems, leaves and flowers; each flower keeps a message |
| 10 | The Gravity of You | EN | 7,500 particles; press to bend gravity until they write a word |
| 11 | The Art of Breathing | AR | Breathe with a light; a geometric rosette blooms one ring per breath |
| 12 | The Hidden Moon | AR / EN | Ray-traced procedural moon (GLSL); control the light through five phases |
| 13 | The Room Between Seconds | EN | Frozen matter that only moves when you scrub a timeline; twelve reasons |
| 14 | The Architecture of Love | AR | Three.js pavilion of floating stairs, arches and columns; six rooms |
| 15 | The Last Light | EN | Darkness and one light; find the notes written on the walls |
| 16 | The Endless Letter | AR / EN | Scroll letter with nine typographic choreographies and postscripts that never run out |
| 17 | The Butterfly Effect | AR | One wing-beat starts a chain reaction that colours a grey world |
| 18 | The Impossible Puzzle | EN | Three mirror-and-beam puzzles that end in a message |
| 19 | The World Inside a Drop | AR / EN | Zoom into a droplet and through four microscopic worlds |
| 20 | The Final Secret | AR / EN | From a single point to a universe that spells her name |

**Generated destinations** (`sites/worlds/`): 16 interactive algorithms (ink in
water, string art, moiré, lanterns, phyllotaxis, falling sand, aurora, cipher,
harmonograph, stained glass, fogged glass, fireflies, ridgelines, Truchet paths,
field lines, reaction-diffusion). Each is combined with one of 24 palettes, 10
type pairings, 6 layouts, 6 reveal choreographies and 6 intros, plus a seed that
tunes every continuous parameter. Neighbouring frames never share a world,
palette, type, layout, reveal or intro. Every generated site has a unique
adjective-noun name in English and Arabic (for example *Silver Lantern*,
فانوس فضّي) and its own hand-written message.

Every site: is mobile-first and touch-friendly, honours reduced motion, has
original synthesised sound (Web Audio, off with one tap), and has a "ghost hand"
that plays the piece for visitors who only watch. It carries `noindex`. Arabic
uses right-to-left layout and Arabic typefaces; Arabic words are never split
letter by letter, so letters always stay joined. Bilingual sites switch language
in place.

## Personalise

1. `content/identity.json`: her name in both scripts, and an optional signature
   (empty by default, so every page stays unsigned).
2. Any message: edit the text files or JSON. `npm run check:content` confirms
   every sentence is still unique.
3. `npm run build` rebuilds all 600 sites. Changing words does **not** require
   re-rendering the film; only URLs are baked into the codes.

## Run it

```bash
cd infinite-secret
npm ci
pip install -r requirements.txt   # plus libzbar0 for zbar
./pipeline.sh all                 # sites -> film -> validation (about 15 min on 4 cores)
npm run serve                     # http://localhost:8080/<slug>/
npm run dashboard                 # private QA at http://localhost:8080/dashboard/
```

## Deploy

The QR codes in the current render point to
`https://suadyaya09-source.github.io/claude/<slug>/`. **Those URLs work only after
the sites are published there:**

1. This repository is private, and GitHub Pages for a private repository needs a
   paid GitHub plan. Either upgrade, or make the repository public.
2. Settings → Pages → Source: GitHub Actions.
3. Merge to `main` (or run the "infinite-secret pages" workflow by hand).
4. `npm run check:live` requests all 600 URLs and confirms each serves its
   expected page.

**To host elsewhere** (Cloudflare Pages, Netlify, your own domain): set `baseUrl`
(and, for per-site subdomains, `urlTemplate`, for example
`https://{slug}.example.com/`) in `project.config.json`. Then run
`./pipeline.sh all` to rebuild and re-render, because the URLs live inside the
QR codes. Every `dist/<slug>/` folder is independent, so it can be deployed to its
own origin as-is.

## Honest limits

- The destinations are not live yet: publishing needs one of the steps above.
- 403 of the 600 frames use the most artistic module style. The other 197 use a
  safer tier (a wider data halo, a calmer surround, or both), chosen automatically
  where a decoder needed it and then spread over neighbouring frames so the look
  changes in blocks rather than flickering.
- Phone cameras differ from the decoders used here. The 2160p master, shown full
  screen, gives the most margin when scanning a paused frame from a screen.
- OpenCV's QR detector rarely reads artistic halftone codes, so it is reported
  but not required; zxing (the engine family behind many Android scanners) and
  zbar must both succeed.
- The 2160p and 1080p masters are too large for git. The committed copy is the
  43 MB shareable cut, and `./pipeline.sh film` regenerates every master in about
  ten minutes on four cores.
