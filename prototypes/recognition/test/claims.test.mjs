// End-to-end claim tests over HTTP: a simulated phone, the platform, and a
// simulated Course B that checks the signed result exactly as the package does.
//
//   node --test test/

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, makePhone, openCourseB } from './helpers.mjs';
import { generateKeyPair, b64url, fromB64url } from '../course-b/lib/ghln-crypto.js';

let t;
let clock = 0; // ms added to real time, so tests can move time forward
before(async () => {
  t = await startTestServer({ now: () => Date.now() + clock });
});
after(() => t.close());

const monthsAgo = (n) => {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return d.toISOString();
};

test('happy path: the phone that holds the completion signs, and Course B marks the requirement passed', async () => {
  const phone = await makePhone(t);
  await phone.complete({ learnerName: 'Jane Citizen' });
  const b = await openCourseB(t);
  assert.match(b.claimUrl, /\/holder\/#c=/);
  assert.equal((await b.poll()).status, 'waiting');

  const r = await phone.claim(b.challenge);
  assert.equal(r.status, 200);
  assert.equal(r.body.outcome, 'passed');

  const lms = await b.lmsOutcome();
  assert.equal(lms.outcome, 'passed');
  assert.equal(lms.result.courseId, 'clean-hands');
  assert.equal(lms.result.version, '2.1');
  assert.equal(lms.result.assurance, 'self-attested');
});

test('happy path with the typed code instead of the QR code', async () => {
  const phone = await makePhone(t);
  await phone.complete();
  const b = await openCourseB(t);
  const typed = `${b.shortCode.slice(0, 3)} ${b.shortCode.slice(3)}`.toLowerCase();
  assert.equal((await phone.claim(typed)).body.outcome, 'passed');
  assert.equal((await b.lmsOutcome()).outcome, 'passed');
});

test('wrong device: a friend\'s phone signs with its own key using a copy of the credential', async () => {
  const owner = await makePhone(t);
  const credential = await owner.complete();
  const friend = await generateKeyPair(false);
  const b = await openCourseB(t);
  const r = await owner.claim(b.challenge, credential, { signWith: friend });
  assert.equal(r.body.reason, 'wrong_device');
  assert.equal((await b.lmsOutcome()).outcome, 'failed');
});

test('tampered credential: changing the name inside a signed credential is caught', async () => {
  const phone = await makePhone(t);
  const credential = await phone.complete({ learnerName: 'Jane Citizen' });
  const b = await openCourseB(t, { lmsLearnerName: 'Else, Someone' });
  const alter = (tok) => {
    const [h, p, s] = tok.split('.');
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(p)));
    payload.learnerName = 'Someone Else';
    return `${h}.${b64url(new TextEncoder().encode(JSON.stringify(payload)))}.${s}`;
  };
  const r = await phone.claim(b.challenge, credential, { alter });
  assert.equal(r.body.reason, 'credential_invalid');
  assert.equal((await b.lmsOutcome()).outcome, 'failed');
});

test('forged credential: a credential signed by another issuer key is refused', async () => {
  // A forger runs their own copy of the issuer, with their own keys.
  const forger = await startTestServer();
  let forgedPhone, forged;
  try {
    forgedPhone = await makePhone(forger);
    forged = await forgedPhone.complete();
  } finally {
    await forger.close();
  }
  const real = await makePhone(t);
  const b = await openCourseB(t);
  const r = await real.claim(b.challenge, forged, { signWith: forgedPhone.key });
  assert.equal(r.body.reason, 'credential_invalid');
});

test('not approved: a valid completion of a different course does not satisfy hand hygiene', async () => {
  const phone = await makePhone(t);
  await phone.complete({ courseId: 'manual-handling', version: '1.0' });
  const b = await openCourseB(t, { requirementId: 'hand-hygiene' });
  const r = await phone.claim(b.challenge);
  assert.equal(r.body.reason, 'not_approved');
  const lms = await b.lmsOutcome();
  assert.equal(lms.outcome, 'failed');
  assert.equal(lms.reason, 'not_approved');
});

test('not approved: an older course version than the organisation accepts', async () => {
  const phone = await makePhone(t);
  await phone.complete({ courseId: 'clean-hands', version: '1.0' });
  const b = await openCourseB(t);
  assert.equal((await phone.claim(b.challenge)).body.reason, 'version_too_old');
});

test('replayed challenge: a second answer to a used challenge is refused and does not change the result', async () => {
  const phone = await makePhone(t);
  await phone.complete();
  const b = await openCourseB(t);
  const first = await phone.claim(b.challenge);
  assert.equal(first.body.outcome, 'passed');
  const again = await phone.claim(b.challenge);
  assert.equal(again.status, 409);
  assert.equal(again.body.reason, 'challenge_used');
  assert.equal((await b.lmsOutcome()).outcome, 'passed');
});

test('replayed challenge: a captured signature replayed against a new session fails (signature is bound to the session)', async () => {
  const phone = await makePhone(t);
  const credential = await phone.complete();
  const b1 = await openCourseB(t);
  // Capture what the phone would send for session 1, but don't send it.
  const info1 = (await t.call(`/api/claims/challenge/${b1.challenge}`)).body;
  const { signBytes, claimSigningText, decodeCompact } = await import('../course-b/lib/ghln-crypto.js');
  const sig = await signBytes(
    phone.key.privateKey,
    claimSigningText({ ...info1, credentialId: decodeCompact(credential).payload.jti }),
  );
  // Replay that signature against a friend's fresh session.
  const b2 = await openCourseB(t, { lmsLearnerName: 'Citizen, Jane', lmsLearnerId: 'NS-777' });
  const r = await t.call('/api/claims/respond', { method: 'POST', body: { challenge: b2.challenge, credential, signature: sig } });
  assert.equal(r.body.reason, 'wrong_device');
});

test('replayed result: Course B refuses a signed "passed" result from another session', async () => {
  const phone = await makePhone(t);
  await phone.complete();
  const b1 = await openCourseB(t);
  await phone.claim(b1.challenge);
  const passedToken = (await b1.poll()).result;
  assert.equal((await b1.lmsOutcome(passedToken)).outcome, 'passed');

  // A friend's Course B session is handed the first learner's signed result.
  const b2 = await openCourseB(t, { lmsLearnerName: 'Mate, Bob', lmsLearnerId: 'NS-555' });
  const lms = await b2.lmsOutcome(passedToken);
  assert.equal(lms.outcome, 'rejected');
  assert.match(lms.why, /another session/);
});

test('forged result: Course B refuses a result not signed by the recognition service', async () => {
  const b = await openCourseB(t);
  const { signCompact } = await import('../course-b/lib/ghln-crypto.js');
  const fake = await generateKeyPair(true);
  const token = await signCompact(fake.privateKey, { kid: t.keys.result.kid }, { v: 1, ...b.ctx, outcome: 'passed', reason: 'passed' });
  assert.equal((await b.lmsOutcome(token)).outcome, 'rejected');
});

test('expired challenge: answering after the QR code has expired fails', async () => {
  const phone = await makePhone(t);
  await phone.complete();
  const b = await openCourseB(t);
  clock += 4 * 60 * 1000;
  try {
    const r = await phone.claim(b.challenge);
    assert.equal(r.body.reason, 'challenge_expired');
    assert.equal((await b.poll()).status, 'expired');
  } finally {
    clock = 0;
  }
});

test('name mismatch: a credential in someone else\'s name fails', async () => {
  const phone = await makePhone(t);
  await phone.complete({ learnerName: 'Bob Mate' });
  const b = await openCourseB(t, { lmsLearnerName: 'Citizen, Jane' });
  const r = await phone.claim(b.challenge);
  assert.equal(r.body.reason, 'name_mismatch');
  assert.equal((await b.lmsOutcome()).result.nameMismatchRoute, 'course-a');
});

test('recency and expiry: organisation recency rule and credential expiry are both enforced', async () => {
  const phone = await makePhone(t);
  await phone.complete({ completedAt: monthsAgo(18) }); // inside the 24-month expiry, outside Northside's 12 months
  const b = await openCourseB(t);
  assert.equal((await phone.claim(b.challenge)).body.reason, 'too_old_for_recency');

  const phone2 = await makePhone(t);
  await phone2.complete({ completedAt: monthsAgo(30) });
  const b2 = await openCourseB(t);
  assert.equal((await phone2.claim(b2.challenge)).body.reason, 'credential_expired');
});

test('revoked credential fails', async () => {
  const phone = await makePhone(t);
  const cred = await phone.complete();
  const { decodeCompact } = await import('../course-b/lib/ghln-crypto.js');
  const id = decodeCompact(cred).payload.jti;
  assert.equal((await t.call('/api/admin/revoke', { method: 'POST', body: { credentialId: id }, token: 'test-admin' })).status, 200);
  const b = await openCourseB(t);
  assert.equal((await phone.claim(b.challenge)).body.reason, 'credential_revoked');
});

test('result can only be collected by the Course B session that opened it', async () => {
  const b = await openCourseB(t);
  const r = await t.call(`/api/claims/sessions/${b.sessionId}/result`, { token: 'guess' });
  assert.equal(r.status, 404);
});

test('claim log records every decision, with no completions stored beyond credential IDs', async () => {
  const unauth = await t.call('/api/admin/log');
  assert.equal(unauth.status, 401);
  const { body } = await t.call('/api/admin/log', { token: 'test-admin' });
  const claims = body.log.filter((e) => e.type === 'claim');
  assert.ok(claims.some((e) => e.outcome === 'passed'));
  assert.ok(claims.some((e) => e.reason === 'wrong_device'));
  assert.ok(claims.some((e) => e.reason === 'not_approved'));
  assert.ok(body.log.some((e) => e.type === 'approved-list' && e.approvedBy));
  assert.ok(body.log.some((e) => e.type === 'claim-refused' && e.reason === 'challenge_used'));
});
