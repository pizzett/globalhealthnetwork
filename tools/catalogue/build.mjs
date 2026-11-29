// Builds the static course catalogue: a folder any static host can serve
// (Cloudflare Pages, S3 and a CDN, GitHub Pages).
//
//   node tools/catalogue/build.mjs <folder of signed packages> --key <public key hex> \
//        --key-id test-2026-11 --contact <email> --out site/ [--base-url https://example.org]
//
// Output:
//   catalogue.json                the list the app reads (APP-03)
//   packages/<id>-<version>.zip   each signed package (APP-04)
//   courses/<id>/index.html       a public page per course, for links (APP-24)
//   index.html                    a plain list of courses
//   privacy/, support/            the app's privacy policy and help pages,
//                                 from pages/*.html (App Store Connect needs both)
//
// Every package is verified before it is listed, so the catalogue can only
// offer courses the platform signed. Course content is protected by the
// package signature; the catalogue file itself is not signed yet.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/mobile');
const load = (p) => import(pathToFileURL(join(mobile, p)).href);
const { verifyPackage, hashHex } = await load('src/courses/signing.ts');
const { unpackCourseZip } = await load('src/courses/unpack.ts');
const { catalogueEntryPath } = await load('src/catalogue/format.ts');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const keyHex = flag('--key');
const keyId = flag('--key-id');
const out = resolve(flag('--out') ?? 'site');
const baseUrl = (flag('--base-url') ?? '').replace(/\/$/, '');
const contact = flag('--contact');
const [inDir] = args;
if (!inDir || !keyHex || !keyId || !contact || !/^[^@\s]+@[^@\s]+$/.test(contact)) {
  console.error('Usage: build.mjs <packages folder> --key <public key hex> --key-id <id> --contact <email> --out <folder> [--base-url <url>]');
  process.exit(2);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#1b2730}
h1,h2{color:#0b4f6c}h2{font-size:1.2rem;margin-top:1.8rem}li{margin:.75rem 0}.meta{color:#4a5a64;font-size:.9rem}</style></head><body>${body}</body></html>`;

mkdirSync(join(out, 'packages'), { recursive: true });
const courses = [];
for (const name of readdirSync(inDir).filter((n) => n.endsWith('.zip')).sort()) {
  const bytes = new Uint8Array(readFileSync(join(inDir, name)));
  const unpacked = unpackCourseZip(bytes);
  const manifest = verifyPackage(unpacked.files, { [keyId]: keyHex });
  if (!manifest) throw new Error(`${name} is not signed`);
  const { courseId: id, listing } = manifest;
  const pkg = catalogueEntryPath(id, listing.version);
  copyFileSync(join(inDir, name), join(out, pkg));
  courses.push({
    id,
    title: unpacked.title,
    ...listing,
    sizeBytes: bytes.length,
    sha256: hashHex(bytes),
    package: pkg,
    page: `courses/${id}/`,
  });
  mkdirSync(join(out, 'courses', id), { recursive: true });
  writeFileSync(
    join(out, 'courses', id, 'index.html'),
    page(unpacked.title, `<h1>${esc(unpacked.title)}</h1>
<p class="meta">By ${esc(listing.sponsor)} · version ${esc(listing.version)}${listing.minAge ? ` · ages ${listing.minAge}+` : ''}</p>
<p>This free course opens in the Global Health Learning Network app, and works offline once downloaded.</p>`),
  );
  console.log(`Listed ${id} ${listing.version} (${(bytes.length / 1048576).toFixed(1)} MB)`);
}

const catalogue = { format: 'ghln-catalogue/1', generatedAt: new Date().toISOString(), baseUrl, courses };
writeFileSync(join(out, 'catalogue.json'), JSON.stringify(catalogue, null, 1));
writeFileSync(
  join(out, 'index.html'),
  page('Courses', `<h1>Courses</h1><ul>${courses
    .map((c) => `<li><a href="${c.page}">${esc(c.title)}</a><br><span class="meta">${esc(c.sponsor)}</span></li>`)
    .join('')}</ul>`),
);
// The privacy policy and help pages the app links to.
const pagesDir = join(dirname(fileURLToPath(import.meta.url)), 'pages');
const updated = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
for (const [name, title] of [['privacy', 'Privacy policy'], ['support', 'Help and contact']]) {
  const body = readFileSync(join(pagesDir, `${name}.html`), 'utf8')
    .replaceAll('{{CONTACT}}', esc(contact))
    .replaceAll('{{UPDATED}}', updated);
  mkdirSync(join(out, name), { recursive: true });
  writeFileSync(join(out, name, 'index.html'), page(title, body));
}
// Let the app fetch the catalogue from any origin, and keep it fresh.
writeFileSync(
  join(out, '_headers'),
  '/catalogue.json\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=300\n/packages/*\n  Cache-Control: public, max-age=31536000, immutable\n',
);
console.log(`Catalogue: ${courses.length} course(s) in ${out}`);
