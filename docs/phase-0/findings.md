# Phase 0 findings: course player

Status: desk check plus a first iPhone test in Expo Go, 28 November 2026. No reference Android phone results yet.

## Question

PRD open question: does the app play pptx2scorm (Adapt) courses in an offline
web view, or use a native player? Gate: the chosen player meets the
performance targets on the reference device and is acceptable to App Store
review.

## What was built

- **Web view player** (`apps/mobile/src/screens/PlayerScreen.tsx`). Plays the
  unmodified SCORM 1.2 zip from local files. The app is the LMS: its SCORM API
  (`src/player/bridge.js`) keeps the record on the phone.
- **Native player spike** (`src/screens/NativePlayerScreen.tsx`). Draws the
  same course from its Adapt JSON with React Native views, for text, graphic,
  accordion and multiple choice only. The other 14 component types in the
  sample show a placeholder.

Both log the same timings (app start, install, first screen, page change).

## Desk check results (headless Chromium, 390×844, Riverside sample, 4.1 MB)

Functional checks, all passing: the course finds the app's SCORM API with no
network; a simulated learner completes it and the record says **passed**;
nothing is fetched from the internet; no script errors; on reopening, all six
sections show complete and the result is kept.

| Measure | No throttle | CPU slowed 6x | PRD target |
| --- | --- | --- | --- |
| Install (unzip and write) | 52 ms | 55 ms | none set |
| First screen (slower of 2 opens) | 426 ms | 2.7 s | under 5 s (cold start) |
| Page change, median | 90 ms | 404 ms | under 1 s |
| Page change, 90th percentile | 199 ms | 980 ms | under 1 s |
| Page change, slowest | 249 ms | 2.2 s | under 1 s |

**Reading.** A desktop CPU slowed 6x is a rough stand-in for a cheap phone,
not a measurement of one. It doesn't model the phone's slower storage, its
2 GB of memory or Android's web view. On these numbers the web view is close
to the page-change target, with the slowest changes over it, so the reference
phone result will decide it. The native spike hasn't been measured off a
phone, because it only runs as a real app.

## First phone test (Paul's iPhone, Expo Go, web view player)

| Measure | Result | PRD target |
| --- | --- | --- |
| App start (JS only) | 83 ms | under 5 s |
| Install Riverside (4.1 MB) | 290 ms | none set |
| Open course to first screen | 359 ms | under 5 s |
| Page change | 210 ms | under 1 s |

One sample each, in Expo Go, which runs slower than a release build.

The first test showed Adapt's "not connected to the Learning Management
System" pop-up: Adapt checks its connection with `fetch()`, which phone web
views refuse for local files. Fixed in the bridge (PR #1); Paul retested and it
works.

## Not yet known

- Timings on the reference phone (Android Go-class, 2 GB RAM, Android 10),
  for both players. See `how-to-test.md`.
- Memory: whether the web view is killed on a 2 GB phone, especially with
  video. The app reports it if that happens.
- App Store review (guidelines 4.2 and 2.5.2). Not checked yet. Desk notes:
  the course is content in a web view, not downloaded executable code that
  changes the app's features, and the app has native screens around it, but
  only Apple's review settles it.
- The GPLv3 question for shipping Adapt inside the app (legal review, per the PRD).

## Cost of the native option, from the spike

Four component types took about 350 lines. The sample course uses 18 types
(text, mcq, matching, media, graphic, narrative, accordion, flipCards,
hotgraphic, htmlModule, tabs, timer, acknowledge, textinput, reflection,
sortPiles, numeric, assessmentResults), plus assessment rules, trickle,
branching and completion tracking that Adapt does today. A native player is
roughly a rebuild of the course runtime, and every new pptx2scorm layout
would need building twice.
