# Bite Time

The fishing game where **knowing your fish is the upgrade**. Made by a father and his son.

There are no loot boxes and no purchases. You get better by learning real angling: matching bait, hook and line to the fish, reading tides, time of day, weather, moon and seasons, picking the right spot and retrieve, and keeping to legal sizes. Every miss tells you why it happened ("Skip says…"), so every cast teaches you something.

- **Play it in a browser:** https://bitetime.github.io/play/
- **Website:** https://bitetime.github.io/ (with the privacy and support pages)
- **Apps:** iOS and Android through Capacitor (bundle id `com.hamelsmith.bitetime`)

---

## Quick start

The whole game is **one self-contained file: `index.html`**. It has no build step and no framework, so all the HTML, CSS, JavaScript and SVG art is inside it.

```bash
git clone https://github.com/bitetime/bitetime.github.io.git bite-time
cd bite-time
python3 -m http.server 8123      # then open http://localhost:8123
```

Use a local server, not `file://`. Some browser features act differently on file URLs.

You only need the native apps if you're shipping a build:

```bash
npm install
npm run ios        # copies index.html into the apps, opens Xcode
npm run android    # same, opens Android Studio
```

See **[BUILD.md](BUILD.md)** for signing, TestFlight and Play Store steps.

---

## Repo layout

| Path | What it is |
|---|---|
| `index.html` | **The game. Source of truth.** Edit this. |
| `docs/` | Public website, served by GitHub Pages from `main`/`docs` |
| `docs/play/index.html` | **Copy** of `index.html` for the web version (see the rule below) |
| `ios/`, `android/` | Capacitor native projects (portrait-locked) |
| `www/` | Made by `npm run sync`. Ignored by git. |
| `resources/` | App icon (`icon-only.png`) and splash (`logo.png`) source art |
| `icons/`, `screenshots/` | Generated icons and store screenshots or preview video |
| `BUILD.md` | How to build and ship the apps |
| `STORE-LISTING.md` | App Store and Play Store copy |
| `PRIVACY.md` | Privacy policy (no data collected) |

### ⚠️ Two copies of the game

After **every** change to `index.html`:

```bash
cp index.html docs/play/index.html   # web version
npm run sync                          # app versions (copies to www/ + native projects)
```

**Anything pushed to `main` goes live** at bitetime.github.io straight away. Do your work on a branch and open a pull request.

---

## How `index.html` is organised

Everything is plain JavaScript in one `<script>`. Game data sits near the top as `const` tables, so most content changes are data edits:

| Table | Holds |
|---|---|
| `LOCS` | The 4 locations (Estuary, Great Barrier Reef, Wild Alaska, Caribbean) |
| `SPOTS` | Fishing spots per location. `block` = no-take zones such as the Green Zone, Bear bend and Turtle sanctuary |
| `BAITS`, `HOOKS`, `LINES` | Tackle. Each item has `locs` saying where it's stocked |
| `TIME_BLOCKS`, `TIDES` | Time-of-day and tide states |
| `SPECIES` | About 50 real species: diet, habitat, sizes, legal limits, preferences per bait, time and tide, plus flags like `protected`, `shark`, `sport`, `jumper`, `bite:"slow"` |
| `SET_WINDOWS`, `TAX_SHARK` | Per-species hook-set timing, and the shark that "taxes" fish at each location |
| `LEGENDS` | 8 named record fish (real species only, with conditions to unlock) |
| `ZONES`, `TELLS`, `RETRIEVES`, `RETR_PREF` | Casting zones, water signs, lure retrieve styles |
| `GATHER`, `ENCOUNTERS` | Bait-gathering minigame, wildlife encounters |
| `QUIZZES`, `RANKS`, `GEAR` | Badge quizzes, rank ladder, tackle unlocks |
| `ART`, `SHAPES` | Code-built SVG fish art (body shapes and markings) |
| `WX`, `SEASONS`, `SKY`, `WATER` | Weather, real-month seasons, sky and water looks |
| `TUT_CARDS`, `POOL_*` | Tutorial cards, Rockpool aquarium styles and items |

Screens (`SCREENS`): title, tutorial, dock, plan (rig-up), nobite, fight, catch, book (Notebook), dex-detail, quiz, me (My Angler), tourney, gather, rockpool.

**How a cast works:** you rig up (bait, hook, line, spot), then aim (stop the sweeping marker on a zone), then retrieve (lures only), then wait (encounters can show up), then the bite comes and you tap to set the hook in time, then you fight the fish (hold to reel, ease off when it runs, choose a drag setting). After that you land it, it snaps the line, or the tax man (a shark) takes it.

What fish bites is a **weighted lottery** over every species, worked out from conditions × tackle × spot × retrieve × weather and moon. The player never picks a target fish (the son asked for this).

**Saves:** `localStorage` key `biteTime.v1`. In the apps the save is also copied to Capacitor Preferences. Old saves get upgraded in `load()`, so add defaults there whenever you add new state.

**Native bridge:** haptics, wake lock, splash and status bar, all guarded so they do nothing on the web.

**Sound:** made entirely with Web Audio (`AudioFX`, no audio files). Read-aloud (`Speak`, speechSynthesis) is opt-in.

---

## House rules (design decisions, please keep them)

- **Real fishing only.** Real species, real habitats, real legal sizes. No mythical fish, no golden fish, no rubbish or trash catches.
- **Protected species, sharks and billfish are always released.** They can't go in the Rockpool.
- **Knowledge is the upgrade.** Gear unlocks give *access* (new lines, fly gear), not bigger stats. No ads and no in-app purchases.
- **Calm and kind to kids.** Every miss explains itself. Read-aloud stays opt-in so it doesn't take over the reading.
- Playtester: a keen 7+ angler whose feedback has shaped most of the game. 🎣

## Gotchas

- **Adding a species or location?** Check that every bait or line a species prefers (≥ 0.7) is actually stocked (`locs`) where that species lives. A Caribbean bug once left 9 species unfishable on their best line.
- `LOCS` names start with "The ". Strip it with `.replace(/^The /,"")` when building phrases.
- The Rockpool screen id is `rockpool`, not `pool`. `pool` is a fight-scene case.
- SVGs used as `Image` data URIs need `xmlns`, or `drawImage` throws.
- Browser tabs running in the background slow timers to about 1 Hz, so fights look slow-motion. Keep the tab in front when testing.
- Android builds need **JDK 21**. Android Studio's bundled Java 25 breaks Gradle.
- iOS builds go up through Xcode Archive or `xcodebuild` to App Store Connect. Bump `CURRENT_PROJECT_VERSION` for each upload.

## Shipping access

App Store and Play Store publishing uses James's developer accounts and signing keys, and those are **not in this repo**. Send changes by pull request and James will build and upload them.

© 2026 Connect Media Communications Limited
