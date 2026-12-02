# EachOne website (eachonelearn.org)

The public site for the EachOne app: what it is, how organisations publish
courses, help, and the privacy policy. It's the App Store Marketing URL.

Plain static HTML and one stylesheet. No build step, no scripts, no web fonts,
no cookies or analytics. Pages: `/`, `/organisations/`, `/support/`,
`/privacy/`, plus `404.html`. `_headers` sets security headers on Cloudflare
Pages. (This README is uploaded too; it's harmless.)

## Deploy (Cloudflare Pages, from Paul's PC)

First time only, in the repo root:

```
npx wrangler pages project create eachone-site --production-branch main
```

Every deploy:

```
npx wrangler pages deploy apps/website --project-name eachone-site --branch main
```

Then, once, in the Cloudflare dashboard: Workers & Pages > eachone-site >
Custom domains > add `eachonelearn.org` and `www.eachonelearn.org`. Because
the domain is on the same Cloudflare account, the DNS records are added for you.

`eachonelearn.com` should redirect to `.org`. On the `eachonelearn.com` zone:
Rules > Redirect Rules > create from the "Redirect from one domain to another"
template, target `https://eachonelearn.org`, keep the path, 301. The zone
needs a proxied DNS record for the rule to fire (for example `A @ 192.0.2.1`
and `CNAME www @`, both orange cloud).

## Keeping the policy in step with the app

`privacy/` and `support/` have the same wording as the copies the catalogue
build publishes (`tools/catalogue/pages`). If you change one, change both.
Once this site is live, the app's About screen and App Store Connect can point
at `https://eachonelearn.org/privacy/` and `/support/` instead.

## TestFlight / App Store link

The home page links to the public TestFlight beta,
https://testflight.apple.com/join/9zVYrzk4. Swap it for the App Store listing at launch.
