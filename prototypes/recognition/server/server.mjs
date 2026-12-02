// HTTP front for the prototype platform, plus the static pages:
//   /holder/   the phone-side holder (stands in for the EachOne app)
//   /lms/      a mock LMS that runs the Course B package with a SCORM 1.2 API
//   /admin/    the claim log (REC-17) and a revoke button, behind a token
//
//   node server/server.mjs            (PORT=8787 by default)
//
// No dependencies beyond Node 22+.

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, appendFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPlatform, newPlatformKeys, httpError } from './platform.mjs';
import { randomId } from '../course-b/lib/ghln-crypto.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.zip': 'application/zip',
};

// Which folder each URL prefix serves.
const STATIC = [
  ['/holder/', 'holder'],
  ['/lms/course/', 'course-b'],
  ['/lms/', 'lms'],
  ['/admin/', 'admin'],
  ['/shared/', 'course-b/lib'],
  ['/dist/', 'dist'],
];

export async function loadOrMakeKeys(dir = join(root, '.keys')) {
  const file = join(dir, 'platform-keys.json');
  if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  const keys = await newPlatformKeys();
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(keys, null, 1));
  return keys;
}

export async function startServer({
  port = 8787,
  host = '0.0.0.0',
  keys,
  now,
  logFile = join(root, '.data', 'claim-log.jsonl'),
  adminToken = process.env.ADMIN_TOKEN || randomId(9),
  publicUrl = process.env.PUBLIC_URL,
  quiet = false,
} = {}) {
  keys ??= await loadOrMakeKeys();
  const courses = JSON.parse(await readFile(join(root, 'config/courses.json'), 'utf8'));
  const approvedLists = JSON.parse(await readFile(join(root, 'config/approved-lists.json'), 'utf8'));
  if (logFile) await mkdir(dirname(logFile), { recursive: true });
  const platform = await createPlatform({
    keys,
    courses,
    approvedLists,
    now,
    onLog: (e) => logFile && appendFile(logFile, JSON.stringify(e) + '\n').catch(() => {}),
  });

  const baseUrl = (req) => {
    if (publicUrl) return publicUrl.replace(/\/$/, '');
    const h = req.headers['x-forwarded-host'] || req.headers.host;
    const local = /^(localhost|127\.|\[::1\])/.test(h);
    const proto = req.headers['x-forwarded-proto'] || (local ? 'http' : 'https');
    return `${proto}://${h}`;
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;
    try {
      if (path.startsWith('/api/')) {
        // Course B runs inside the LMS's own origin, so the API allows any
        // origin. No cookies are used, so this exposes nothing extra.
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Cache-Control', 'no-store');
        if (req.method === 'OPTIONS') return send(res, 204);
        return await api(req, res, url, path);
      }
      if (path === '/') return redirect(res, '/index.html');
      if (path === '/index.html') return file(res, join(root, 'server/index.html'));
      if (path === '/lms/course/config.json') return json(res, 200, mockConfig());
      for (const [prefix, dir] of STATIC) {
        if (path.startsWith(prefix)) {
          let rel = path.slice(prefix.length) || 'index.html';
          if (rel.endsWith('/')) rel += 'index.html';
          const full = normalize(join(root, dir, decodeURIComponent(rel)));
          if (!full.startsWith(join(root, dir))) return send(res, 403);
          return file(res, full);
        }
      }
      if (path === '/holder' || path === '/lms' || path === '/admin') return redirect(res, path + '/');
      send(res, 404, 'Not found');
    } catch (e) {
      if (!e.status && !quiet) console.error(e);
      json(res, e.status || 500, { error: e.status ? e.message : 'server error' });
    }
  });

  function mockConfig() {
    // The mock LMS loads Course B from this server, so it talks to the API on
    // the same origin. allowOverride lets the mock LMS switch requirement;
    // built packages never set it.
    return {
      serverUrl: '',
      orgId: 'northside-test',
      requirementId: 'hand-hygiene',
      allowOverride: true,
      resultKey: platform.publicKeys.result,
    };
  }

  async function api(req, res, url, path) {
    const body = req.method === 'POST' ? await readJson(req) : null;
    if (path === '/api/keys' && req.method === 'GET') return json(res, 200, platform.publicKeys);

    if (path === '/api/issue' && req.method === 'POST') {
      const credential = await platform.issue(body);
      return json(res, 200, { credential });
    }
    if (path === '/api/claims/sessions' && req.method === 'POST') {
      const s = platform.openSession(body);
      return json(res, 200, { ...s, claimUrl: `${baseUrl(req)}/holder/#c=${s.challenge}` });
    }
    let m;
    if ((m = path.match(/^\/api\/claims\/challenge\/([^/]{1,200})$/)) && req.method === 'GET') {
      return json(res, 200, platform.challengeInfo(decodeURIComponent(m[1])));
    }
    if (path === '/api/claims/respond' && req.method === 'POST') {
      const r = await platform.respond(body);
      return json(res, r.status, r.body);
    }
    if ((m = path.match(/^\/api\/claims\/sessions\/([A-Za-z0-9_-]+)\/result$/)) && req.method === 'GET') {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      return json(res, 200, platform.result(m[1], token));
    }
    if (path.startsWith('/api/admin/')) {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (token !== adminToken) throw httpError(401, 'admin token needed');
      if (path === '/api/admin/log' && req.method === 'GET') return json(res, 200, { log: platform.log });
      if (path === '/api/admin/revoke' && req.method === 'POST')
        return json(res, platform.revoke(body?.credentialId) ? 200 : 404, { credentialId: body?.credentialId });
    }
    throw httpError(404, 'no such endpoint');
  }

  await new Promise((r) => server.listen(port, host, r));
  const actualPort = server.address().port;
  if (!quiet) {
    console.log(`EachOne recognition prototype on http://localhost:${actualPort}`);
    console.log(`  Phone holder:  /holder/`);
    console.log(`  Mock LMS:      /lms/`);
    console.log(`  Claim log:     /admin/   (admin token: ${adminToken})`);
  }
  return { server, platform, port: actualPort, adminToken, close: () => new Promise((r) => server.close(r)) };
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 64 * 1024) throw httpError(413, 'too big');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw httpError(400, 'bad JSON');
  }
}

function send(res, status, text = '') {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}
function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function redirect(res, to) {
  res.writeHead(302, { Location: to });
  res.end();
}
async function file(res, full) {
  try {
    const s = await stat(full);
    if (!s.isFile()) return send(res, 404, 'Not found');
  } catch {
    return send(res, 404, 'Not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(await readFile(full));
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('server.mjs')) {
  startServer({ port: Number(process.env.PORT) || 8787 });
}
