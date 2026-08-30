# Bite Time — website (docs/)

This folder is served by GitHub Pages at https://bitetime.github.io/.

- `index.html` — marketing landing page
- `play/index.html` — the playable web game. This is a **verbatim copy of the
  repo-root `index.html`** (the game file). It must be refreshed whenever the
  game updates:

      cp index.html docs/play/index.html

- `support.html` / `privacy.html` — Apple has these exact URLs; do not rename
  or move them, and do not change the privacy policy substance or contact email.
- `assets/` — screenshots (downscaled from `screenshots/`) + app icon.

When the App Store listing goes live, flip the App Store badges in `index.html`
from "Coming soon to the" to "Download on the" (two badges: hero + final CTA).
