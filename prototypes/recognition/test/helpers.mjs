// Test helpers: a simulated phone and a simulated Course B, talking to the
// platform over real HTTP.

import { startServer } from '../server/server.mjs';
import { newPlatformKeys } from '../server/platform.mjs';
import { generateKeyPair, exportPublicJwk, signBytes, decodeCompact, claimSigningText, randomId } from '../course-b/lib/ghln-crypto.js';
import { verifyClaimResult } from '../course-b/verify-result.js';

export async function startTestServer({ now } = {}) {
  const keys = await newPlatformKeys();
  const srv = await startServer({ port: 0, host: '127.0.0.1', keys, now, logFile: null, adminToken: 'test-admin', quiet: true });
  const base = `http://127.0.0.1:${srv.port}`;
  const call = async (path, { method = 'GET', body, token } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  return { ...srv, keys, base, call };
}

/** A phone: one device key, and the credentials issued to it. */
export async function makePhone(t) {
  const key = await generateKeyPair(false);
  const phone = {
    key,
    credentials: [],
    async complete({ learnerName = 'Jane Citizen', courseId = 'clean-hands', version = '2.1', completedAt } = {}) {
      const r = await t.call('/api/issue', {
        method: 'POST',
        body: { learnerName, courseId, version, completedAt, devicePublicJwk: await exportPublicJwk(key.publicKey) },
      });
      if (r.status !== 200) throw new Error(`issue failed: ${JSON.stringify(r.body)}`);
      phone.credentials.push(r.body.credential);
      return r.body.credential;
    },
    /** Scan a QR (claim URL or typed code) and answer it with a credential. */
    async claim(challengeOrCode, credential = phone.credentials[0], { signWith = key, alter } = {}) {
      const info = await t.call(`/api/claims/challenge/${encodeURIComponent(challengeOrCode)}`);
      if (info.status !== 200) return { status: info.status, body: info.body };
      const c = decodeCompact(credential).payload;
      const signature = await signBytes(
        signWith.privateKey,
        claimSigningText({ sessionId: info.body.sessionId, challenge: info.body.challenge, orgId: info.body.orgId, requirementId: info.body.requirementId, credentialId: c.jti }),
      );
      const body = { challenge: info.body.challenge, credential: alter ? alter(credential) : credential, signature };
      return t.call('/api/claims/respond', { method: 'POST', body });
    },
  };
  return phone;
}

/** Course B inside an LMS: opens a session, then collects and checks the signed result. */
export async function openCourseB(t, { orgId = 'northside-test', requirementId = 'hand-hygiene', lmsLearnerName = 'Citizen, Jane', lmsLearnerId = 'NS-004417' } = {}) {
  const wrapperNonce = randomId(16);
  const r = await t.call('/api/claims/sessions', { method: 'POST', body: { orgId, requirementId, lmsLearnerName, lmsLearnerId, wrapperNonce } });
  if (r.status !== 200) throw new Error(`session failed: ${JSON.stringify(r.body)}`);
  const s = r.body;
  const ctx = { resultKey: { kid: t.keys.result.kid, jwk: t.keys.result.publicJwk }, sessionId: s.sessionId, wrapperNonce, orgId, requirementId, lmsLearnerId };
  return {
    ...s,
    wrapperNonce,
    ctx,
    async poll() {
      return (await t.call(`/api/claims/sessions/${s.sessionId}/result`, { token: s.pollToken })).body;
    },
    /** What Course B would report to the LMS: 'passed', a failure reason, or 'rejected' if the result doesn't check out. */
    async lmsOutcome(token) {
      token ??= (await this.poll()).result;
      const v = await verifyClaimResult(token, ctx);
      if (!v.ok) return { outcome: 'rejected', why: v.why };
      return { outcome: v.result.outcome, reason: v.result.reason, result: v.result };
    },
  };
}
