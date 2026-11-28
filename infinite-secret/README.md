# The Infinite Secret

A ten-second black-and-white film in which **every one of its 600 frames is a
different, working QR code**. Each code opens its own small website. To anyone
watching, the film is abstract computational art: an eye, a black hole, a
tunnel, a portal, an eclipse, a sea of code, an impossible staircase, a fractal
collapse, a storm, and the eye again, looping seamlessly. The film shows no
name and no words.

Pause it on any frame and scan it, and you arrive somewhere written by Saud
(سعود) for Lina (لينا): a prayer, a letter, a poem, a wish, a joke in Saudi
dialect, a reason to smile. There are 600 of these places, all in Arabic, each
with its own design and interaction. The film keeps the secret; the websites
say it.

---

## What is in this folder

| Part | Where | What it is |
|---|---|---|
| 600 destinations | `sites/`, built into `dist/<slug>/` | 30 hand-built flagship experiences and 570 generated ones. Every folder is a self-contained site with its own runtime, fonts, styles and words. |
| Words | `content/` | Everything Saud says, in one place (see below). |
| Manifest | `manifest/destinations.json` | The single source of truth: frame *i* → destination *i* (slug, URL, experience, message). |
| QR engine | `engine/qr/` | A from-scratch ISO/IEC 18004 encoder, an image-guided optimiser and a sub-module halftone renderer. |
| Film engine | `engine/film/` | Procedural scenes, choreography, frame compositor, soundtrack, encoder. |
| Validation | `engine/validate/`, `tests/`, `tools/` | Decodes every PNG frame and every frame of the three encoded videos; tests all 600 sites on a phone-sized browser. |
| Private studio | `tools/studio.mjs`, `dashboard/` | Local only, never deployed: preview, edit, replace, regenerate, export. |
| Deployment | `../.github/workflows/infinite-secret-pages.yml`, `tools/check_live.mjs` | Builds and publishes `dist/` with GitHub Pages; checks every live URL afterwards. |

## The words

All public text is Arabic, in Saud's first person, addressed to Lina:
respectful, sincere, and free of invented memories, physical descriptions,
possessiveness or pressure. Prayers about the future are conditional ("إن كان
في ذلك خير"). Saudi dialect appears where it fits (the سوالف pieces and the chat
flagship).

| File | What |
|---|---|
| `content/ar/duaa.json` | 139 prayers |
| `content/ar/letter.json` | 74 short letters |
| `content/ar/poem.json` | 60 short poems (line breaks are kept) |
| `content/ar/wish.json`, `admire.json`, `saudi.json`, `support.json`, `humor.json`, `future.json`, `joy.json`, `moment.json` | wishes, appreciation, Saudi-dialect notes, words for tired days, small jokes, hopes for the future, joy, and notes about the very frame she stopped at (`{frame}` and `{sec}` become that frame's number and second) |
| `content/flagship/NN.json` | every line of each flagship |
| `content/identity.json` | her name and his: `لينا`, `سعود` |
| `content/overrides.json` | Saud's manual choices for any generated site (written by the studio) |
| `content/registry.json` | generated: every message, which site uses it, and the checks below |

`python3 tools/content_registry.py` (also part of `npm run build`) refuses
exact duplicates, near-duplicates (Arabic-normalised character 5-gram Jaccard ≥
0.42 or word 3-gram containment ≥ 0.5), leftover placeholders and stray Latin
text. Latest run: **893 messages, 0 near-duplicate pairs, 0 problems.**

Signatures vary on purpose: 34 different sign-offs ("من سعود إلى
لينا", "لكِ وحدكِ، سعود", "سعود، بلا مناسبة", …) chosen per category and
balanced so neighbouring sites never repeat one, placed by each site's own
layout. Each flagship has its own.

## The websites

**Thirty flagships** (`sites/flagship/NN-slug/`), each with its own design,
interaction and Arabic typefaces. A flagship sits at every 20th frame.

| Frame | # | Experience | Made of |
|---|---|---|---|
| 0 | 01 | عالم الدعوات | A Three.js sky of 9,000 stars; tap the bright ones to read a prayer; the sky brightens with each, then the stars gather into her name. Ends: "ما تمنيت لكِ شيئًا أجمل من أن يحفظك الله… من سعود إلى لينا" |
| 20 | 21 | رسالةٌ لم تستطع الكلمات حملها | An envelope sealed with Saud's initial in wax; the letter rises and is written in ink, paragraph by paragraph |
| 40 | 02 | متحف الأشياء الجميلة | A walkable Three.js gallery of six procedurally painted works with plaques |
| 60 | 22 | لو كانت الأمنيات نجومًا | A spiral galaxy; seven bright stars each keep a wish, then circle her name |
| 80 | 03 | ألف سببٍ للابتسام | A 3D field of words, each unfolding into a reason |
| 100 | 23 | كل الطرق تؤدي إليكِ | A maze with no wrong path: every road has a message and all of them reach the centre |
| 120 | 04 | الكسوف | Drag the moon across the sun until the corona appears |
| 140 | 24 | رسالة إلى لينا المستقبل | Six sealed letters to open at the right moment: when she is happy, achieves a dream, needs calm, has a tiring day, needs a kind word, or just wants to smile |
| 160 | 05 | الكتاب الذي لم يُكتب | A right-bound Arabic book that turns its pages in 3D: invisible, warmed and golden inks |
| 180 | 25 | بين النجوم والدعاء | Two rings of stars turning in opposite directions: gold for his words, white for his prayers |
| 200 | 06 | البحر الذي يحمل رسائلي | A wave simulation; every touch brings another message to the surface |
| 220 | 26 | لو أهديتكِ العالم | A small low-poly planet to turn by hand, with eight lit places: a lighthouse, a mountain, a house, a tree, a bridge, a spring, an observatory, an orchard |
| 240 | 07 | أشياء أتمنى أن تعرفيها | A corridor of doors, each opening onto a painted world and one thing he hopes she knows |
| 260 | 27 | رسالة من مكانٍ مجهول | A field of interference (a WebGL shader) that calms only while she holds it; then the message, "من سعود، إلى لينا." |
| 280 | 08 | لحنٌ يعرف اسمكِ | Eight voices; find the hidden phrase and the orchestra answers |
| 300 | 28 | اللحظة التي توقفتِ عندها | The real frame of the film that led here, held still; a touch dissolves it into the message |
| 320 | 09 | حديقة الأمنيات | Procedural stems and flowers; each flower keeps a wish |
| 340 | 29 | لو كان للحب شكل | Thousands of points travel through a circle, a line, a cardioid, a rose and a spiral, and write her name |
| 360 | 10 | مكانكِ في قلبي | Particles gather into a heart around her name |
| 380 | 30 | لو كنّا نسولف الحين | A Saudi-dialect chat with typing dots and reply chips |
| 400 | 11 | دعاءٌ لا ينتهي | Breathe with a light; a rosette blooms one ring and one prayer per breath |
| 420 | 12 | أمنية عند منتصف الليل | A ray-traced moon; tap it through five phases |
| 440 | 13 | الغرفة بين ثانيتين | Frozen matter that moves only when you scrub time; twelve reasons |
| 460 | 14 | هندسة المحبّة | A Three.js pavilion of floating stairs and arches; six rooms |
| 480 | 15 | الضوء الأخير | Darkness and one light; find the notes written on the walls |
| 500 | 16 | رسالة بلا نهاية | A scrolling letter with nine typographic choreographies and postscripts that never run out |
| 520 | 17 | أثر الفراشة | One wing-beat starts a chain reaction that colours a grey world |
| 540 | 18 | الأحجية التي لم تكن مستحيلة | Three mirror-and-beam puzzles that end in a message |
| 560 | 19 | عالمٌ داخل قطرة | Zoom into a droplet and through four microscopic worlds |
| 580 | 20 | آخر الأسرار | From a single point to a universe that spells her name, a long letter, and the last words: "كل هذه التفاصيل… أحبكِ يا لينا… سعود" |

**570 generated destinations** (`sites/worlds/`) combine:

- one of **22 interactive worlds**: ink in water, woven threads, moiré, lanterns,
  a golden flower, falling sand, aurora, cipher, pendulum drawing, stained glass,
  a fogged window, fireflies, ridgelines, an endless path, field lines, a living
  pattern, a sealed envelope, an Islamic geometric star, candles, a constellation,
  a kaleidoscope, falling petals;
- one of **30 palettes**, **20 Arabic type pairings** (Ruqaa, Amiri, Kufi,
  El Messiri, Markazi, Lalezar, Rakkas, Badeen and more), 6 layouts,
  7 reveal choreographies and 6 intros, plus a seed that tunes every continuous
  parameter of the world;
- one message of its own from the eleven categories above, a kicker line in
  the category's voice, and a signature.

Every category has affinities (prayers favour candles, lanterns, geometry and
constellations; poems use centred or column layouts and line-by-line reveals).
Neighbouring frames never share a world, palette, type, layout, reveal, intro or
signature, and no two sites share the same world, palette and type.

Every site:

- is mobile-first (tested at 390×844 with touch) and designed for iPhone Safari;
- is right-to-left, with Arabic typefaces self-hosted in the page;
- never splits Arabic into letters: text is animated by word or by line only, and
  no letter-spacing is applied to Arabic, so letters always stay joined;
- honours reduced motion;
- has original sound (Web Audio, synthesised in the page), off with one tap;
- has a "ghost hand" that plays the piece for someone who only watches;
- needs no camera, login, app or cookie, loads nothing from other servers, and
  has no analytics, tracking or ads;
- carries `noindex, nofollow`.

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
available for cameras, screens and video compression.

**The picture is drawn by the code.** `engine/qr/halftone.py` draws each module as
a 6×6 grid of micro-cells. The central 2×2 cells carry the module's true value,
which is where decoders sample. The surrounding cells reproduce the scene through
a stable blue-noise threshold. Finder, alignment, format and version patterns stay
solid, and the 4-module quiet zone is always pure white.

**Decoder feedback, not hope.** Every frame is decoded straight after rendering,
by zxing and zbar, first on its own and then as a full frame at 1080p. If either
decoder fails, the frame is rebuilt with a calmer surround, then with safer module
styles, and `tools/smooth_tiers.py` spreads any escalation across neighbouring
frames so the look changes in blocks instead of flickering. Settings: version 15,
level M, mask 2, 3840×2160 at 60 fps.

## The film

Ten movements in one continuous loop (`engine/film/timeline.py`), with spatial
transitions that look like information re-encoding itself, a halftone that
continues the scene outside the code, and small "courier" modules that follow
each movement's flow. The soundtrack (`engine/film/sound.py`) is synthesised from
scratch and loops seamlessly. It is strictly black and white.

Outputs (in `out/film/`): `the-infinite-secret-2160p60.mp4` (H.264 CRF 14),
`the-infinite-secret-1080p60.mp4` (CRF 20) and
`the-infinite-secret-1080p60-share.mp4` (CRF 23). The shareable cut is committed
in `media/` with a poster, a contact sheet, the soundtrack and the validation
report.

## Validation (latest run)

Run on the final render (2026-11-28 19:21:18), with the final URLs.

| Check | Result |
|---|---|
| PNG frames read by zxing **and** zbar (as a 1080p screenshot) | 600 / 600 |
| PNG frames read by zxing at full 4K | 600 / 600 |
| Every 10th frame after 50% / 35% downscale, blur, JPEG 55, simulated phone capture | 60 / 60 each |
| 2160p60 master, every frame, zxing **and** zbar | 600 / 600 (183.3 MB) |
| 1080p60 master, every frame, zxing **and** zbar | 600 / 600 (83.7 MB) |
| 1080p60 shareable cut, every frame, zxing **and** zbar | 600 / 600 (69.3 MB) |
| Wrong payloads read from any video | 0 |
| Payloads unique; frame *i* opens destination *i* of the manifest | yes; yes |
| Flash safety (no opposing >10% full-frame swings) | pass (largest frame-to-frame change 5.8%) |
| Module styles | 326 frames in the most artistic style; the rest use a wider data halo and/or a calmer surround, in blocks |
| Content registry | 893 messages, 0 duplicates or near-duplicates, 0 Latin letters or placeholders |
| Sites built | 600 / 600 |
| Phone QA (390×844, touch), all 600 sites | 600 / 600 passed: no JS errors or failed requests, `lang=ar dir=rtl`, ending and signature reached, Arabic only (no Latin letters or placeholders), no letter-split Arabic, no letter-spacing on Arabic, no horizontal overflow, message inside the screen |
| Visual diversity | 570 distinct world + palette + type combinations for 570 generated sites, 570 distinct messages, no neighbouring frames in the same world; ending screenshots: median nearest-neighbour distance 97 of 640 hash bits, 19 close pairs, all between two sites of the same world |

These checks show the codes decode with zxing and zbar on these files. They do
**not** yet show that the URLs open anything: nothing is deployed (see below).
Full film report: `media/validation-report.md`, or frame by frame in the studio.

## Saud's private studio

```bash
cd infinite-secret
npm run studio            # http://127.0.0.1:8090/  (local only, never deployed)
```

- **See everything**: all 600 sites with their ending screenshot, frame number,
  URL, the QR frame itself, decode results, phone-QA results and live status. The
  600-cell strip is the film: click any frame.
- **Preview** any site in a phone-sized frame, from the start or jumping to its
  ending.
- **Edit** any message, prayer or poem (Messages & prayers tab, or inside a site),
  and any line of any flagship (its text appears as a form). Each save runs the
  content registry first, so a duplicate or near-duplicate is refused, then
  rebuilds the sites that use it. Words never require re-rendering the film.
- **Replace** a generated experience: choose another world, palette, type,
  layout, reveal, intro or signature, or give the site a brand-new message.
  Choices are kept in `content/overrides.json`.
- **Regenerate QR frames**: re-render selected 4K frames and decode them again;
  then re-encode and validate the film with one button.
- **Deployment**: check all 600 live URLs.
- **Export** a `.tar.gz` of the sites, manifest, media, words and validation.

## Run it

```bash
cd infinite-secret
npm ci
pip install -r requirements.txt   # plus libzbar0 for zbar
./pipeline.sh all                 # sites -> film -> validation (about 25 min on 4 cores)
npm run serve                     # http://localhost:8080/<slug>/
npm run test:qa                   # every site on a phone-sized browser (about an hour)
python3 tools/qa_diversity.py     # are the 600 meaningfully different?
```

## Deploy: what is needed from you

The QR codes in the current render point to
`https://suadyaya09-source.github.io/claude/<slug>/`, which is the GitHub Pages
address of this repository. **Nothing is published yet, so the codes do not
open anything until you do one of the following.**

GitHub Pages is free for public repositories; for a private repository it needs
a paid plan (GitHub Pro, Team or Enterprise). This repository is private.

**Option A, keep the current URLs (no re-render needed):**

1. Either upgrade the account to GitHub Pro, or make the repository public
   (Settings → General → Danger Zone → Change visibility). Making it public
   publishes the source, including every message, so choose this only if you are
   comfortable with that.
2. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
3. Merge the branch `claude/busy-hawking-bel2lb` into `main` (the workflow runs on
   pushes to `main`), or run the workflow "infinite-secret pages" by hand from the
   Actions tab on `main` once the branch is merged.
4. Run `npm run check:live` (or the studio's Deployment tab). It requests all 600
   URLs and confirms each serves its page. Only then are the QR codes live.

**Option B, another free host (the source stays private), for example
Cloudflare Pages or Netlify:**

1. Create the project there and note the address it gives you (for example
   `https://<project>.pages.dev`).
2. Put that address in `project.config.json` → `baseUrl`, then run
   `./pipeline.sh all`. The URLs live inside the QR codes, so the film must be
   re-rendered and validated again (about 25 minutes).
3. Upload `dist/` (drag-and-drop works on both) or connect the repository with
   build command `cd infinite-secret && npm ci && npm run build` and output
   directory `infinite-secret/dist`.
4. Run `npm run check:live`.

For one subdomain per site instead of one path per site, set `urlTemplate` to
for example `https://{slug}.example.com/` (a domain you own, with a wildcard
DNS record); every `dist/<slug>/` folder is independent and can be served from
its own origin as-is.

## Honest limits

- The destinations are not live yet: publishing needs one of the steps above.
- Phone cameras differ from the decoders used here. The 2160p master, shown full
  screen, gives the most margin when scanning a paused frame.
- OpenCV's QR detector rarely reads artistic halftone codes, so it is reported
  but not required; zxing (the engine family behind many Android scanners) and
  zbar must both succeed on every frame.
- The automated phone tests run in Chromium with a phone viewport and touch; real
  iPhone Safari was not available here. The pages avoid features Safari lacks
  (colour fallbacks are provided before `color-mix`, no letter-spacing on Arabic).
- Generated sites that share a world share its algorithm: they differ in seed,
  composition, palette, typefaces, layout, reveal, words and signature, so two of
  them can still rhyme visually. The diversity check above lists the closest pairs.
- The 2160p and 1080p masters are too large for git. The committed copy is the
  shareable cut; `./pipeline.sh film` regenerates every master.
