// Browser test: the real pages, end to end, in headless Chromium.
// One browser context plays the phone (holder page), another the work
// computer (mock LMS running the Course B package in an iframe).
//
// Needs Playwright with Chromium. If it isn't installed the test is skipped:
//   npm install --no-save playwright && npx playwright install chromium

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startTestServer } from './helpers.mjs';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {}

let t;
let browser;
before(async () => {
  if (!chromium) return;
  t = await startTestServer();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await t?.close();
});

async function phoneWithCompletion(name = 'Jane Citizen') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${t.base}/holder/`);
  await page.fill('#learner', name);
  await page.click('#issue-form button[type=submit]');
  await page.waitForFunction(() => document.getElementById('issue-msg').textContent.startsWith('Done'));
  return page;
}

async function launchCourseB({ name = 'Citizen, Jane', requirement = 'hand-hygiene' } = {}) {
  const ctx = await browser.newContext();
  const lms = await ctx.newPage();
  await lms.goto(`${t.base}/lms/`);
  await lms.fill('#name', name);
  await lms.selectOption('#req', requirement);
  await lms.click('#launch button[type=submit]');
  const frame = lms.frameLocator('#sco');
  await frame.locator('#qr img').waitFor();
  const handle = await lms.$('#sco');
  const courseB = await handle.contentFrame();
  await courseB.waitForFunction(() => window.__courseB?.phase === 'waiting');
  const session = await courseB.evaluate(() => window.__courseB.session);
  return { lms, courseB, session };
}

async function claimOnPhone(phone, claimUrl, mode = 'normal') {
  // The phone's camera opens the QR code's URL; here we open it directly.
  await phone.goto(claimUrl.replace(/^https?:\/\/[^/]+/, t.base));
  await phone.locator('#claim-go').waitFor({ state: 'visible' });
  if (mode !== 'normal') {
    await phone.click('details summary');
    await phone.check(`input[name=mode][value=${mode}]`);
  }
  await phone.click('#claim-go');
  await phone.waitForFunction(() => /ok|bad/.test(document.getElementById('claim-result').className));
  return phone.textContent('#claim-result');
}

test('browser: scan, sign on the phone, LMS records passed', { skip: !chromium && 'Playwright not installed' }, async () => {
  const phone = await phoneWithCompletion();
  const { lms, courseB, session } = await launchCourseB();
  const phoneSays = await claimOnPhone(phone, session.claimUrl);
  assert.match(phoneSays, /recognised/);
  await courseB.waitForFunction(() => window.__courseB.phase === 'passed', null, { timeout: 10000 });
  const status = await lms.evaluate(() => window.__lms.cmi['cmi.core.lesson_status']);
  assert.equal(status, 'passed');
  assert.match(await lms.textContent('#status-badge'), /passed/);
});

test('browser: wrong device is refused and the LMS is not told passed', { skip: !chromium && 'Playwright not installed' }, async () => {
  const phone = await phoneWithCompletion();
  const { lms, courseB, session } = await launchCourseB();
  const phoneSays = await claimOnPhone(phone, session.claimUrl, 'other-key');
  assert.match(phoneSays, /different phone/);
  await courseB.waitForFunction(() => window.__courseB.phase === 'failed', null, { timeout: 10000 });
  assert.notEqual(await lms.evaluate(() => window.__lms.cmi['cmi.core.lesson_status']), 'passed');
  assert.match(await courseB.textContent('#fail-msg'), /different phone/);
});

test('browser: tampered credential is refused', { skip: !chromium && 'Playwright not installed' }, async () => {
  const phone = await phoneWithCompletion();
  const { lms, courseB, session } = await launchCourseB();
  assert.match(await claimOnPhone(phone, session.claimUrl, 'tamper'), /changed/);
  await courseB.waitForFunction(() => window.__courseB.phase === 'failed', null, { timeout: 10000 });
  assert.notEqual(await lms.evaluate(() => window.__lms.cmi['cmi.core.lesson_status']), 'passed');
});

test('browser: course not on the approved list is refused', { skip: !chromium && 'Playwright not installed' }, async () => {
  const phone = await phoneWithCompletion();
  const { lms, courseB, session } = await launchCourseB({ requirement: 'manual-handling' });
  assert.match(await claimOnPhone(phone, session.claimUrl), /doesn't accept/);
  await courseB.waitForFunction(() => window.__courseB.phase === 'failed', null, { timeout: 10000 });
  assert.notEqual(await lms.evaluate(() => window.__lms.cmi['cmi.core.lesson_status']), 'passed');
});

test('browser: scanning the same QR code twice is refused the second time', { skip: !chromium && 'Playwright not installed' }, async () => {
  const phone = await phoneWithCompletion();
  const { courseB, session } = await launchCourseB();
  await claimOnPhone(phone, session.claimUrl);
  await courseB.waitForFunction(() => window.__courseB.phase === 'passed', null, { timeout: 10000 });
  await phone.goto(`${t.base}/holder/`);
  assert.match(await claimOnPhone(phone, session.claimUrl), /already been used/);
});
