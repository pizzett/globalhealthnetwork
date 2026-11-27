// Turns src/player/bridge.js into a TypeScript string constant the app injects
// into the course web view. Run after editing bridge.js: npm run gen:bridge
// (`npm run check:bridge` fails if the generated file is out of date).
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/player/bridge.js', import.meta.url), 'utf8');
const out = new URL('../src/player/bridge.generated.ts', import.meta.url);
const text =
  '// Generated from bridge.js by scripts/gen-bridge.mjs. Do not edit.\n' +
  'export const BRIDGE_SOURCE = ' + JSON.stringify(src) + ';\n';

if (process.argv.includes('--check')) {
  if (readFileSync(out, 'utf8') !== text) {
    console.error('bridge.generated.ts is out of date: run npm run gen:bridge');
    process.exit(1);
  }
} else {
  writeFileSync(out, text);
}
