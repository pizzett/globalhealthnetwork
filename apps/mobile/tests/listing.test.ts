// Run with: npm test (node's own test runner; no React Native needed)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageCheck, ageFromBirthYear, provenanceLine, unverifiedListing } from '../src/courses/listing.ts';

test('courses rated for everyone never ask for an age', () => {
  assert.equal(ageCheck(0, null), 'ok');
});

test('an adult course asks for an age when none is given', () => {
  assert.equal(ageCheck(16, null), 'ask');
});

test('an adult course opens at or over its age, not under it', () => {
  assert.equal(ageCheck(16, 16), 'ok');
  assert.equal(ageCheck(16, 15), 'too-young');
});

test('age comes from the birth year', () => {
  assert.equal(ageFromBirthYear(2000, new Date('2026-11-29')), 26);
  assert.equal(ageFromBirthYear(null), null);
});

test('provenance line names the sponsor, or says a course is unchecked', () => {
  const base = { ...unverifiedListing(), verified: true, sponsor: 'Health Org' };
  assert.equal(provenanceLine(base), 'By Health Org · original course');
  assert.equal(
    provenanceLine({ ...base, provenance: { kind: 'adapted', adaptedBy: 'Local Clinic', originalSponsor: 'Health Org' } }),
    "Adapted by Local Clinic from Health Org's course",
  );
  assert.match(provenanceLine(unverifiedListing()), /not checked/);
});
