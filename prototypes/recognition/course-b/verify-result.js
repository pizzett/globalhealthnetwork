// Course B's check of a claim result (REC-13). The package acts only on a
// result signed by the recognition service, checked against the public key
// built into the package, and only if the result is for this very session:
// same session ID, same nonce Course B made, same organisation, requirement
// and LMS learner. A signed result copied from another learner's or an
// earlier session is refused.

import { importPublicJwk, verifyCompact } from './lib/ghln-crypto.js';

export async function verifyClaimResult(token, { resultKey, sessionId, wrapperNonce, orgId, requirementId, lmsLearnerId }) {
  const key = await importPublicJwk(resultKey.jwk);
  const checked = await verifyCompact(key, token);
  if (!checked) return { ok: false, why: 'bad signature' };
  if (checked.header.kid !== resultKey.kid) return { ok: false, why: 'wrong key' };
  const r = checked.payload;
  if (r.v !== 1) return { ok: false, why: 'unknown result version' };
  if (r.sessionId !== sessionId || r.wrapperNonce !== wrapperNonce) return { ok: false, why: 'result is for another session' };
  if (r.orgId !== orgId || r.requirementId !== requirementId) return { ok: false, why: 'result is for another requirement' };
  if (r.lmsLearnerId !== lmsLearnerId) return { ok: false, why: 'result is for another learner' };
  return { ok: true, result: r };
}
