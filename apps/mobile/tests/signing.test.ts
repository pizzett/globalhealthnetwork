import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strToU8 } from 'fflate';
import { unpackCourseZip } from '../src/courses/unpack.ts';
import {
  buildManifest, newKeyPair, PackageError, signManifest, verifyPackage, MANIFEST_PATH, SIGNATURE_PATH,
} from '../src/courses/signing.ts';

const listing = { sponsor: 'Test Org', provenance: { kind: 'original' as const }, version: '1', language: 'en', minAge: 0, cpdHours: 1 };

function signed(keyId = 'k1') {
  const key = newKeyPair();
  const files = new Map<string, Uint8Array>([['index.html', strToU8('<p>hi</p>')], ['course/en/a.json', strToU8('{}')]]);
  const { manifestBytes, signatureBytes } = signManifest(buildManifest('c1', listing, files), keyId, key.secretKeyHex);
  files.set(MANIFEST_PATH, manifestBytes);
  files.set(SIGNATURE_PATH, signatureBytes);
  return { files, trusted: { [keyId]: key.publicKeyHex } };
}

test('a correctly signed package verifies and gives its listing', () => {
  const { files, trusted } = signed();
  const m = verifyPackage(files, trusted);
  assert.equal(m?.courseId, 'c1');
  assert.equal(m?.listing.sponsor, 'Test Org');
});

test('an unsigned package returns null', () => {
  assert.equal(verifyPackage(new Map([['index.html', strToU8('x')]]), {}), null);
});

test('a changed file is caught', () => {
  const { files, trusted } = signed();
  files.set('index.html', strToU8('<p>changed</p>'));
  assert.throws(() => verifyPackage(files, trusted), /altered/);
});

test('an added file is caught', () => {
  const { files, trusted } = signed();
  files.set('evil.js', strToU8('alert(1)'));
  assert.throws(() => verifyPackage(files, trusted), /wasn't signed/);
});

test('a removed file is caught', () => {
  const { files, trusted } = signed();
  files.delete('course/en/a.json');
  assert.throws(() => verifyPackage(files, trusted), /missing/);
});

test('a key the app does not trust is refused', () => {
  const { files } = signed();
  assert.throws(() => verifyPackage(files, { other: newKeyPair().publicKeyHex }), PackageError);
});

test('an edited manifest breaks the signature', () => {
  const { files, trusted } = signed();
  const m = JSON.parse(new TextDecoder().decode(files.get(MANIFEST_PATH)));
  m.listing.sponsor = 'Someone else';
  files.set(MANIFEST_PATH, strToU8(JSON.stringify(m, null, 1)));
  assert.throws(() => verifyPackage(files, trusted), /does not match/);
});

test('the bundled Riverside sample is signed with the test key', () => {
  const c = unpackCourseZip(new Uint8Array(readFileSync(new URL('../assets/courses/riverside.zip', import.meta.url))));
  const m = verifyPackage(c.files, { 'test-2026-11': '4778856de1a9abb5349436a5556d1183f3f0d573c65554f18a33eb3ebc6891bd' });
  assert.equal(m?.courseId, 'riverside');
  assert.equal(m?.listing.minAge, 16);
});
