// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Bundle sample course zips as plain assets (assets/courses/*.zip).
config.resolver.assetExts.push('zip');

module.exports = config;
