# Bite Time

The fishing game where **knowing your fish is the upgrade**. Made by a father and his son.

There are no loot boxes and no purchases. You get better by learning real angling: matching bait, hook and line to the fish, reading tides, time of day, weather, moon and seasons, picking the right spot and retrieve, and keeping to legal sizes. Every miss tells you why it happened ("Skip says…"), so every cast teaches you something.

- **Play it in a browser:** https://bitetime.github.io/play/
- **Website:** https://bitetime.github.io/ (with the privacy and support pages)
- **Apps:** iOS and Android through Capacitor (bundle id `com.hamelsmith.bitetime`)

---

## Quick start

The solo game is self-contained in **`index.html`**. It needs no build step or framework. All game art is embedded.

```bash
git clone https://github.com/bitetime/bitetime.github.io.git bite-time
cd bite-time
python3 -m http.server 8123      # then open http://localhost:8123
```

For a quick two-window playtest, open `index.html` directly and choose **Fish with a friend** at the dock. For two devices, use the included boat server. Browser saves are separate for each address.

You only need the native apps if you're shipping a build:

```bash
npm install
npm run ios        # copies index.html into the apps, opens Xcode
npm run android    # same, opens Android Studio
```

See **[BUILD.md](BUILD.md)** for signing, TestFlight and Play Store steps.

## Explore the water

Choose **Drive boat**, then pick a GPS destination or tap a buoy. Follow the gold route using **Cruise** and the steering arrows, or choose **Auto-drive**. GPS shows the turn, distance and bearing. At 25 metres the boat stops. **Fish this spot** opens the first-person rod and reel for both anglers. Each keeps their own tackle and gets locally available gear for missing items. Use **At this spot → Change rig** to adjust it before casting.

Use **Camera** to change angles and **Troll** to tow lures. A strike stops the boat and switches the angler with the bite to first person. Without a GPS route, **Fish this spot** fishes the nearest open spot.

Hold the round button to reel. The ring shows how much strain the line is under. Release when the button says **Ease off**, then hold again when it says **Hold to reel**.

### Weather

The game simulates weather offline using the calendar month and the game clock. Its regional references are the [Gold Coast Seaway](https://www.bom.gov.au/climate/averages/tables/cw_040764_All.shtml), [Cairns Aero](https://www.bom.gov.au/climate/averages/tables/cw_031011_All.shtml), [Barbados Meteorological Services](https://www.barbadosweather.org/PDF_Uploads/Climat%20Data.pdf) and [Juneau International Airport](https://www.ncei.noaa.gov/access/services/data/v1?dataset=normals-monthly-1991-2020&format=pdf&stations=USW00025309). Monthly precipitation days guide the chance of a wet game day. The timing of showers and cloud breaks is simulated for play. The skipper shares conditions with the crew.

## Fish with a friend

See [READ-ME.txt](READ-ME.txt) for the Mac launcher, two-window pairing, trolling and the team net. The net window includes a short grace period once a fish is safe alongside. A missed scoop still counts as an unassisted catch. Run `npm test` to exercise the game and the relay together in memory.

The optional browser mode uses a two-player boat server. For a game on trusted Wi-Fi, run this command in the repository root with Node.js 20 or later. It serves the game and the boat API together, so stop the solo server first if it is using port 8123.

```bash
node boat-server.cjs
```

1. Open the same printed LAN address on both devices. The `localhost` link works only on the computer running the server.
2. Choose **Fish with a friend**. One player hosts a boat and privately shares the six-character invite code. The second enters the code and the host accepts the request.
3. The host chooses the water. Both players can fish, signal and help net each other's catches. Keep the server running for the trip.

For separate networks, both browsers need the same HTTPS site serving the game and `/boat/` through one instance of this server. GitHub Pages serves static files and cannot connect the two devices. Each browser origin has its own save.

The server keeps invites, tokens and game events in memory and briefly uses IP addresses to limit requests. It does not write activity logs. See [PRIVACY.md](PRIVACY.md) for details.

---

## Repo layout

| Path | What it is |
|---|---|
| `index.html` | **The game. Source of truth.** Edit this. |
| `boat-server.cjs` | Optional web server for fishing together on two devices |
| `docs/` | Public website, served by GitHub Pages from `main`/`docs` |
| `docs/play/index.html` | **Copy** of `index.html` for the web version (see the rule below) |
| `ios/`, `android/` | Capacitor native projects (portrait-locked) |
| `www/` | Made by `npm run sync`. Ignored by git. |
| `resources/` | App icon (`icon-only.png`) and splash (`logo.png`) source art |
| `icons/`, `screenshots/` | Generated icons and store screenshots or preview video |
| `BUILD.md` | How to build and ship the apps |
| `STORE-LISTING.md` | App Store and Play Store copy |
| `PRIVACY.md` | Local saves and optional boat sessions |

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
| `BAITS`, `HOOKS`, `LINES` | Tackle. Baits and lines use `locs` for availability. Sea lettuce is stocked on both tropical reefs |
| `TIME_BLOCKS`, `TIDES` | Time-of-day and tide states |
| `SPECIES` | 60 real species with diet, habitat, sizes, release rules, bait, time and tide preferences, plus flags like `protected`, `shark`, `sport`, `jumper`, `bite:"slow"` |
| `SET_WINDOWS`, `TAX_SHARK` | Per-species hook-set timing, and the shark that "taxes" fish at each location |
| `LEGENDS` | 8 named record fish (real species only, with conditions to unlock) |
| `ZONES`, `TELLS`, `RETRIEVES`, `RETR_PREF` | Casting zones, water signs, lure retrieve styles |
| `GATHER`, `ENCOUNTERS` | Bait-gathering minigame, wildlife encounters |
| `QUIZZES`, `RANKS`, `GEAR` | 180 questions across 60 badge quizzes, rank ladder, tackle unlocks |
| `PLATES`, `FISH_SHAPES` | Embedded game art and fish shapes |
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

- **Real fishing only.** Real species and habitats. No mythical fish, no golden fish, no rubbish or trash catches.
- **Protected species, sharks and billfish are always released.** They can't go in the Rockpool.
- **The ten new reef fish swim free.** Catching one adds a virtual copy to the Rockpool.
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
