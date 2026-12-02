// The platform side of the prototype: the credential issuer (BE-05, REC-01)
// and the recognition service (BE-15, REC-13 to REC-17), in one module with
// no network code so the tests can drive it directly. server.mjs puts HTTP in
// front of it.
//
// What it keeps, as the PRD decides: credential IDs and their status (for
// revocation), organisations' approved lists, short-lived claim sessions and
// the claim log. It keeps no list of who completed what.

import {
  generateKeyPair,
  exportPublicJwk,
  importPublicJwk,
  importPrivateJwk,
  signCompact,
  verifyCompact,
  decodeCompact,
  verifyBytes,
  randomId,
  claimSigningText,
} from '../course-b/lib/ghln-crypto.js';
import { namesMatch } from './names.mjs';

export const CHALLENGE_TTL_MS = 3 * 60 * 1000; // QR codes expire within minutes (REC-13)
export const SESSION_TTL_MS = 30 * 60 * 1000; // results stay collectable for a while
export const ISSUER = 'https://eachonelearn.org/test-issuer';
const SHORT_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

// Plain-language reasons shown to the learner in Course B (REC-13).
export const REASONS = {
  passed: 'Your completion was recognised. This requirement is now complete.',
  challenge_unknown: "This QR code wasn't recognised. Refresh the page in your LMS and scan the new code.",
  challenge_expired: 'This QR code has expired. Scan the new code shown in your LMS.',
  challenge_used: 'This QR code has already been used. Scan the new code shown in your LMS.',
  credential_invalid: "This completion record wasn't issued by EachOne, or it has been changed.",
  credential_revoked: 'This completion record has been withdrawn by EachOne.',
  wrong_device: "This completion record belongs to a different phone. Claims only work from the phone you completed the course on.",
  credential_expired: 'Your completion has expired.',
  not_approved: "Your organisation doesn't accept this course for this requirement.",
  version_too_old: 'Your organisation needs a newer version of this course.',
  too_old_for_recency: "Your completion is older than your organisation's rule allows.",
  name_mismatch: "The name on your completion doesn't match the name your LMS holds.",
};

function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

function addMonths(iso, months) {
  const d = new Date(iso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/** Make a fresh set of platform keys (issuer key and claim-result key). */
export async function newPlatformKeys() {
  const make = async (kid) => {
    const kp = await generateKeyPair(true);
    return {
      kid,
      privateJwk: await globalThis.crypto.subtle.exportKey('jwk', kp.privateKey),
      publicJwk: await exportPublicJwk(kp.publicKey),
    };
  };
  return { issuer: await make('issuer-test-1'), result: await make('result-test-1') };
}

export async function createPlatform({ keys, courses, approvedLists, now = () => Date.now(), onLog = () => {} }) {
  const issuerPriv = await importPrivateJwk(keys.issuer.privateJwk);
  const issuerPub = await importPublicJwk(keys.issuer.publicJwk);
  const resultPriv = await importPrivateJwk(keys.result.privateJwk);

  const issued = new Map(); // credential ID -> { status }. Nothing about the learner.
  const sessions = new Map(); // sessionId -> session
  const byChallenge = new Map(); // challenge -> sessionId
  const byShortCode = new Map(); // short code -> sessionId
  const log = [];

  const record = (entry) => {
    const e = { at: new Date(now()).toISOString(), ...entry };
    log.push(e);
    onLog(e);
    return e;
  };

  // Approved-list changes are logged too (REC-17). In the prototype the list
  // is loaded from a file, so log each mapping once at start.
  const orgs = new Map();
  for (const org of approvedLists.organisations) {
    orgs.set(org.orgId, org);
    for (const req of org.requirements)
      for (const a of req.accepts)
        record({
          type: 'approved-list',
          orgId: org.orgId,
          requirementId: req.requirementId,
          courseId: a.courseId,
          minVersion: a.minVersion,
          recencyMonths: a.recencyMonths ?? null,
          approvedBy: a.approvedBy,
          approvedAt: a.approvedAt,
        });
  }

  function findRequirement(orgId, requirementId) {
    const org = orgs.get(orgId);
    const req = org?.requirements.find((r) => r.requirementId === requirementId);
    return req ? { org, req } : null;
  }

  // ---- Issuer (BE-05, REC-01) ----

  /**
   * Sign a completion credential bound to the phone's public key. In the
   * real app this happens when the learner finishes a course. completedAt is
   * only there so testers can make an old completion.
   */
  async function issue({ learnerName, courseId, version, devicePublicJwk, completedAt }) {
    const course = courses.courses.find((c) => c.courseId === courseId && (!version || c.version === version));
    if (!course) throw httpError(400, 'unknown course');
    if (!learnerName || String(learnerName).trim().length < 2) throw httpError(400, 'name needed');
    await importPublicJwk(devicePublicJwk); // throws if it isn't a P-256 key
    const done = completedAt ? new Date(completedAt) : new Date(now());
    if (Number.isNaN(done.getTime())) throw httpError(400, 'bad completion date');
    const id = `urn:uuid:${globalThis.crypto.randomUUID()}`;
    const payload = {
      iss: ISSUER,
      jti: id,
      iat: Math.floor(now() / 1000),
      type: 'EachOneCompletion',
      learnerName: String(learnerName).trim(),
      sponsor: course.sponsor,
      courseId: course.courseId,
      courseTitle: course.title,
      version: course.version,
      contentFingerprint: course.contentFingerprint,
      objectives: course.objectives,
      cpdHours: course.cpdHours,
      completedAt: done.toISOString(),
      expiresAt: course.validMonths ? addMonths(done.toISOString(), course.validMonths).toISOString() : null,
      assurance: 'self-attested',
      cnf: { jwk: await exportPublicJwk(await importPublicJwk(devicePublicJwk)) }, // holder binding (REC-12)
    };
    issued.set(id, { status: 'valid' });
    return signCompact(issuerPriv, { kid: keys.issuer.kid, typ: 'eachone-credential+jwt' }, payload);
  }

  function revoke(credentialId) {
    const r = issued.get(credentialId);
    if (!r) return false;
    r.status = 'revoked';
    return true;
  }

  // ---- Recognition service (BE-15) ----

  function newShortCode() {
    for (;;) {
      const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6));
      const code = Array.from(bytes, (b) => SHORT_CODE_ALPHABET[b % SHORT_CODE_ALPHABET.length]).join('');
      if (!byShortCode.has(code)) return code;
    }
  }

  function expireOld() {
    const t = now();
    for (const [id, s] of sessions) {
      if (t > s.createdAt + SESSION_TTL_MS) {
        sessions.delete(id);
        byChallenge.delete(s.challenge);
        byShortCode.delete(s.shortCode);
      }
    }
  }

  /**
   * Course B opens a claim session (REC-13). It sends what the LMS told it
   * about the learner, plus a nonce of its own that comes back inside the
   * signed result, so a result can't be replayed into another session.
   */
  function openSession({ orgId, requirementId, lmsLearnerName, lmsLearnerId, wrapperNonce }) {
    expireOld();
    const found = findRequirement(orgId, requirementId);
    if (!found) throw httpError(404, 'unknown organisation or requirement');
    if (!wrapperNonce || String(wrapperNonce).length < 16) throw httpError(400, 'wrapper nonce needed');
    const s = {
      sessionId: randomId(16),
      pollToken: randomId(24), // only Course B holds this, so only it can collect the result
      challenge: randomId(32),
      shortCode: newShortCode(),
      orgId,
      requirementId,
      lmsLearnerName: String(lmsLearnerName ?? ''),
      lmsLearnerId: String(lmsLearnerId ?? ''),
      wrapperNonce: String(wrapperNonce),
      createdAt: now(),
      challengeExpiresAt: now() + CHALLENGE_TTL_MS,
      used: false,
      result: null,
    };
    sessions.set(s.sessionId, s);
    byChallenge.set(s.challenge, s.sessionId);
    byShortCode.set(s.shortCode, s.sessionId);
    return {
      sessionId: s.sessionId,
      pollToken: s.pollToken,
      challenge: s.challenge,
      shortCode: s.shortCode,
      expiresAt: new Date(s.challengeExpiresAt).toISOString(),
      organisation: found.org.name,
      requirement: found.req.title,
    };
  }

  function sessionFor(challengeOrCode) {
    const key = String(challengeOrCode ?? '').trim();
    const id = byChallenge.get(key) ?? byShortCode.get(key.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    return id ? sessions.get(id) : null;
  }

  /** What the phone shows on its consent screen before signing (REC-14). */
  function challengeInfo(challengeOrCode) {
    const s = sessionFor(challengeOrCode);
    if (!s) throw httpError(404, 'challenge_unknown');
    const { org, req } = findRequirement(s.orgId, s.requirementId);
    return {
      sessionId: s.sessionId,
      challenge: s.challenge,
      orgId: s.orgId,
      organisation: org.name,
      requirementId: s.requirementId,
      requirement: req.title,
      accepts: req.accepts.map((a) => ({ courseId: a.courseId, minVersion: a.minVersion })),
      expiresAt: new Date(s.challengeExpiresAt).toISOString(),
      used: s.used,
    };
  }

  /**
   * The phone answers a challenge with a presentation: the credential plus a
   * signature over the claim text made with the device key (REC-14). Runs the
   * claim checks (REC-15) and stores a signed result for Course B.
   */
  async function respond({ challenge, credential, signature }) {
    const s = sessionFor(challenge);
    if (!s) return fail(null, 'challenge_unknown', 404);
    if (now() > s.challengeExpiresAt) return fail(s, 'challenge_expired', 410);
    // Replay: a challenge answers once. A second answer, even a correct one,
    // is refused and never changes the first result.
    if (s.used) return fail(s, 'challenge_used', 409);
    s.used = true;

    const { req } = findRequirement(s.orgId, s.requirementId);

    // 2. Authentic: our issuer signed it, and it hasn't been changed.
    const checked = await verifyCompact(issuerPub, credential);
    if (!checked || checked.payload.iss !== ISSUER || checked.header.kid !== keys.issuer.kid) {
      let id = null;
      try {
        id = decodeCompact(credential).payload.jti ?? null;
      } catch {}
      return decide(s, 'credential_invalid', { credentialId: id });
    }
    const c = checked.payload;
    const facts = {
      credentialId: c.jti,
      courseId: c.courseId,
      courseTitle: c.courseTitle,
      version: c.version,
      sponsor: c.sponsor,
      completedAt: c.completedAt,
      expiresAt: c.expiresAt,
      assurance: c.assurance,
    };
    if (issued.get(c.jti)?.status === 'revoked') return decide(s, 'credential_revoked', facts);

    // 1a. Same phone: the claim text is signed by the key the credential is bound to.
    let deviceKey;
    try {
      deviceKey = await importPublicJwk(c.cnf?.jwk);
    } catch {
      return decide(s, 'credential_invalid', facts);
    }
    const text = claimSigningText({
      sessionId: s.sessionId,
      challenge: s.challenge,
      orgId: s.orgId,
      requirementId: s.requirementId,
      credentialId: c.jti,
    });
    if (!(await verifyBytes(deviceKey, text, signature))) return decide(s, 'wrong_device', facts);

    // 3. In date (credential expiry). Recency is checked against the matched rule below.
    const t = now();
    if (c.expiresAt && t > Date.parse(c.expiresAt)) return decide(s, 'credential_expired', facts);

    // 4. Approved: course on this requirement's list, at the minimum version or later.
    const rules = req.accepts.filter((a) => a.courseId === c.courseId);
    if (rules.length === 0) return decide(s, 'not_approved', facts);
    const versionOk = rules.filter((a) => compareVersions(c.version, a.minVersion) >= 0);
    if (versionOk.length === 0) return decide(s, 'version_too_old', facts);
    const recent = versionOk.filter((a) => !a.recencyMonths || addMonths(c.completedAt, a.recencyMonths).getTime() >= t);
    if (recent.length === 0) return decide(s, 'too_old_for_recency', facts);

    // 1b. Same person: name on the credential against the name the LMS holds (REC-16).
    if (!namesMatch(c.learnerName, s.lmsLearnerName))
      return decide(s, 'name_mismatch', { ...facts, nameMismatchRoute: req.nameMismatch ?? 'course-a' });

    return decide(s, 'passed', facts);
  }

  async function decide(s, reason, facts = {}) {
    const outcome = reason === 'passed' ? 'passed' : 'failed';
    const payload = {
      v: 1,
      sessionId: s.sessionId,
      wrapperNonce: s.wrapperNonce,
      orgId: s.orgId,
      requirementId: s.requirementId,
      lmsLearnerId: s.lmsLearnerId,
      outcome,
      reason,
      message: REASONS[reason],
      ...facts,
      decidedAt: new Date(now()).toISOString(),
    };
    s.result = await signCompact(resultPriv, { kid: keys.result.kid, typ: 'eachone-claim-result+jwt' }, payload);
    // Claim log (REC-17): what the LMS sent, what was presented, the decision.
    record({
      type: 'claim',
      orgId: s.orgId,
      requirementId: s.requirementId,
      lmsLearnerName: s.lmsLearnerName,
      lmsLearnerId: s.lmsLearnerId,
      credentialId: facts.credentialId ?? null,
      courseId: facts.courseId ?? null,
      version: facts.version ?? null,
      completedAt: facts.completedAt ?? null,
      expiresAt: facts.expiresAt ?? null,
      outcome,
      reason,
    });
    return { status: 200, body: { outcome, reason, message: REASONS[reason] } };
  }

  function fail(s, reason, status) {
    record({
      type: 'claim-refused',
      orgId: s?.orgId ?? null,
      requirementId: s?.requirementId ?? null,
      lmsLearnerId: s?.lmsLearnerId ?? null,
      reason,
    });
    return { status, body: { outcome: 'failed', reason, message: REASONS[reason] } };
  }

  /** Course B collects the signed result. Only the holder of the poll token can. */
  function result(sessionId, pollToken) {
    const s = sessions.get(sessionId);
    if (!s || s.pollToken !== pollToken) throw httpError(404, 'no such session');
    if (s.result) return { status: 'decided', result: s.result };
    if (!s.used && now() > s.challengeExpiresAt) return { status: 'expired' };
    return { status: 'waiting' };
  }

  return {
    issue,
    revoke,
    openSession,
    challengeInfo,
    respond,
    result,
    log,
    publicKeys: { issuer: { kid: keys.issuer.kid, jwk: keys.issuer.publicJwk }, result: { kid: keys.result.kid, jwk: keys.result.publicJwk } },
    _sessions: sessions,
  };
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
