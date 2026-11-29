// Build-time switches and public addresses.

/**
 * Phase 0 test tools (timings, the native player spike, installing a course
 * from a link) appear in development builds and in internal test builds made
 * with EXPO_PUBLIC_TEST_TOOLS=1. Builds for App Review leave them out.
 */
export const TEST_TOOLS = __DEV__ || process.env.EXPO_PUBLIC_TEST_TOOLS === '1';

/** The public site: catalogue, privacy policy and support pages. */
export const SITE_URL = (process.env.EXPO_PUBLIC_CATALOGUE_URL || 'https://ghln-catalogue.pages.dev').replace(/\/+$/, '');
export const PRIVACY_URL = `${SITE_URL}/privacy/`;
export const SUPPORT_URL = `${SITE_URL}/support/`;
