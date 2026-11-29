import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { CourseZipError, safeRelativePath, unpackCourseZip } from '../src/courses/unpack.ts';

test('the Riverside sample unpacks with its title and launch page', () => {
  const c = unpackCourseZip(new Uint8Array(readFileSync(new URL('../assets/courses/riverside.zip', import.meta.url))));
  assert.equal(c.title, 'Riverside Depot Site Induction');
  assert.equal(c.launch, 'index_lms.html');
});

test('paths that escape the course folder are refused', () => {
  for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:/x', 'a\\b']) {
    assert.throws(() => safeRelativePath(bad), CourseZipError, bad);
  }
  assert.equal(safeRelativePath('course/en/a.json'), 'course/en/a.json');
});

test('a zip without a SCORM manifest is refused', () => {
  const zip = zipSync({ 'index.html': strToU8('<p>hi</p>') });
  assert.throws(() => unpackCourseZip(zip), /imsmanifest/);
});
