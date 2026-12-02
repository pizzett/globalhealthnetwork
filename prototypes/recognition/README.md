# Portable recognition prototype

A standalone, working prototype of the recognition claim in PRD v0.8
(REC-01, REC-04, REC-12 to REC-17) and the design brief
`plans/rpl-verification-design.md`. It is deliberately **not** connected to the
EachOne app or catalogue: everything it needs is in this folder, so the
mechanic can be tested end to end on its own.

To try it yourself with an iPhone, follow **[TRY-IT.md](TRY-IT.md)**.

## The pieces

| Piece | Folder | Stands in for |
| --- | --- | --- |
| Credential issuer | `server/platform.mjs` (`issue`) | BE-05: signs a completion bound to the phone's key (REC-01, REC-12) |
| Recognition service | `server/platform.mjs` (the rest) | BE-15: claim sessions, one-time challenges, claim checks, signed results, claim log (REC-13, REC-15, REC-17) |
| Phone holder | `holder/` | The EachOne app: holds the device key and credentials, scans the QR code, signs (REC-12, REC-14) |
| Course B | `course-b/` | The SCORM 1.2 recognition package an employer loads into its LMS (REC-13) |
| Mock LMS | `lms/` | An employer's LMS: a SCORM 1.2 run-time that launches Course B |
| Claim log | `admin/` | The education lead's claim report (REC-17), plus a revoke button |
| Approved lists | `config/approved-lists.json` | An organisation's approved courses per requirement, with minimum version and recency rule (REC-04) |

One Node process (`server/server.mjs`, no dependencies, Node 22+) serves the API and all
the pages.

## How a claim runs

```
 LMS (work computer)          Course B                  Platform                  Phone (holder)
 ───────────────────          ────────                  ────────                  ──────────────
 launch Course B  ──────────▶ read name + ID
                              make a nonce
                              open session ───────────▶ session, challenge,
                                                        short code, poll token
                              show QR (claim URL) ◀────
                                                                       ◀──────── scan QR / type code
                                                        org, requirement ──────▶ consent screen
                                                                                 sign claim text with
                                                                                 the device key
                                                        ◀──────── credential + signature
                                                        checks (below), sign
                                                        result, log it
                              poll with token ────────▶ signed result
                              check signature, session,
                              nonce, org, requirement,
                              learner ID
 lesson_status = passed ◀──── only if all of that holds
```

The phone signs `ghln-claim-v1|session|challenge|org|requirement|credential ID`,
so a signature made for one claim can't be used for another.

The platform's checks, in order (REC-15):

1. The challenge exists, hasn't expired (3 minutes) and hasn't been used. It is
   used up by the first answer, right or wrong.
2. Authentic: the credential is signed by the issuer key and unchanged.
3. Not revoked.
4. Same phone: the claim text is signed by the device key inside the credential.
5. Not expired.
6. Approved: the course is on this requirement's list, at or above the minimum
   version, and within the organisation's recency rule.
7. Same name: the credential's name matches the LMS's name (REC-16: case,
   accents, punctuation, either order, initials).

Course B acts only on a result signed by the recognition service, checked with
the public key in its `config.json`, and only if the result names its own
session, its own nonce, its organisation and requirement, and the LMS learner
ID. The approved list is not in the package; it stays on the server.

## What's stored where

- **Phone:** the device key (made non-exportable) and the signed credentials.
- **Server:** its own signing keys (`.keys/`, made on first run), credential
  IDs with a valid/revoked status, the approved lists, claim sessions in memory
  (30 minutes), and the claim log (`.data/claim-log.jsonl`). No list of who
  completed what, as decided on 2 December 2026.
- **Course B package:** server address, organisation and requirement IDs,
  and the result-signing public key.

## Run it

Needs Node 22 or later. No `npm install` needed.

```
cd prototypes/recognition
npm start               # http://localhost:8787
npm test                # 26 tests
```

`npm test` runs the HTTP-level claim tests, the name-match tests, a package
build test and five browser tests that drive the real pages (phone holder and
mock LMS with Course B in an iframe) in headless Chromium. The browser tests
skip themselves if Playwright isn't installed; to include them, run
`npm install --no-save playwright` and `npx playwright install chromium` first.

Tests cover: happy path (QR and typed code), wrong device, tampered credential,
forged credential, course not on the approved list, version too old, replayed
challenge, replayed signature against a new session, replayed or forged result
handed to Course B, expired QR code, name mismatch, recency rule, expired
credential, revoked credential, and the claim log.

To build a package for a real LMS such as SCORM Cloud:

```
npm run package -- --server https://<public https address of this server>
```

It writes `dist/course-b-northside-test-hand-hygiene.zip`. Rebuild it whenever
the server address changes.

## How it differs from the real thing

| Prototype | Product |
| --- | --- |
| Device key is a WebCrypto P-256 key made non-exportable and kept in Safari's storage. No biometric prompt | Key in the Secure Enclave or Android Keystore, each use behind Face ID, fingerprint or passcode (REC-12) |
| Credential is a compact signed token (JWS shape, ES256) | A W3C Verifiable Credential from a standard library (BE-05). Same contents and holder binding |
| Platform keys are files in `.keys/` | Cloud key management service (BE-09) |
| Sessions in memory, one process | Durable store with rate limits on sessions and submissions (REC-15) |
| Approved lists in a JSON file, logged once at start | Edited through WEB-26, every change logged with who and when |
| Testers can backdate a completion and pick "wrong device" or "tampered" on the phone | Not in the app |
| Admin token printed at start | Organisation accounts |
| SCORM 1.2 only | SCORM 1.2 or 2004, cmi5 later (REC-13) |

As the PRD says, SCORM runs in the learner's browser, so someone with
developer tools could set "passed" in the LMS without the platform. That is
equally true of Course A. The claim log exists so an education lead can
reconcile LMS completions against passed claims.

## Third-party code

`course-b/lib/qrcode.js` is qrcode-generator 1.4.4 by Kazuhiko Arase, MIT
licence (notice at the top of the file).
