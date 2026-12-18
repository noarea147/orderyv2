// Metro config for the pnpm monorepo (node-linker=hoisted).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Watch the whole repo so edits in packages/shared hot-reload.
config.watchFolders = [workspaceRoot];
// Generated web bundles are outside the mobile dependency graph.
config.resolver.blockList = [
  ...[].concat(config.resolver.blockList ?? []),
  /[\\/]apps[\\/]web[\\/]\.next[^\\/]*([\\/]|$)/,
];
// Resolve from the app first, then the hoisted root node_modules.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
// @ordery/shared is consumed as TypeScript source through its `exports` / `react-native` fields.
config.resolver.unstable_enablePackageExports = true;

module.exports = config;
