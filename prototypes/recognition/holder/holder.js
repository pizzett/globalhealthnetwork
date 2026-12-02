// The phone-side holder. In the real product this is the EachOne app: the
// device key is made in the Secure Enclave and each signature needs Face ID
// (REC-12, REC-14). Here the key is a WebCrypto key made with
// extractable=false and kept in the browser's IndexedDB: the page can use it
// to sign but can never read the private key out, which is the property the
// prototype needs. What it doesn't have is the biometric prompt.
//
// The credentials stay on the phone. Nothing about them is stored on the
// server except a random credential ID.

import {
  generateKeyPair,
  exportPublicJwk,
  signBytes,
  decodeCompact,
  b64url,
  fromB64url,
  claimSigningText,
} from '/shared/ghln-crypto.js';

const $ = (id) => document.getElementById(id);

// ---- Tiny IndexedDB store ----

function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('eachone-holder', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function get(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function put(key, value) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('kv', 'readwrite');
    t.objectStore('kv').put(value, key);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
async function clearAll() {
  const d = await db();
  return new Promise((resolve) => {
    const t = d.transaction('kv', 'readwrite');
    t.objectStore('kv').clear();
    t.oncomplete = () => resolve();
  });
}

// ---- Device key (REC-12): one per install, reused for every credential ----

async function deviceKey() {
  let k = await get('deviceKey');
  if (!k) {
    k = await generateKeyPair(false); // private key can't be exported
    await put('deviceKey', k);
  }
  return k;
}

// Only for the "wrong device" tester option: a second key, as if from another phone.
async function otherPhoneKey() {
  let k = await get('otherPhoneKey');
  if (!k) {
    k = await generateKeyPair(false);
    await put('otherPhoneKey', k);
  }
  return k;
}

async function credentials() {
  return (await get('credentials')) ?? [];
}

// ---- Home ----

async function renderHome() {
  const list = await credentials();
  const box = $('creds');
  if (!list.length) {
    box.innerHTML = '<p class="muted">None yet. Complete a test course below.</p>';
  } else {
    box.replaceChildren(
      ...list.map((token) => {
        const c = decodeCompact(token).payload;
        const div = document.createElement('div');
        div.className = 'cred';
        const expired = c.expiresAt && Date.parse(c.expiresAt) < Date.now();
        div.innerHTML = `<div><strong></strong><span class="tag"></span><br><small></small></div>`;
        div.querySelector('strong').textContent = `${c.courseTitle} ${c.version}`;
        div.querySelector('.tag').textContent = expired ? 'expired' : c.assurance;
        div.querySelector('small').textContent = `${c.learnerName} · completed ${new Date(c.completedAt).toLocaleDateString('en-AU')}${c.expiresAt ? ` · valid until ${new Date(c.expiresAt).toLocaleDateString('en-AU')}` : ''}`;
        return div;
      }),
    );
  }
  const k = await deviceKey();
  const jwk = await exportPublicJwk(k.publicKey);
  const thumb = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jwk.x + jwk.y)))).slice(0, 10);
  $('key-info').textContent = `Key ${thumb}… lives only in this browser on this phone. The private part can't be copied out. Use Safari, not a Home Screen icon, so the key and your scans share the same storage.`;
}

$('issue-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const [courseId, version] = $('course').value.split('|');
  const monthsAgo = Number($('when').value);
  const done = new Date();
  done.setMonth(done.getMonth() - monthsAgo);
  $('issue-msg').textContent = 'Signing…';
  try {
    const k = await deviceKey();
    const res = await fetch('/api/issue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        learnerName: $('learner').value,
        courseId,
        version,
        completedAt: done.toISOString(),
        devicePublicJwk: await exportPublicJwk(k.publicKey),
      }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    await put('credentials', [...(await credentials()), body.credential]);
    $('issue-msg').textContent = 'Done. The signed completion is saved on this phone.';
    renderHome();
  } catch (err) {
    $('issue-msg').textContent = `Couldn't get a credential: ${err.message}`;
  }
});

$('reset').addEventListener('click', async () => {
  if (!confirm('Delete this phone\'s key and all completions? This is what losing your phone looks like: you would retake the course.')) return;
  await clearAll();
  $('issue-msg').textContent = '';
  renderHome();
});

$('code-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code) location.hash = `c=${code}`;
});

// ---- Claim (REC-14) ----

let claim;

async function openClaim(code) {
  $('home').hidden = true;
  $('claim').hidden = false;
  $('claim-result').textContent = '';
  $('claim-go').hidden = false;
  $('claim-go').disabled = false;
  const res = await fetch(`/api/claims/challenge/${encodeURIComponent(code)}`);
  if (!res.ok) {
    $('claim-title').textContent = 'Code not recognised';
    $('claim-intro').textContent = 'This code has expired or was mistyped. Check the code shown in your LMS.';
    $('claim-creds').replaceChildren();
    $('claim-go').hidden = true;
    return;
  }
  claim = await res.json();
  $('claim-title').textContent = `${claim.requirement} for ${claim.organisation}`;
  $('claim-intro').textContent = `${claim.organisation} is asking for proof of ${claim.requirement.toLowerCase()} training. Choose the completion to share. Only that completion is shared, nothing else from your record.`;
  const list = (await credentials()).map((token) => ({ token, c: decodeCompact(token).payload }));
  const qualifies = (c) => claim.accepts.some((a) => a.courseId === c.courseId);
  list.sort((a, b) => qualifies(b.c) - qualifies(a.c));
  if (!list.length) {
    $('claim-creds').innerHTML = '<p class="bad">You have no completions on this phone yet.</p>';
    $('claim-go').hidden = true;
    return;
  }
  $('claim-creds').replaceChildren(
    ...list.map(({ token, c }, i) => {
      const label = document.createElement('label');
      label.className = 'cred';
      label.innerHTML = `<input type="radio" name="cred"><div><strong></strong><span class="tag"></span><br><small></small></div>`;
      const input = label.querySelector('input');
      input.value = token;
      input.checked = i === 0;
      label.querySelector('strong').textContent = `${c.courseTitle} ${c.version}`;
      const tag = label.querySelector('.tag');
      tag.textContent = qualifies(c) ? 'accepted course' : 'other course';
      if (qualifies(c)) tag.classList.add('good');
      label.querySelector('small').textContent = `${c.learnerName} · completed ${new Date(c.completedAt).toLocaleDateString('en-AU')}`;
      return label;
    }),
  );
}

$('claim-go').addEventListener('click', async () => {
  const picked = document.querySelector('input[name="cred"]:checked');
  if (!picked) return;
  $('claim-go').disabled = true;
  $('claim-result').className = 'result';
  $('claim-result').textContent = 'Signing…';
  let credential = picked.value;
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const c = decodeCompact(credential).payload;
  const key = mode === 'other-key' ? await otherPhoneKey() : await deviceKey();
  if (mode === 'tamper') credential = tamperName(credential);
  const signature = await signBytes(
    key.privateKey,
    claimSigningText({ sessionId: claim.sessionId, challenge: claim.challenge, orgId: claim.orgId, requirementId: claim.requirementId, credentialId: c.jti }),
  );
  const res = await fetch('/api/claims/respond', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge: claim.challenge, credential, signature }),
  });
  const r = await res.json();
  $('claim-result').className = `result ${r.outcome === 'passed' ? 'ok' : 'bad'}`;
  $('claim-result').textContent = r.outcome === 'passed' ? `${r.message} Check your LMS screen.` : r.message;
  $('claim-go').hidden = true;
  $('claim-cancel').textContent = 'Done';
});

// Change the learner name inside the signed credential, keeping the old signature.
function tamperName(token) {
  const [h, p, s] = token.split('.');
  const payload = JSON.parse(new TextDecoder().decode(fromB64url(p)));
  payload.learnerName = 'Someone Else';
  return `${h}.${b64url(new TextEncoder().encode(JSON.stringify(payload)))}.${s}`;
}

$('claim-cancel').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname);
  route();
});

function route() {
  const m = location.hash.match(/^#c=([A-Za-z0-9_-]+)/);
  $('claim-cancel').textContent = 'Cancel';
  if (m) return openClaim(m[1]);
  $('claim').hidden = true;
  $('home').hidden = false;
  renderHome();
}
window.addEventListener('hashchange', route);
route();
