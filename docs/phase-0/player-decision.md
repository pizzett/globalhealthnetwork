# Phase 0 decision: course player

28 November 2026 · **Provisional.** Decided without the reference Android
phone test, at Paul's request. It stands unless one of the revisit triggers
below fires.

## Decision

**The app plays courses with Adapt (pptx2scorm output) in an offline web view,
inside a React Native app built with Expo.** The native player is not built.

This settles the PRD open question "Does the app play Adapt courses in a web
view, or use a native player?" for the pilot, and confirms React Native with
Expo for the app shell.

## Why

1. **It works, on a real phone, offline.** On Paul's iPhone (Expo Go, which is
   slower than a release build) the Riverside course opened in 0.36 s and
   changed page in 0.21 s, against PRD targets of 5 s and 1 s. In the desk
   check a simulated learner passed the course, the record stayed on the
   device, and it resumed correctly.
2. **The native option is a rebuild of the course runtime.** The spike drew 4
   of the 18 component types in the Riverside sample in about 350 lines,
   without assessment rules, trickle, branching or completion tracking. Every
   new pptx2scorm layout would have to be built twice, once in Adapt for SCORM
   exports and once natively. For a one-person team that's the deciding cost.
3. **One output serves everything.** The same build is the app's course, the
   portal preview, the SCORM export and the future PC player (APP-20).

## What we don't know yet (the risk we're accepting)

| Unknown | Evidence so far | How we'll find out |
| --- | --- | --- |
| Speed on a 2 GB Android Go phone | Desktop CPU slowed 6x: page change median 0.4 s, 90th percentile 0.98 s, slowest 2.2 s. Close to the 1 s target, but not a phone | Release build on a reference phone, or an Android emulator on Paul's PC with a low-memory profile as an interim check |
| Web view killed for memory on 2 GB phones, especially with video | None | Same test; the app already reports a web view crash |
| App Store review | Desk reading only (below) | Submit an early build through TestFlight and App Review before Phase 1 build-out |
| GPLv3 Adapt inside a store app | None | Legal review, as the PRD already requires |

## App Store guidelines: desk reading

Read from Apple's App Review Guidelines on 28 November 2026. Only Apple's
review settles this.

- **2.5.2** says apps may not "download, install, or execute code which
  introduces or changes features or functionality of the app". A downloaded
  course contains Adapt's JavaScript. Our case is that a course is content the
  app displays, not a change to what the app does, but the code is still code.
- **4.7** is the clearer route. It allows "HTML5 and JavaScript mini apps" not
  embedded in the binary, if the app meets 4.7.1 to 4.7.5. Taking courses as
  HTML5 mini apps, those rules mean:
  - **4.7.1:** follow the privacy rules (we hold no learner data centrally); a
    way to report content and respond in good time (APP-22 and the 24-hour
    triage already planned); filtering objectionable material (sponsor vetting
    and review). "Block abusive users" has little meaning with no user
    accounts or user content, but say so in the review notes.
  - **4.7.2:** don't expose native APIs to the course without Apple's
    permission. Our bridge passes only SCORM data and timings, and links open
    in the phone's browser. Keep it that way.
  - **4.7.3:** don't share data or permissions with a course without consent
    each time. The course gets nothing but its own SCORM record. The learner's
    name (APP-02) must not be passed to a course without asking.
  - **4.7.4:** an index of the courses in the app with universal links to each.
    The catalogue (APP-03) is the index; universal links to each course are new
    work.
  - **4.7.5:** a way to flag courses above the app's age rating and restrict
    them by age. New work: an age rating on each listing, and a declared-age
    check in the app.
- **4.2** needs features "beyond a repackaged website". The app has a native
  catalogue, offline downloads, the learning record, certificates and reporting
  around the courses, so this is likely met once those exist. The prototype
  alone would not meet it.

**Fallback if Apple rejects the Adapt approach:** a native player on iOS only,
as the PRD's risk table already allows, with Android keeping Adapt.

## Revisit triggers

Revisit this decision if any of these happens:

- On the reference Android phone, page changes miss 1 s at the 90th percentile,
  or the course takes longer than 5 s to open, or the web view is killed for
  memory in normal use.
- App Review rejects a build under 2.5.2, 4.2 or 4.7.
- Legal review finds GPLv3 terms block store distribution of Adapt.

## Follow-ups this creates

1. **Web view isolation on Android (APP-05).** The prototype opens courses with
   file access, so a course's script could read other files in the app's
   storage, such as other courses' records. Before real courses ship, serve
   courses through Android's WebViewAssetLoader (or a local scheme) limited to
   the course's own folder. iOS already limits reads to the course folder.
   **Done (1 December 2026):** Android now opens each course from its own
   origin, `https://<course id>.course.invalid/`, answered by the app from
   that course's folder only, with web view file access turned off. The file
   server is a small patch to react-native-webview
   (`apps/mobile/patches/`, `CourseFiles.java`), checked at the desk by
   `tools/android-course-files/check.mjs` and
   `tools/player-check/check.mjs --android`. Still to confirm on a real
   Android phone.
2. **PRD changes:** see below.
3. **TestFlight submission** of a cut-down app (catalogue, one course, record,
   report button) to test App Review early. Needs an Apple Developer account.
4. **Reference phone test** when a device is available; the test steps are in
   `how-to-test.md`.

## Proposed PRD changes (v0.2 → v0.3)

- **Technology stack, Mobile app:** "TypeScript, React Native with Expo
  (confirmed provisionally in Phase 0, November 2026)".
- **Technology stack, Course player:** "Adapt (pptx2scorm output) in an offline
  web view, provisional until tested on the reference Android phone and by App
  Review. See Phase 0 player decision."
- **APP-05:** keep the Adapt branch; drop "or a native player"; add "Adapt's
  connection check and other local requests are answered by the bridge".
- **New Must requirements from guideline 4.7:** an age rating on each course
  listing with a declared-age check in the app (4.7.5); a universal link for
  each course in the catalogue (4.7.4).
- **Open questions:** mark the player question answered (provisionally), with
  the revisit triggers.
- **Risks, "App Store rejects an Adapt player":** add the 4.7 conditions and
  the early TestFlight submission as mitigations.
