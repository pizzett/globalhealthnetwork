import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { buildPackage } from '../tools/build-package.mjs';
import { newPlatformKeys } from '../server/platform.mjs';

// Read a zip's entries (enough for the files our own writer makes).
function unzip(buf) {
  const files = new Map();
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extra = buf.readUInt16LE(i + 28);
    const name = buf.toString('utf8', i + 30, i + 30 + nameLen);
    const start = i + 30 + nameLen + extra;
    files.set(name, inflateRawSync(buf.subarray(start, start + size)));
    i = start + size;
  }
  return files;
}

test('Course B package: SCORM 1.2 manifest, server address and result key, but no approved list', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'courseb-'));
  try {
    const keys = await newPlatformKeys();
    const out = join(dir, 'b.zip');
    await buildPackage({ serverUrl: 'https://example.trycloudflare.com/', keys, out });
    const files = unzip(await readFile(out));
    for (const f of ['imsmanifest.xml', 'index.html', 'wrapper.js', 'verify-result.js', 'config.json', 'lib/ghln-crypto.js', 'lib/qrcode.js'])
      assert.ok(files.has(f), `has ${f}`);
    const manifest = files.get('imsmanifest.xml').toString();
    assert.match(manifest, /<schemaversion>1\.2<\/schemaversion>/);
    assert.match(manifest, /adlcp:scormtype="sco" href="index.html"/);
    assert.match(manifest, /Hand hygiene: use a completion from EachOne/);
    const config = JSON.parse(files.get('config.json'));
    assert.equal(config.serverUrl, 'https://example.trycloudflare.com');
    assert.equal(config.orgId, 'northside-test');
    assert.equal(config.requirementId, 'hand-hygiene');
    assert.deepEqual(config.resultKey.jwk, keys.result.publicJwk);
    assert.equal(config.allowOverride, undefined);
    assert.ok(!('accepts' in config) && !JSON.stringify(config).includes('clean-hands'), 'approved list stays on the server');
    assert.ok(!JSON.stringify(config).includes('"d"'), 'no private key in the package');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Course B package needs an https server address', async () => {
  await assert.rejects(buildPackage({ serverUrl: 'http://localhost:8787', keys: await newPlatformKeys(), out: '/dev/null' }), /https/);
});
