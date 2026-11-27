// Noted as early as JS can, for the Phase 0 app-start timing. This misses the
// native part of a cold start; measure that with `adb shell am start -W`
// (see docs/phase-0/how-to-test.md).
(globalThis as { __GHLN_JS_START__?: number }).__GHLN_JS_START__ = Date.now();

import { registerRootComponent } from 'expo';

import App from './App';

registerRootComponent(App);
