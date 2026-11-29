# Course catalogue

Builds the static catalogue the app browses (APP-03) and downloads from
(APP-04): `catalogue.json`, the signed packages, and a public page per course
(the start of APP-24's links). Any static host serves it.

```
node tools/catalogue/build.mjs <folder of signed packages> \
     --key <public key hex> --key-id test-2026-11 --out site/
```

Every package is checked against the key before it's listed. The app checks
the download's SHA-256 against the catalogue, then the package signature
against its own trusted keys.

**Hosting.** Not set up yet (the PRD leaves the cloud provider open). For the
pilot, Cloudflare Pages is the simplest fit, since pptx2scorm's page already
uses it: `npx wrangler pages deploy site --project-name <name>`. The `_headers`
file sets caching and lets the app fetch `catalogue.json`.

**In the app.** Set `EXPO_PUBLIC_CATALOGUE_URL` when building, or type the
address on the Find courses screen in a test build.
