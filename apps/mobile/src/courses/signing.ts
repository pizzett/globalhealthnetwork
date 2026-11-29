// Signed course packages. Pure TypeScript (no React Native), shared by the
// app, which verifies, and tools/package-signer, which signs.
//
// A signed package is the pptx2scorm SCORM zip with two files added:
//
//   ghln/manifest.json   what the course is: id, listing, and the SHA-256 of
//                        every other file in the zip
//   ghln/signature.json  { alg: "Ed25519", keyId, sig } over the exact bytes of
//                        manifest.json
//
// The app installs a package only if the signature checks against a key built
// into the app, every file's hash matches, and nothing extra is in the zip.
// This is the app's half of the PRD's signing design (signing service, managed
// keys, "the app checks the package signature against a public key built into
// the app"). Sponsors can't alter a course after the platform signs it.
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import type { CourseListing } from './listing';

export const MANIFEST_PATH = 'ghln/manifest.json';
export const SIGNATURE_PATH = 'ghln/signature.json';
export const FORMAT = 'ghln-course/1';

export type PackageManifest = {
  format: typeof FORMAT;
  courseId: string;
  /** The listing as the platform approved it; `verified` is set by the app, not stored. */
  listing: Omit<CourseListing, 'verified'>;
  /** Relative path to lower-case hex SHA-256, for every file except the two in ghln/. */
  files: Record<string, string>;
  signedAt: string;
};

export type PackageSignature = { alg: 'Ed25519'; keyId: string; sig: string };

/** Public keys the app trusts, by key id. Hex-encoded 32-byte Ed25519 keys. */
export type TrustedKeys = Record<string, string>;

export class PackageError extends Error {}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function hashHex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

/**
 * Checks a package's signature and contents. Returns its manifest if it is
 * signed by a trusted key and intact, null if it isn't signed at all, and
 * throws PackageError if it is signed but anything doesn't match.
 */
export function verifyPackage(files: Map<string, Uint8Array>, trusted: TrustedKeys): PackageManifest | null {
  const manifestBytes = files.get(MANIFEST_PATH);
  const sigBytes = files.get(SIGNATURE_PATH);
  if (!manifestBytes && !sigBytes) return null;
  if (!manifestBytes || !sigBytes) throw new PackageError('The course package is incomplete: its signature or manifest is missing.');

  let sig: PackageSignature;
  try {
    sig = JSON.parse(dec.decode(sigBytes));
  } catch {
    throw new PackageError('The course signature is unreadable.');
  }
  if (sig.alg !== 'Ed25519') throw new PackageError(`Unsupported signature type ${sig.alg}.`);
  const key = trusted[sig.keyId];
  if (!key) throw new PackageError(`The course was signed with a key this app doesn't trust (${sig.keyId}).`);
  let ok = false;
  try {
    ok = ed25519.verify(hexToBytes(sig.sig), manifestBytes, hexToBytes(key));
  } catch {
    ok = false;
  }
  if (!ok) throw new PackageError('The course signature does not match. It may have been altered.');

  const manifest = JSON.parse(dec.decode(manifestBytes)) as PackageManifest;
  if (manifest.format !== FORMAT) throw new PackageError(`Unsupported course format ${manifest.format}.`);

  const listed = new Set(Object.keys(manifest.files));
  for (const [path, bytes] of files) {
    if (path === MANIFEST_PATH || path === SIGNATURE_PATH) continue;
    const want = manifest.files[path];
    if (!want) throw new PackageError(`The course contains a file it wasn't signed with: ${path}`);
    if (hashHex(bytes) !== want) throw new PackageError(`A course file has been altered: ${path}`);
    listed.delete(path);
  }
  if (listed.size) throw new PackageError(`The course is missing files: ${[...listed].slice(0, 3).join(', ')}`);
  return manifest;
}

// ---- Signing (used by tools/package-signer, never by the app) ---------------

export function buildManifest(
  courseId: string,
  listing: Omit<CourseListing, 'verified'>,
  files: Map<string, Uint8Array>,
  now = new Date(),
): PackageManifest {
  const hashes: Record<string, string> = {};
  for (const path of [...files.keys()].sort()) {
    if (path.startsWith('ghln/')) continue;
    hashes[path] = hashHex(files.get(path)!);
  }
  return { format: FORMAT, courseId, listing, files: hashes, signedAt: now.toISOString() };
}

export function signManifest(manifest: PackageManifest, keyId: string, secretKeyHex: string) {
  const manifestBytes = enc.encode(JSON.stringify(manifest, null, 1));
  const signature: PackageSignature = {
    alg: 'Ed25519',
    keyId,
    sig: bytesToHex(ed25519.sign(manifestBytes, hexToBytes(secretKeyHex))),
  };
  return { manifestBytes, signatureBytes: enc.encode(JSON.stringify(signature)) };
}

export function newKeyPair() {
  const { secretKey, publicKey } = ed25519.keygen();
  return { secretKeyHex: bytesToHex(secretKey), publicKeyHex: bytesToHex(publicKey) };
}
