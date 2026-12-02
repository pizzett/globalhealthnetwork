// Phase 0 desk check of the web view player, in headless Chromium.
//
// Plays a pptx2scorm course the way the app does: unpacked to local files,
// opened from file://, with the app's own bridge (src/player/bridge.js) as the
// only "LMS". A simulated learner completes it, then the course is reopened
// from the saved record to check that it resumes.
//
// This is not the reference phone. CPU throttling (default 6x) gives a rough
// idea of a low-end Android phone; real numbers come from the app on the device.
//
// --android plays it the way the Android app does instead (APP-05): from the
// course's own origin, https://check.course.invalid/, answered from the course
// folder only (as CourseFiles.java does on the phone), with no file access.
//
//   node tools/player-check/check.mjs [course.zip] [--cpu 6] [--out dir] [--android]
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { learnerStep } from './learner-step.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// Playwright: this folder's own install if there is one, else a global one.
const { chromium } = createRequire(import.meta.url)('playwright');
const mobile = resolve(here, '../../apps/mobile');
const { unpackCourseZip } = await import(pathToFileURL(join(mobile, 'src/courses/unpack.ts')).href);
const bridge = readFileSync(join(mobile, 'src/player/bridge.js'), 'utf8');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const cpu = Number(flag('--cpu', '6'));
const android = args.includes('--android');
if (android) args.splice(args.indexOf('--android'), 1);
const ORIGIN = 'https://check.course.invalid';
const outDir = resolve(flag('--out', join(here, 'out')));
const zipPath = resolve(args[0] ?? join(mobile, 'assets/courses/riverside.zip'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (ok, what) => {
  results.push({ ok: !!ok, what });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

// ---- Install, as the app does ---------------------------------------------
const t0 = Date.now();
const course = unpackCourseZip(new Uint8Array(readFileSync(zipPath)));
const dir = mkdtempSync(join(tmpdir(), 'ghln-course-'));
for (const [rel, bytes] of course.files) {
  const p = join(dir, ...rel.split('/'));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
}
const installMs = Date.now() - t0;
console.log(`Installed "${course.title}" (${course.files.size} files, ${(course.totalBytes / 1048576).toFixed(1)} MB) in ${installMs} ms`);

const components = JSON.parse(readFileSync(join(dir, 'course/en/components.json'), 'utf8'));
const answers = Object.fromEntries(
  components.filter((c) => c._component === 'mcq').map((c) => [c._id, c._items.map((i) => i._shouldBeSelected)]),
);

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: android ? [] : ['--allow-file-access-from-files'] });
// Something a course must never read: the learner's records sit beside the
// courses folder on the phone.
const secret = join(dirname(dir), `ghln-records-${Date.now()}.json`);
writeFileSync(secret, '{"secret":true}');
const isLocalUrl = (u) => (android ? u.startsWith(ORIGIN + '/') : u.startsWith('file://'));

// Android's course server, as in CourseFiles.java: files inside this course's
// folder only, 404 for everything else, nothing from the network.
async function serveCourse(route) {
  const u = new URL(route.request().url());
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', mp4: 'video/mp4', mp3: 'audio/mpeg', pdf: 'application/pdf', txt: 'text/plain', xml: 'application/xml' };
  const target = resolve(dir, '.' + decodeURIComponent(u.pathname));
  let ok = u.protocol === 'https:' && u.host === new URL(ORIGIN).host && target.startsWith(dir + '/');
  let body;
  try { body = ok ? readFileSync(target) : null; } catch { ok = false; }
  if (!ok) return route.fulfill({ status: 404, body: '' });
  const ext = target.split('.').pop().toLowerCase();
  return route.fulfill({ status: 200, body, contentType: types[ext] ?? 'application/octet-stream' });
}

let record = {};
const timings = [];

async function open(label) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });

  const messages = [];
  const external = [];
  const errors = [];
  page.on('request', (r) => {
    if (!isLocalUrl(r.url())) external.push(r.url());
  });
  if (android) await page.route(/^https?:\/\/([^/]+\.)?course\.invalid\//, serveCourse);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.exposeFunction('__ghlnPost', (text) => {
    const m = JSON.parse(text);
    messages.push(m);
    if (m.type === 'commit') record = m.cmi;
    if (m.type === 'firstScreen' || m.type === 'pageChange') timings.push({ run: label, ...m });
  });
  // The app's injectedJavaScriptBeforeContentLoaded, verbatim.
  // Phone web views refuse fetch() of file:// URLs (XMLHttpRequest still
  // works). Desktop Chromium allows it, so refuse it here as a phone would.
  await page.addInitScript(() => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      return url.protocol === 'file:' ? Promise.reject(new TypeError('file:// fetch is not allowed in a web view')) : real(input, init);
    };
  });
  // Any Adapt pop-up message (such as "not connected to the LMS") is noted
  // before the simulated learner closes it.
  const popups = [];
  await page.exposeFunction('__ghlnPopup', (text) => popups.push(text));
  await page.addInitScript(() => {
    const seen = new WeakSet();
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('.notify__popup')) {
        if (!seen.has(el)) { seen.add(el); window.__ghlnPopup(el.innerText.trim().slice(0, 200)); }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.addInitScript(
    `window.__GHLN_SEED__ = ${JSON.stringify({ courseId: 'check', cmi: record })};\n${bridge}`,
  );
  const started = Date.now();
  await page.goto(android ? `${ORIGIN}/${course.launch}` : pathToFileURL(join(dir, course.launch)).href);
  for (let i = 0; i < 600 && !messages.some((m) => m.type === 'firstScreen'); i++) await sleep(50);
  const wallMs = Date.now() - started;
  return { context, page, messages, external, errors, popups, wallMs };
}

async function work(page, answer) {
  let idle = 0;
  for (let tick = 0; tick < 500 && idle < 3; tick++) {
    const acted = await page.evaluate(learnerStep, {
      answer, answers, canAnswer: true, view: true, onward: true, match: '',
    });
    idle = acted ? 0 : idle + 1;
    await sleep(acted === 'next-lesson' ? 2000 : acted === 'view' ? 500 : acted ? 350 : 500);
  }
  await sleep(1500); // let the half-second save land
}

// ---- Run 1: a new learner completes the course ------------------------------
const first = await open('first');
check(first.messages.some((m) => m.type === 'initialize'), 'the course finds the app\'s SCORM API offline');
check(first.messages.some((m) => m.type === 'firstScreen'), 'the course shows its first screen');
await first.page.screenshot({ path: join(outDir, '01-menu.png') });
await first.page.click('.boxmenu-item button, .boxmenu-item .js-btn-click');
await sleep(2500);
await first.page.screenshot({ path: join(outDir, '02-first-page.png') });
await work(first.page, 'right');
await first.page.screenshot({ path: join(outDir, '03-end.png') });
const opened = first.messages.filter((m) => m.type === 'open');
check(opened.length > 0 && first.page.url().split('#')[0].endsWith(course.launch),
  `documents go to the app's viewer and the course stays open (${opened.map((m) => m.url.split('/').pop()).join(', ') || 'none opened'})`);
// "Open in its own window" for a web page: a panel over the course with a way back.
const panel = await first.page.evaluate(() => {
  const w = window.open('course/en/images/module-slide19/story.html', '_blank');
  const p = document.getElementById('ghln-panel');
  const ok = !!p && !!w && w === p.querySelector('iframe').contentWindow;
  p && p.querySelector('button').click();
  return ok && !document.getElementById('ghln-panel');
});
check(panel, 'a web page opened in its own window shows over the course, and Back returns to it');
const status = record['cmi.core.lesson_status'];
check(['passed', 'completed'].includes(status), `the record on the "phone" says ${status ?? 'nothing'} (want passed)`);
check(!!record['cmi.suspend_data'], 'progress (suspend data) is saved');
if (android) {
  // What a course's script could try, to read beyond its own folder.
  const reach = await first.page.evaluate(async (secretUrl) => {
    const tryXhr = (url) => new Promise((done) => {
      try {
        const x = new XMLHttpRequest();
        x.open('GET', url);
        x.onload = () => done(x.status === 200 || (x.status === 0 && x.responseText) ? 'read' : 'refused');
        x.onerror = () => done('refused');
        x.send();
      } catch (e) { done('refused'); }
    });
    const tryFetch = (url) => fetch(url).then((r) => (r.ok ? 'read' : 'refused'), () => 'refused');
    return {
      file: await tryXhr(secretUrl),
      fileFetch: await tryFetch(secretUrl),
      up: await tryFetch('/../' + secretUrl.split('/').pop()),
      encodedUp: await tryFetch('/%2e%2e/' + secretUrl.split('/').pop()),
      other: await tryFetch('https://other.course.invalid/index.html'),
    };
  }, pathToFileURL(secret).href);
  check(Object.values(reach).every((v) => v === 'refused'),
    `the course can't read outside its own folder (${Object.entries(reach).map(([k, v]) => `${k} ${v}`).join(', ')})`);
}
// (Leaving out the deliberate attempts above to read outside the course.)
first.external = first.external.filter((u) => !/course\.invalid\//.test(u) && !u.includes('ghln-records-'));
if (first.external.length) console.log('Fetched:', first.external.slice(0, 5).join(' '));
check(first.external.length === 0, `nothing is fetched from the internet (${first.external.length} requests)`);
const lmsPopups = first.popups.filter((t) => /not connected|error has occurred/i.test(t));
check(lmsPopups.length === 0, `no "not connected" or error pop-ups (${lmsPopups.length}${lmsPopups[0] ? ': ' + lmsPopups[0].replace(/\s+/g, ' ').slice(0, 80) : ''})`);
check(first.errors.length === 0, `no script errors (${first.errors.slice(0, 3).join(' | ') || 'none'})`);
await first.context.close();

// ---- Run 2: the learner comes back later --------------------------------------
const saved = JSON.stringify(record);
const second = await open('reopen');
await sleep(1500);
const menuDone = await second.page.evaluate(() =>
  [...document.querySelectorAll('.boxmenu-item')].map((el) => /\bis-complete\b/.test(el.className) || /Completed/i.test(el.innerText)),
);
await second.page.screenshot({ path: join(outDir, '04-reopened.png') });
check(menuDone.length > 0 && menuDone.every(Boolean), `on reopening, every section shows as complete (${menuDone.filter(Boolean).length}/${menuDone.length})`);
check(record['cmi.core.lesson_status'] === status, 'reopening keeps the result');
// Page changes on a resumed course, for more timing samples.
const items = await second.page.$$('.boxmenu-item button, .boxmenu-item .js-btn-click');
for (let i = 0; i < items.length; i++) {
  await second.page.evaluate(() => { location.hash = '#/'; });
  await sleep(1500);
  const buttons = await second.page.$$('.boxmenu-item button, .boxmenu-item .js-btn-click');
  await buttons[i].click();
  await sleep(2000);
}
await second.context.close();
await browser.close();
rmSync(dir, { recursive: true, force: true });
rmSync(secret, { force: true });

// ---- Report ---------------------------------------------------------------------
const pick = (type) => timings.filter((t) => t.type === type).map((t) => t.ms).sort((a, b) => a - b);
const stat = (xs) => xs.length
  ? { n: xs.length, min: xs[0], median: xs.length % 2 ? xs[(xs.length - 1) / 2] : Math.round((xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2), p90: xs[Math.min(xs.length - 1, Math.ceil(xs.length * 0.9) - 1)], max: xs[xs.length - 1] }
  : null;
const report = {
  course: course.title,
  zip: zipPath.split('/').pop(),
  megabytes: +(course.totalBytes / 1048576).toFixed(1),
  cpuThrottle: cpu,
  mode: android ? 'android (course origin, no file access)' : 'ios (file://)',
  installMs,
  firstScreenMs: stat(pick('firstScreen')),
  pageChangeMs: stat(pick('pageChange')),
  checks: results,
  savedRecordBytes: saved.length,
  at: new Date().toISOString(),
};
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ installMs, firstScreenMs: report.firstScreenMs, pageChangeMs: report.pageChangeMs }, null, 1));
process.exit(results.every((r) => r.ok) ? 0 : 1);
