import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogueEntryPath, formatSize, languages, parseCatalogue } from '../src/catalogue/format.ts';

test('package paths are safe file names', () => {
  assert.equal(catalogueEntryPath('riverside', '1.0'), 'packages/riverside-1.0.zip');
  assert.equal(catalogueEntryPath('x', '1/../2'), 'packages/x-1_.._2.zip');
});

test('languages are listed most common first', () => {
  const c = parseCatalogue(JSON.stringify({ format: 'ghln-catalogue/1', generatedAt: '', baseUrl: '', courses: [
    { language: 'fr' }, { language: 'en' }, { language: 'en' },
  ] }));
  assert.deepEqual(languages(c), ['en', 'fr']);
});

test('anything that is not a catalogue is refused', () => {
  assert.throws(() => parseCatalogue('{"courses":[]}'), /Not a course catalogue/);
});

test('sizes read naturally', () => {
  assert.equal(formatSize(1190091), '1.1 MB');
  assert.equal(formatSize(2048), '2 KB');
});
