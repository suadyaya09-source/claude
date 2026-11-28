#!/usr/bin/env bash
# The whole production, in order:  ./pipeline.sh [sites|film|validate|all]
#   sites    - manifest, content checks, build all 600 independent sites into dist/
#   film     - render 600 frames (each with its own QR), smooth robustness tiers,
#              synthesise the soundtrack, encode 2160p60 and 1080p60 masters
#   validate - encoder tests, decode every frame + both videos, site smoke tests
# Change project.config.json "baseUrl" first if the sites live somewhere else:
# the URLs are baked into every QR, so the film must be re-rendered after that.
set -euo pipefail
cd "$(dirname "$0")"
step="${1:-all}"

sites() {
  node build/manifest.mjs
  python3 tools/content_registry.py
  node build/build-sites.mjs --strict
}
film() {
  rm -rf out/frames
  python3 -m engine.film.render
  for _ in 1 2 3; do
    todo="$(python3 tools/smooth_tiers.py out/frames 10)"
    [ -z "$todo" ] && break
    python3 -m engine.film.render --frames "$todo"
  done
  python3 -m engine.film.sound
  python3 -m engine.film.encode
  python3 tools/thumbs.py
  node build/build-sites.mjs --only this-moment   # refresh the film still on its page
}
validate() {
  python3 tests/test_encoder.py
  python3 -m engine.validate.validate_film
  node tests/sites.smoke.mjs
}
case "$step" in
  sites) sites ;;
  film) film ;;
  validate) validate ;;
  all) sites; film; validate ;;
  *) echo "usage: $0 [sites|film|validate|all]"; exit 1 ;;
esac
