# Package signer

Signs a pptx2scorm SCORM zip as a platform course package. The format and the
app's checks are in `apps/mobile/src/courses/signing.ts`.

```
node tools/package-signer/sign.mjs --new-key test-2026-11 > key.json
node tools/package-signer/sign.mjs course-SCORM12.zip listings/riverside.json \
     --id riverside --key key.json --out riverside.zip
```

- `listings/` holds each course's listing: sponsor, provenance, version,
  language, minimum age (APP-23) and CPD hours.
- **Keys never go in this repository.** The test key `test-2026-11` is in the
  project files (`keys/test-signing-key.json`). The app trusts it only in
  development and internal test builds (`apps/mobile/src/courses/trustedKeys.ts`).
- In production, signing moves into the signing service with managed keys
  (PRD BE requirements), and its public key replaces the test key in the app.
