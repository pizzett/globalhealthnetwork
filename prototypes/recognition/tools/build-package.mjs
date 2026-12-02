// Build a Course B package (SCORM 1.2 zip) for one organisation and one
// requirement, to upload to a real LMS such as SCORM Cloud.
//
//   node tools/build-package.mjs --server https://your-tunnel.trycloudflare.com \
//        [--org northside-test] [--requirement hand-hygiene] [--out dist/...zip]
//
// The package carries the server address, the organisation and requirement
// IDs, and the public key it checks claim results with. It carries no
// approved list: that stays on the server (REC-04).

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, crc32 } from 'node:zlib';
import { loadOrMakeKeys } from '../server/server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function buildPackage({ serverUrl, orgId = 'northside-test', requirementId = 'hand-hygiene', keys, out }) {
  if (!/^https:\/\//.test(serverUrl ?? '')) throw new Error('--server must be an https:// address the LMS and the phone can both reach');
  keys ??= await loadOrMakeKeys();
  const lists = JSON.parse(await readFile(join(root, 'config/approved-lists.json'), 'utf8'));
  const org = lists.organisations.find((o) => o.orgId === orgId);
  const req = org?.requirements.find((r) => r.requirementId === requirementId);
  if (!req) throw new Error(`No requirement ${requirementId} for organisation ${orgId} in config/approved-lists.json`);

  const files = new Map();
  const src = join(root, 'course-b');
  for (const p of await walk(src)) {
    const rel = relative(src, p).split('\\').join('/');
    if (rel === 'imsmanifest.xml') continue;
    files.set(rel, await readFile(p));
  }
  const config = {
    serverUrl: serverUrl.replace(/\/$/, ''),
    orgId,
    requirementId,
    resultKey: { kid: keys.result.kid, jwk: keys.result.publicJwk },
  };
  files.set('config.json', Buffer.from(JSON.stringify(config, null, 1)));
  const title = `${req.title}: use a completion from EachOne`;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const manifest = (await readFile(join(src, 'imsmanifest.xml'), 'utf8'))
    .replace(/__ORG__/g, orgId)
    .replace(/__REQ__/g, requirementId)
    .replace(/__TITLE__/g, esc(title))
    .replace('__FILES__', [...files.keys()].sort().map((f) => `      <file href="${esc(f)}"/>`).join('\n'));
  files.set('imsmanifest.xml', Buffer.from(manifest));

  out ??= join(root, 'dist', `course-b-${orgId}-${requirementId}.zip`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, zip(files));
  return { out, config, files: [...files.keys()] };
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

// Minimal zip writer (deflate), enough for an LMS upload.
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = deflateRawSync(data, { level: 9 });
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(0, 10); // time/date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

if (process.argv[1]?.endsWith('build-package.mjs')) {
  const args = process.argv.slice(2);
  const flag = (n) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : undefined;
  };
  buildPackage({ serverUrl: flag('--server'), orgId: flag('--org'), requirementId: flag('--requirement'), out: flag('--out') })
    .then(({ out, files }) => console.log(`Built ${out} (${files.length} files). Upload it to your LMS as a SCORM 1.2 course.`))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
