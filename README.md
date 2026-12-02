# EachOne (Global Health Learning Network)

A free, offline-first learning app for health workers and the public, funded by
sponsors who author courses in PowerPoint. The product requirements are in the
PRD (kept in the project files, draft v0.2).

Courses are built by **pptx2scorm** (a separate repository), which turns a
templated PowerPoint deck into an Adapt course.

## What's here (Phase 0: validate)

| Path | What it is |
| --- | --- |
| `apps/website` | The public website, eachonelearn.org (static; deploy notes inside) |
| `apps/mobile` | Prototype app (Expo, React Native, TypeScript). Plays pptx2scorm courses offline in a web view and keeps the learner's record on the phone |
| `tools/player-check` | Desk check that plays a course through the app's bridge in headless Chromium, with a simulated learner |
| `docs/phase-0` | How to test on a phone, and Phase 0 findings |
| `prototypes/recognition` | Standalone prototype of portable recognition: issuer, phone holder, Course B SCORM package, mock LMS and tests. Not connected to the app yet |

Phase 0 decides the course player: Adapt in an offline web view, or a native
player. This repository holds the web view prototype first; the native spike
follows. See `docs/phase-0/how-to-test.md`.

## Quick start

```
cd apps/mobile
npm install
npx expo start
```

Then open it in Expo Go on a phone. For release builds and timings, see the
how-to-test doc.

## Licensing note

The bundled sample course contains the Adapt framework, which is GPLv3; its
licence and source notices are inside the zip (`licences/`). The PRD's legal
review must cover shipping Adapt inside the app before any store release.
