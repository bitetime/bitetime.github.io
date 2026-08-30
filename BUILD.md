# Bite Time — building & shipping the mobile apps

The game is wrapped with **Capacitor**. Everything in this repo is ready;
the only missing pieces on this Mac are Xcode and Android Studio (both need
your Apple ID / Google account to install).

## One-time machine setup (James)

1. **Xcode** — install from the Mac App Store (big download, ~1 hr).
   Then: `sudo xcode-select -s /Applications/Xcode.app` and open Xcode once
   to accept the license + install the iOS platform when prompted.
2. **Android Studio** — download from https://developer.android.com/studio.
   Open it once; the setup wizard installs the SDK + an emulator.

## Day-to-day workflow

The single source of truth is `index.html`. After any game change:

    npm run sync        # copies index.html → www/ and into both native projects

Open in the native IDEs:

    npm run ios         # opens ios/App in Xcode
    npm run android     # opens android/ in Android Studio

Press ▶ in either IDE to run on a simulator/emulator or a plugged-in device.

## iOS — first run & App Store

1. In Xcode: select the **App** target → *Signing & Capabilities* →
   set **Team** to your Apple Developer team. Bundle id is
   `com.hamelsmith.bitetime` (change it there if you prefer another).
2. ▶ on a simulator to sanity-check, then on a real iPhone/iPad
   (plug in, pick the device, run — first time needs "Trust developer"
   in the device Settings).
3. **TestFlight**: Product → Archive → Distribute App → App Store Connect.
   In App Store Connect (appstoreconnect.apple.com): create the app record
   (name "Bite Time", the bundle id, primary language), then the build
   appears under TestFlight — add your son's device via your account.
4. **App Store**: fill the listing (screenshots from a 6.7" simulator and
   a 13" iPad simulator — take them with ⌘S in Simulator), description,
   the privacy questionnaire (answer: **no data collected** — the game has
   no accounts, no ads, no analytics, saves stay on device), age rating
   questionnaire (lands at 4+), then Submit for Review.

## Android — first run & Play Store

1. In Android Studio: let Gradle sync, then ▶ on the bundled emulator.
2. **Signing**: Build → Generate Signed App Bundle → create a keystore
   (SAVE IT + the passwords somewhere safe — losing it means you can
   never update the app). Build the `.aab`.
3. In Play Console (play.google.com/console): create the app, upload the
   `.aab` to **Internal testing** first (instant, installable via a link),
   then promote to Production. Data-safety form: **no data collected /
   shared**. Content rating questionnaire → Everyone.

## What's already done in this repo

- `capacitor.config.json` — app id, name, dark splash, status-bar config
- iOS (Swift Package Manager — no CocoaPods needed) + Android projects
  scaffolded, **portrait-locked**, icons & splash screens generated for
  every size (source art in `resources/`)
- Native bridge in the game (all no-ops on the web):
  - saves mirrored to native **Preferences** storage (iOS can evict
    WebView localStorage — the save survives)
  - **haptics** on the bite alarm, hookset, line snap, tax-man warning
    and every landed fish
  - **screen wake lock** during casts and fights
  - splash auto-hide + status bar hidden for fullscreen play

## Suggested store blurb

> Bite Time — the fishing game where knowing your fish is the upgrade.
> Learn real species, real tides, real seasons across four wild locations.
> Read the water, set the hook, beat the tax man. No ads, no purchases —
> just fishing knowledge, earned.
