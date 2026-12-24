// @ts-check
'use strict';

const js = require('@eslint/js');
const globals = require('globals');
const tseslint = require('typescript-eslint');
const sqlPlugin = require('eslint-plugin-sql').default;

module.exports = [
  // Base recommended rules
  js.configs.recommended,

  // Ignore patterns (replaces .eslintignore)
  {
    ignores: ['node_modules/**', 'public/**', 'tests/__snapshots__/**', 'tests/deploy/**', 'tests/e2e/**', 'tests/fixtures/**', 'ecosystem.config.cjs', 'playwright.config.cjs'],
  },

  // Server-side TypeScript (lib/, routes/, server.ts)
  {
    files: ['lib/**/*.ts', 'routes/**/*.ts', 'server.ts', 'tests/*.ts', 'tests/types/**/*.ts', 'scripts/**/*.ts'],
    plugins: {
      sql: sqlPlugin,
      '@typescript-eslint': tseslint.plugin,
    },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parser: tseslint.parser,
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['warn', { allow: ['debug', 'error', 'warn'] }],
      'no-var': 'error',
      'prefer-const': 'warn',
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
      'no-throw-literal': 'error',
      'no-shadow': 'off',
      '@typescript-eslint/no-shadow': 'warn',
      'no-redeclare': 'off',
      '@typescript-eslint/no-redeclare': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-new-wrappers': 'error',
      'no-async-promise-executor': 'error',
      'no-return-await': 'warn',
      'no-template-curly-in-string': 'warn',
      'require-atomic-updates': 'warn',
      'no-empty': 'warn',
      'no-control-regex': 'warn',
      'no-undef': 'off',
      'no-dupe-keys': 'warn',
      'sql/format': ['warn', {
        ignoreExpressions: true,
        ignoreInline: true,
        ignoreTagless: false,
        ignoreStartWithNewLine: true,
        retainBaseIndent: true,
      }, {
        language: 'postgresql',
        keywordCase: 'preserve',
        dataTypeCase: 'preserve',
        functionCase: 'preserve',
        identifierCase: 'preserve',
        paramTypes: { numbered: ['$'] },
        tabWidth: 2,
      }],
      'sql/no-unsafe-query': 'off',
    },
  },

  // Typed-handler ratchet — converted route modules + the typing foundation.
  // These files have been brought under precise types; forbid NEW `any` here so
  // the conversion can't silently regress. Scoped to EXACTLY the files with zero
  // `any` (measured with the rule on); the rest of lib/ and routes/ stays on the
  // looser server-TS rules above. When you clear the last `any` from a file, add it here.
  // Genuinely-unavoidable infra `any` (index-signature catch-alls, Zod's
  // ZodType<any>) is opted out inline with a justified eslint-disable.
  {
    files: [
      'routes/crew-meeting-points.ts',
      'routes/crew-invites.ts',
      'routes/crew-members.ts',
      'routes/crew-rides.ts',
      'routes/crew-status.ts',
      'routes/account.ts',
      'lib/types/**/*.ts',
      'lib/account-export-records.ts',
      'lib/announcements.ts',
      'lib/app-context/avatar.ts',
      'lib/artist-duplicates.ts',
      'lib/artist-key.ts',
      'lib/artist-links.ts',
      'lib/artist-viewer.ts',
      'lib/audit-actions.ts',
      'lib/avatar-worker.ts',
      'lib/brand-html.ts',
      'lib/concurrency.ts',
      'lib/constants.ts',
      'lib/crew-reform.ts',
      'lib/db/index.ts',
      'lib/db/sql-split.ts',
      'lib/db/stores/analytics.ts',
      'lib/db/stores/artist-visibility.ts',
      'lib/db/stores/crews-days.ts',
      'lib/db/stores/crews.ts',
      'lib/db/stores/email-tokens.ts',
      'lib/db/stores/policy-notices.ts',
      'lib/db/stores/ratings-crew-wrap.ts',
      'lib/db/stores/share-links.ts',
      'lib/db/utils.ts',
      'lib/design-css.ts',
      'lib/emitter.ts',
      'lib/gdpr-export.ts',
      'lib/helpers/artist-error.ts',
      'lib/helpers/creator-or-owner.ts',
      'lib/helpers/crew-list-cap.ts',
      'lib/helpers/device-label.ts',
      'lib/helpers/festival-exists.ts',
      'lib/helpers/ip-key.ts',
      'lib/helpers/name-filter.ts',
      'lib/helpers/pick-clashes.ts',
      'lib/idempotency-middleware.ts',
      'lib/instrument.ts',
      'lib/invite-pages.ts',
      'lib/middleware.ts',
      'lib/notifications/dnd.ts',
      'lib/notifications/send.ts',
      'lib/oauth/discord.ts',
      'lib/oauth/secretbox.ts',
      'lib/organizer-engagement.ts',
      'lib/page-theme-script.ts',
      'lib/process-role.ts',
      'lib/responseSchemas.ts',
      'lib/schemas.ts',
      'lib/schemas/account.ts',
      'lib/schemas/artist.ts',
      'lib/schemas/auth.ts',
      'lib/schemas/beacons.ts',
      'lib/schemas/bot.ts',
      'lib/schemas/crew-activity.ts',
      'lib/schemas/crew.ts',
      'lib/schemas/expenses.ts',
      'lib/schemas/festival.ts',
      'lib/schemas/middleware.ts',
      'lib/schemas/moderation.ts',
      'lib/schemas/oauth-discord.ts',
      'lib/schemas/organization.ts',
      'lib/schemas/params.ts',
      'lib/schemas/primitives.ts',
      'lib/schemas/profile.ts',
      'lib/schemas/query.ts',
      'lib/socket-setup.ts',
      'lib/threadpool-size.ts',
      'lib/time-zone.ts',
      'routes/analytics-install.ts',
      'routes/bot.ts',
      'routes/health.ts',
      'routes/weather.ts',
      'scripts/build-brand.ts',
      'scripts/build-legal-css.ts',
      'scripts/ci/migrate-test-db.ts',
      'scripts/spotify-refresh-stale.ts',
      'scripts/staging/drive-demo-crew.ts',
      'scripts/staging/seed-demo-festival.ts',
      'scripts/staging/seed-store-shots-android.ts',
      'scripts/staging/seed-synthetic-profiles.ts',
      'tests/types/contracts.type-test.ts',
    ],
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parser: tseslint.parser,
      globals: {
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },

  // Browser-side JS (public/)
  {
    files: ['public/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'warn',
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
      'no-throw-literal': 'error',
      'no-shadow': 'warn',
      'no-redeclare': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-new-wrappers': 'error',
      'no-async-promise-executor': 'error',
      'no-return-await': 'warn',
      'no-template-curly-in-string': 'warn',
      'require-atomic-updates': 'warn',
      'no-console': 'off',
    },
  },

  // Script files
  {
    files: ['scripts/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'warn',
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
      'no-console': 'off',
    },
  },

  {
    files: ['scripts/**/*.js', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'warn',
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
      'no-console': 'off',
    },
  },

  // The store-media scripts pass functions to Playwright page.evaluate, which run in the browser.
  {
    files: ['scripts/store-media/**/*.mjs'],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
];
