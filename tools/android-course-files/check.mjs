// Desk check of the Android course file server (APP-05), with no Android SDK.
//
// Compiles CourseFiles.java and the shouldInterceptRequest method exactly as
// patched into react-native-webview (apps/mobile/patches), against tiny stubs
// of the Android classes they use, then asks it for files a course should and
// shouldn't get. Needs a JDK (javac, java) and `npm install` in apps/mobile.
//
//   node tools/android-course-files/check.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '../../apps/mobile/node_modules/react-native-webview/android/src/main/java/com/reactnativecommunity/webview');
const client = readFileSync(join(pkg, 'RNCWebViewClient.java'), 'utf8');
const start = client.indexOf('    // EachOne (APP-05)');
const endMark = 'new java.io.ByteArrayInputStream(new byte[0]));\n    }\n';
if (start < 0) throw new Error('RNCWebViewClient.java is not patched: run npm install in apps/mobile');
const end = client.indexOf(endMark, start) + endMark.length;

const work = mkdtempSync(join(tmpdir(), 'course-files-'));
const src = join(work, 'src');
cpSync(join(here, 'stubs'), src, { recursive: true });
const out = join(src, 'com/reactnativecommunity/webview');
mkdirSync(out, { recursive: true });
cpSync(join(pkg, 'CourseFiles.java'), join(out, 'CourseFiles.java'));
writeFileSync(join(out, 'Client.java'),
  'package com.reactnativecommunity.webview;\nimport android.webkit.*;\npublic class Client extends WebViewClient {\n' + client.slice(start, end) + '}\n');
cpSync(join(here, 'CourseFilesCheck.java'), join(out, 'CourseFilesCheck.java'));
const files = execFileSync('find', [src, '-name', '*.java'], { encoding: 'utf8' }).trim().split('\n');
let code = 0;
try {
  execFileSync('javac', ['-d', join(work, 'out'), ...files], { stdio: 'inherit' });
  execFileSync('java', ['-cp', join(work, 'out'), 'com.reactnativecommunity.webview.CourseFilesCheck'], { stdio: 'inherit' });
} catch {
  code = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(code);
