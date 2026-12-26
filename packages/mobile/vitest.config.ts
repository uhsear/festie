import { configDefaults, defineConfig } from 'vitest/config';

// The suite runs in vmThreads: each file gets a fresh vm context inside a shared worker, which skips
// the per-file module re-import of the default forks pool (about 3x faster).
// metro-bundle-trim requires metro.config.js, which calls Node module internals a vm context lacks, so it keeps forks.
// unsaved-guard-router stubs two native packages under expo-router, which also needs Node's own module loader.
const forksTests = ['__tests__/metro-bundle-trim.test.ts', '__tests__/unsaved-guard-router.test.tsx'];

// Mobile unit tests run ONLY pure, framework-free modules (no React Native
// rendering) — webviewBridge, festivalEditState, and the lifted
// adminValidators. So the node environment is correct here; we deliberately do
// NOT add jsdom or any RN transform. The tested modules either import nothing
// or only types from `@festie/shared/...`, whose `exports` map points at the
// workspace's TS source — vite resolves that through the pnpm symlink, so no
// alias is required.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'vm',
          pool: 'vmThreads',
          include: ['**/*.test.{ts,tsx}'],
          exclude: [...configDefaults.exclude, ...forksTests],
        },
      },
      {
        extends: true,
        test: {
          name: 'forks',
          pool: 'forks',
          include: forksTests,
        },
      },
    ],
  },
});
