// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COURSE_ID, courseFileUrl, courseOrigin, isCourseUrl } from '../src/player/courseOrigin.ts';

test('each course gets its own origin', () => {
  assert.equal(courseOrigin('riverside'), 'https://riverside.course.invalid');
  assert.notEqual(courseOrigin('riverside'), courseOrigin('clean-hands'));
});

test('course file URLs encode each path segment', () => {
  assert.equal(courseFileUrl('riverside', 'index.html'), 'https://riverside.course.invalid/index.html');
  assert.equal(courseFileUrl('riverside', 'course/en/a b#1.pdf'), 'https://riverside.course.invalid/course/en/a%20b%231.pdf');
});

test('a course id must fit in one DNS label', () => {
  assert.ok(COURSE_ID.test('a'.repeat(63)));
  assert.ok(!COURSE_ID.test('a'.repeat(64)));
  assert.ok(!COURSE_ID.test('-riverside'));
  assert.ok(!COURSE_ID.test('river.side'));
  assert.ok(!COURSE_ID.test('River'));
  assert.throws(() => courseOrigin('evil.example.com'));
});

test('only this course\'s own origin counts as the course', () => {
  assert.ok(isCourseUrl('https://riverside.course.invalid/course/en/x.pdf', 'riverside'));
  assert.ok(!isCourseUrl('https://other.course.invalid/index.html', 'riverside'));
  assert.ok(!isCourseUrl('http://riverside.course.invalid/index.html', 'riverside'));
  assert.ok(!isCourseUrl('https://riverside.course.invalid.example.com/', 'riverside'));
  assert.ok(!isCourseUrl('file:///data/user/0/x/files/courses/riverside/index.html', 'riverside'));
  assert.ok(!isCourseUrl('not a url', 'riverside'));
});
