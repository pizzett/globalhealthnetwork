// Course B: the recognition package (PRD REC-13), SCORM 1.2.
//
// It has no content. It reads the learner's name and ID from the LMS, opens a
// claim session with the recognition service, shows a one-time QR code, and
// waits. When the service has decided, Course B fetches the signed result,
// checks it with the public key in config.json, and only then tells the LMS
// the learner passed. A failure says which check failed and points to
// Course A.

import { randomId } from './lib/ghln-crypto.js';
import { verifyClaimResult } from './verify-result.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 2000;
const state = (window.__courseB = { phase: 'loading' }); // read by the automated tests

// ---- SCORM 1.2 runtime ----

function findApi(win) {
  for (let i = 0; win && i < 10; i++) {
    if (win.API) return win.API;
    if (win.parent === win) break;
    win = win.parent;
  }
  return null;
}
const api = findApi(window) || findApi(window.opener);
let lmsOpen = false;

function lmsStart() {
  if (!api) return null;
  const ok = api.LMSInitialize('');
  lmsOpen = ok === 'true' || ok === true;
  return {
    name: api.LMSGetValue('cmi.core.student_name') || '',
    id: api.LMSGetValue('cmi.core.student_id') || '',
  };
}

function lmsPassed() {
  api.LMSSetValue('cmi.core.lesson_status', 'passed');
  api.LMSSetValue('cmi.core.score.raw', '100');
  api.LMSCommit('');
}

function lmsNotYet() {
  // Leave the attempt open so the learner can try again or take Course A.
  if (api.LMSGetValue('cmi.core.lesson_status') !== 'passed') api.LMSSetValue('cmi.core.lesson_status', 'incomplete');
  api.LMSCommit('');
}

window.addEventListener('pagehide', () => {
  if (api && lmsOpen) {
    api.LMSFinish('');
    lmsOpen = false;
  }
});

// ---- UI helpers ----

function show(section) {
  for (const id of ['scan', 'done', 'failed']) $(id).hidden = id !== section;
}
function say(text) {
  $('live').textContent = text;
}

// ---- Claim flow ----

let config;
let learner;
let session;
let pollTimer;
let countdownTimer;

async function start() {
  config = await (await fetch('config.json', { cache: 'no-store' })).json();
  if (config.allowOverride) {
    const q = new URLSearchParams(location.search);
    if (q.get('requirementId')) config.requirementId = q.get('requirementId');
  }
  learner = lmsStart();
  if (!learner) {
    $('subtitle').textContent = 'This page needs to run inside your LMS.';
    state.phase = 'no-lms';
    return;
  }
  await openSession();
}

async function openSession() {
  clearTimeout(pollTimer);
  clearInterval(countdownTimer);
  const nonce = randomId(16);
  say('');
  const res = await fetch(`${config.serverUrl}/api/claims/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      orgId: config.orgId,
      requirementId: config.requirementId,
      lmsLearnerName: learner.name,
      lmsLearnerId: learner.id,
      wrapperNonce: nonce,
    }),
  });
  if (!res.ok) {
    say("Couldn't reach EachOne. Check your connection and reload this page.");
    state.phase = 'error';
    return;
  }
  session = { ...(await res.json()), nonce };
  // The QR code opens the holder on the platform's own address. Built here
  // rather than taken from the server, so it is right behind any proxy.
  session.claimUrl = `${config.serverUrl || location.origin}/holder/#c=${session.challenge}`;
  state.phase = 'waiting';
  state.session = { sessionId: session.sessionId, challenge: session.challenge, shortCode: session.shortCode, claimUrl: session.claimUrl };

  $('title').textContent = `${session.requirement}: use a completion from EachOne`;
  $('subtitle').textContent = `${session.organisation} accepts some EachOne courses for this requirement. If you've completed one on your phone, you can use it here instead of repeating the training.`;
  renderQr(session.claimUrl);
  $('short-code').textContent = session.shortCode.replace(/(...)(...)/, '$1 $2');
  show('scan');

  const expires = Date.parse(session.expiresAt);
  const tick = () => {
    const s = Math.max(0, Math.round((expires - Date.now()) / 1000));
    $('expiry').textContent = `This code changes in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.`;
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
  poll();
}

function renderQr(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  $('qr').innerHTML = qr.createImgTag(6, 0, 'QR code for this claim');
}

async function poll() {
  let r;
  try {
    const res = await fetch(`${config.serverUrl}/api/claims/sessions/${session.sessionId}/result`, {
      headers: { Authorization: `Bearer ${session.pollToken}` },
      cache: 'no-store',
    });
    r = await res.json();
  } catch {
    pollTimer = setTimeout(poll, POLL_MS * 2);
    return;
  }
  if (r.status === 'waiting') {
    pollTimer = setTimeout(poll, POLL_MS);
    return;
  }
  if (r.status === 'expired') {
    say('The code expired, so here is a new one.');
    return openSession();
  }
  if (r.status === 'decided') return finish(r.result);
}

async function finish(token) {
  clearInterval(countdownTimer);
  const v = await verifyClaimResult(token, {
    resultKey: config.resultKey,
    sessionId: session.sessionId,
    wrapperNonce: session.nonce,
    orgId: config.orgId,
    requirementId: config.requirementId,
    lmsLearnerId: learner.id,
  });
  if (!v.ok) {
    state.phase = 'rejected-result';
    $('fail-msg').textContent = "EachOne's answer couldn't be checked, so nothing was recorded.";
    show('failed');
    lmsNotYet();
    return;
  }
  const r = v.result;
  state.result = r;
  if (r.outcome === 'passed') {
    lmsPassed();
    state.phase = 'passed';
    $('done-msg').textContent = r.message;
    const facts = [
      `Course: ${r.courseTitle} (version ${r.version}), ${r.sponsor}`,
      `Completed: ${new Date(r.completedAt).toLocaleDateString('en-AU')}`,
      r.expiresAt ? `Valid until: ${new Date(r.expiresAt).toLocaleDateString('en-AU')}` : null,
      `Assurance: ${r.assurance}`,
    ].filter(Boolean);
    $('facts').replaceChildren(...facts.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    show('done');
    say('Recorded in your LMS. You can close this window.');
  } else {
    lmsNotYet();
    state.phase = 'failed';
    let msg = r.message;
    if (r.reason === 'name_mismatch' && r.nameMismatchRoute === 'manual-review')
      msg += ' Your organisation reviews these by hand: ask your education team to check it.';
    $('fail-msg').textContent = msg;
    show('failed');
    say('');
  }
}

$('retry').addEventListener('click', () => openSession());

start().catch((e) => {
  console.error(e);
  state.phase = 'error';
  say('Something went wrong. Reload this page to try again.');
});
