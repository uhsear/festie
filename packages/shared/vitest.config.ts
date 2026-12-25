import { configDefaults, defineConfig } from 'vitest/config';

// Coverage thresholds sit 3 pts below (rounded down) the actuals measured 2026-11-18 with
// `pnpm --filter @festie/shared test:coverage` (statements=90.62%,
// branches=83.57%, functions=87.4%, lines=91.75%). They enforce only when
// COVERAGE=1 to gate regressions without slowing ordinary local/CI runs.
const withThresholds = process.env.COVERAGE === '1';

// The suite runs in vmThreads: each file gets a fresh vm context inside a shared worker, which skips
// the per-file process start and jsdom boot of the default forks pool (about 4x faster).
// These files stub globals a vm context does not let them redefine, or change the time zone, so they keep forks.
const forksTests = ['src/services/api.test.ts', 'src/utils/format.test.ts', 'src/utils/calendarDays.test.ts'];

export default defineConfig({
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'vm',
          environment: 'jsdom',
          pool: 'vmThreads',
          setupFiles: ['./src/test-setup.ts'],
          include: ['src/**/*.test.ts'],
          exclude: [...configDefaults.exclude, ...forksTests],
        },
      },
      {
        extends: true,
        test: {
          name: 'forks',
          environment: 'jsdom',
          pool: 'forks',
          setupFiles: ['./src/test-setup.ts'],
          include: forksTests,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/test-setup.ts', 'src/**/index.ts', 'src/types/**', 'src/global.d.ts'],
      ...(withThresholds && {
        thresholds: {
          statements: 87,
          branches: 80,
          functions: 84,
          lines: 88,
        },
      }),
    },
  },
});
