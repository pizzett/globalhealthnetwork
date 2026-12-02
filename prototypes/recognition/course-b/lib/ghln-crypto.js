// Signing helpers shared by the issuer, the recognition service, the phone
// holder and the Course B package. Plain ES module with no dependencies: it
// runs in Node 20+ and in any current browser (Safari on iPhone included),
// because it only uses WebCrypto. It lives in course-b/lib because it ships
// inside the Course B package; the server and holder import it from here.
//
// Every key is ECDSA P-256 with SHA-256 (JOSE "ES256"). P-256 is what the
// iPhone Secure Enclave and Android StrongBox support, so the device key in
// the real app would use the same algorithm as this prototype.
//
// Signed objects use the JWS compact shape: base64url(header) "." base64url(
// payload) "." base64url(signature). The prototype does not need a JOSE
// library; the real issuer should use a standard Verifiable Credentials
// library (PRD BE-05).

const subtle = globalThis.crypto.subtle;
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes) {
  let s = '';
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('bad base64url');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomId(bytes = 32) {
  return b64url(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));
}

/** A key pair. extractable=false keeps the private key inside the browser's key store. */
export function generateKeyPair(extractable = true) {
  return subtle.generateKey(ALG, extractable, ['sign', 'verify']);
}

/** Public JWK with only the fields that define the key, so it compares and hashes stably. */
export async function exportPublicJwk(publicKey) {
  const { kty, crv, x, y } = await subtle.exportKey('jwk', publicKey);
  return { kty, crv, x, y };
}

export function importPublicJwk(jwk) {
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) throw new Error('not a P-256 public key');
  return subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, ALG, true, ['verify']);
}

export function importPrivateJwk(jwk) {
  return subtle.importKey('jwk', jwk, ALG, false, ['sign']);
}

export async function signBytes(privateKey, text) {
  return b64url(await subtle.sign(SIGN, privateKey, enc.encode(text)));
}

export async function verifyBytes(publicKey, text, sigB64) {
  try {
    return await subtle.verify(SIGN, publicKey, fromB64url(sigB64), enc.encode(text));
  } catch {
    return false;
  }
}

/** Sign a JSON payload as a compact JWS. */
export async function signCompact(privateKey, header, payload) {
  const h = b64url(enc.encode(JSON.stringify({ alg: 'ES256', ...header })));
  const p = b64url(enc.encode(JSON.stringify(payload)));
  return `${h}.${p}.${await signBytes(privateKey, `${h}.${p}`)}`;
}

/** Read a compact JWS without checking it. Throws if it is not well formed. */
export function decodeCompact(token) {
  if (typeof token !== 'string') throw new Error('not a token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('not a token');
  return {
    header: JSON.parse(dec.decode(fromB64url(parts[0]))),
    payload: JSON.parse(dec.decode(fromB64url(parts[1]))),
    signingInput: `${parts[0]}.${parts[1]}`,
    signature: parts[2],
  };
}

/** Check a compact JWS against a public key. Returns the payload, or null if the signature is bad. */
export async function verifyCompact(publicKey, token) {
  let d;
  try {
    d = decodeCompact(token);
  } catch {
    return null;
  }
  if (d.header.alg !== 'ES256') return null;
  return (await verifyBytes(publicKey, d.signingInput, d.signature)) ? { header: d.header, payload: d.payload } : null;
}

/**
 * The exact text the phone signs to answer a challenge. It names the claim
 * session, organisation, requirement and credential, so a signature made for
 * one claim can't be reused for another.
 */
export function claimSigningText({ sessionId, challenge, orgId, requirementId, credentialId }) {
  return ['ghln-claim-v1', sessionId, challenge, orgId, requirementId, credentialId].join('|');
}
