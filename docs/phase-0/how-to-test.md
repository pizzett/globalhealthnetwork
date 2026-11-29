# Phase 0: testing the web view player

This prototype answers one PRD question: can an unmodified pptx2scorm (Adapt)
course play well enough, offline, inside a phone app's web view? It is the
"Adapt in an offline web view" option. The native player spike comes next.

## What the prototype does

- **Library screen.** Lists the courses on the phone with their status (Not
  started, In progress, Passed). Installs the bundled Riverside sample, or any
  pptx2scorm SCORM 1.2 zip from a web link.
- **Player screen.** Opens the course from local files in a web view. The app
  supplies the SCORM 1.2 API itself (`src/player/bridge.js`), so the course
  needs no LMS and no connection. Each change to the learner's record is saved
  to a file on the phone within half a second.
- **Timings.** Records app start, course install, first screen and every page
  change, and compares them with the PRD targets. Tap the timing in the
  player's top bar to see them, or "Share timings" in the library.

Nothing is sent to a server, and the course can't load anything from the
internet. Web links in a course open in the phone's browser.

## Quick look on your own phone (Expo Go)

Good for seeing it work. Not for timings, because Expo Go runs a slower
development build.

1. Install **Expo Go** from Google Play or the App Store.
2. On your PC, in `apps/mobile`: `npm install`, then `npx expo start`.
3. Scan the QR code with Expo Go (Android) or the Camera app (iPhone). The PC
   and phone must be on the same Wi-Fi.

## Real timings on the reference phone (release build)

The PRD's reference device is an Android Go-class phone with 2 GB RAM on
Android 10 (to be confirmed). Timings only count from a release build.

**Option A, EAS (no Android Studio needed).** Needs a free Expo account.

```
npm install -g eas-cli
cd apps/mobile
eas build -p android --profile preview
```

It gives a link to an APK. Open it on the phone to install.

The preview profile turns on the test tools (timings, Native spike, install
from a link), which release builds otherwise hide.

**Option B, local build.** Needs Android Studio and USB debugging on.
`EXPO_PUBLIC_TEST_TOOLS=1 EXPO_PUBLIC_TRUST_TEST_KEY=1 npx expo run:android --variant release`

**Then, on the phone:**

1. Turn on flight mode, to prove it works offline. (Install the course first if
   you're using a web link.)
2. Install the Riverside sample, open it, and work through the whole course.
3. Close and reopen the app, open the course again, and check it resumes.
4. Open each section from the menu a few times for page-change samples.
5. Library → **Share timings**, and send them to the project.

For the native part of a cold start, which the app can't see itself, with the
phone on USB:

```
adb shell am force-stop org.eachonelearn.app
adb shell am start -W -n org.eachonelearn.app/.MainActivity
```

`TotalTime` is the cold start to first frame. Run it five times and keep the
median.

## Desk check without a phone

`tools/player-check/check.mjs` plays the same course through the same bridge
in headless Chromium at phone size, with the CPU slowed (6x by default) as a
rough stand-in for a cheap phone. A simulated learner completes the course,
then it is reopened from the saved record.

```
cd tools/player-check && npm install && npx playwright install chromium
node check.mjs                      # the Riverside sample
node check.mjs path/to/course.zip --cpu 4
```

It writes screenshots and `report.json` to `tools/player-check/out/`. Its
numbers show whether something is badly wrong. They are not phone numbers.

## Known gaps in this prototype

- SCORM 1.2 only. pptx2scorm's 2004 output would need `API_1484_11` in the bridge.
- Courses are trusted as they are. Signed packages (PRD security requirements)
  come later.
- No learner name. Certificates (APP-08) aren't built yet.
- On Android, `injectedJavaScriptBeforeContentLoaded` needs a recent Android
  System WebView. If the course says it can't find the LMS, update "Android
  System WebView" from Google Play and try again, and note it as a finding.

## TestFlight (iPhone)

Needs the Apple Developer account. The `testflight` build profile makes a
store build without the test tools, which trusts the test signing key so the
sample catalogue still installs.

```
cd apps/mobile
eas build -p ios --profile testflight
eas submit -p ios --profile testflight --latest
```

The first build asks you to sign in to Apple and lets EAS create the
certificates. App Store Connect then needs the privacy policy and support
addresses: https://ghln-catalogue.pages.dev/privacy/ and /support/.
