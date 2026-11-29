// Keys whose course packages this app installs as verified.
//
// test-2026-11 is a throwaway test key; its private half is in the project
// files, not the repository. It is trusted only in development builds and in
// builds made with EXPO_PUBLIC_TRUST_TEST_KEY=1 (internal test builds). Before
// a public release, the signing service's production key goes here and the
// test key is no longer trusted.
import type { TrustedKeys } from './signing';

const PRODUCTION_KEYS: TrustedKeys = {};

const TEST_KEYS: TrustedKeys = {
  'test-2026-11': '4778856de1a9abb5349436a5556d1183f3f0d573c65554f18a33eb3ebc6891bd',
};

export const TRUSTED_KEYS: TrustedKeys =
  __DEV__ || process.env.EXPO_PUBLIC_TRUST_TEST_KEY === '1' ? { ...PRODUCTION_KEYS, ...TEST_KEYS } : PRODUCTION_KEYS;

/** Unsigned zips (test installs from a link) are allowed only in the same builds. */
export const ALLOW_UNSIGNED = __DEV__ || process.env.EXPO_PUBLIC_TRUST_TEST_KEY === '1';
