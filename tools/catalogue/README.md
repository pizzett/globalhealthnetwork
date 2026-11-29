# Course catalogue

Builds the static catalogue the app browses (APP-03) and downloads from
(APP-04): `catalogue.json`, the signed packages, and a public page per course
(the start of APP-24's links). Any static host serves it.

```
node tools/catalogue/build.mjs <folder of signed packages> \
     --key <public key hex> --key-id test-2026-11 --contact <email> --out site/
```

The site also gets the app's privacy policy (`privacy/`) and help page
(`support/`), built from `pages/*.html`. The `--contact` email is published on
both pages. App Store Connect asks for both addresses, and the app's About
screen links to them.

Every package is checked against the key before it's listed. The app checks
the download's SHA-256 against the catalogue, then the package signature
against its own trusted keys.

**Hosting.** The test catalogue is on Cloudflare Pages, project
`ghln-catalogue`, at https://ghln-catalogue.pages.dev (classic Pages, which
honours `_headers`). To publish a new build of the site:
`npx wrangler pages deploy site --project-name ghln-catalogue --branch main`.
The `_headers` file sets caching and lets the app fetch `catalogue.json`.

**In the app.** Find courses uses https://ghln-catalogue.pages.dev unless a
build sets `EXPO_PUBLIC_CATALOGUE_URL`. Development builds also show an
address box so you can try another catalogue.
