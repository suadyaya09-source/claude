# ذَرّة — من الجدول إلى المختبر

A static, Arabic-first (RTL) educational web app: the full periodic table with
sourced data, isotopes, a simplified atom diagram, a compare view, and a small
virtual lab that simulates only a closed list of vetted, low-risk classroom
experiments.

Live: https://suadyaya09-source.github.io/claude/tharra/

- No backend, no third-party requests, no tracking, no sign-in. Fonts are
  self-hosted (IBM Plex Sans Arabic, SIL OFL 1.1 — see
  `site/assets/fonts/OFL-IBM-Plex-Sans-Arabic.txt`).
- All asset paths are relative, so `site/` works under any sub-path.

## Layout

| Path | What |
|---|---|
| `site/` | The published app (this folder is copied to `/tharra/` on GitHub Pages) |
| `site/data/elements.js` | Generated element data — do not edit by hand |
| `site/assets/js/lab-engine.js` | Lab catalog, exact-match allowlist and stoichiometry (pure functions) |
| `tools/build_data.py` | Regenerates `elements.js` from published tables |
| `tests/` | Unit tests (data + lab engine) and Playwright end-to-end tests |

## Data sources

Numbers are extracted by `tools/build_data.py`, never typed by hand:

- Standard atomic weights (values, intervals, notes g/m/r): IUPAC CIAAW 2021
  (Prohaska et al., Pure Appl. Chem. 94, 2022, doi:10.1515/pac-2019-0603),
  plus the 2024 CIAAW revisions for Zr, Gd and Lu.
- Isotopic compositions: CIAAW 2021. Isotope masses: AME2020 (Wang et al.
  2021). Half-lives: NUBASE2020 (Kondev et al. 2021).
- Ground-state configurations and first ionization energies: NIST ASD.
  Melting/boiling points and Pauling electronegativity: CRC Handbook.
- The tables come from the `periodictable` (2.1.0) and `mendeleev` (1.4.0)
  Python packages, which embed them. References: https://iupac.org/what-we-do/periodic-table-of-elements/ ,
  https://www.nist.gov/pml/atomic-weights-and-isotopic-compositions-relative-atomic-masses

Hand-curated: Arabic names, family labels and the metal / nonmetal /
metalloid / uncertain class (elements ≥ 100, Po and At are "uncertain").

```bash
python3 -m pip install periodictable==2.1.0 mendeleev==1.4.0
python3 tools/build_data.py
```

## Lab safety model

- Only materials in the curated catalog can be added; anything else is
  rejected as *unknown* (never treated as safe).
- Only exact matches of whole material sets in `EXPERIMENTS` are simulated;
  there is no reaction prediction. Other combinations show «التجربة غير متاحة».
- Radioactive elements are read-only and always blocked.
- The generic «خطأ: خطر انفجار» state exists only as a static UI demo, linked to
  no material, amount or reaction.

## Tests

```bash
npm test            # unit + end-to-end (needs Playwright with Chromium)
npm run test:unit
THARRA_URL=https://suadyaya09-source.github.io/claude/tharra/ npm run test:e2e   # against the live site
```
