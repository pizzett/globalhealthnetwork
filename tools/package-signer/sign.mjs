// Signs a pptx2scorm SCORM zip as a platform course package (see
// apps/mobile/src/courses/signing.ts for the format).
//
//   node tools/package-signer/sign.mjs course-SCORM12.zip listing.json \
//        --id riverside --key path/to/key.json --out riverside.ghln.zip
//
//   node tools/package-signer/sign.mjs --new-key test-2026-11 > key.json
//
// listing.json holds the listing without "verified": sponsor, provenance,
// version, language, minAge, cpdHours. The key file holds keyId,
// secretKeyHex and publicKeyHex. Keep real keys out of the repository; in
// production signing moves into the signing service with managed keys.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/mobile');
const load = (p) => import(pathToFileURL(join(mobile, p)).href);
const { buildManifest, signManifest, newKeyPair, verifyPackage, MANIFEST_PATH, SIGNATURE_PATH } = await load('src/courses/signing.ts');
const { unpackCourseZip } = await load('src/courses/unpack.ts');
const { zipSync } = await import(pathToFileURL(join(mobile, 'node_modules/fflate/esm/index.mjs')).href);

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};

const newKey = flag('--new-key');
if (newKey) {
  console.log(JSON.stringify({ keyId: newKey, ...newKeyPair() }, null, 1));
  process.exit(0);
}

const id = flag('--id');
const keyPath = flag('--key');
const out = flag('--out');
const [zipPath, listingPath] = args;
if (!id || !keyPath || !out || !zipPath || !listingPath) {
  console.error('Usage: sign.mjs <scorm.zip> <listing.json> --id <course-id> --key <key.json> --out <package.zip>');
  process.exit(2);
}

const key = JSON.parse(readFileSync(keyPath, 'utf8'));
const listing = JSON.parse(readFileSync(listingPath, 'utf8'));
delete listing.verified;
const course = unpackCourseZip(new Uint8Array(readFileSync(zipPath)));
for (const p of course.files.keys()) if (p.startsWith('ghln/')) course.files.delete(p);

const manifest = buildManifest(id, listing, course.files);
const { manifestBytes, signatureBytes } = signManifest(manifest, key.keyId, key.secretKeyHex);
const files = new Map(course.files);
files.set(MANIFEST_PATH, manifestBytes);
files.set(SIGNATURE_PATH, signatureBytes);

// Check our own output before writing it.
verifyPackage(files, { [key.keyId]: key.publicKeyHex });
writeFileSync(out, zipSync(Object.fromEntries(files), { level: 6 }));
console.log(`Signed ${id} (${files.size} files) with ${key.keyId} -> ${out}`);
