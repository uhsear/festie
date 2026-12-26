# Running the tests locally

## Backend tests

`npm test` runs every `tests/*.test.ts` file. Most files are integration tests that need Postgres.
When `TEST_DATABASE_URL` is unset, suites that use `tests/_integration-helpers.ts` (or `requireTestDatabaseUrl`) print an error and exit with code 1.
Suites that import `skip` from `tests/_test-schema.ts` skip themselves instead. The database name must end in `_test`.

1. Start the test database: `npm run test:db:up`. It runs `postgres:16-alpine` on host port 5433.
   The script calls Node, so it also works from Windows `cmd.exe` and PowerShell.
2. Apply the migrations: `npm run test:db:migrate`.
3. Set the connection strings, then run the tests. Tests refuse to start without `DATABASE_URL`.

```
export TEST_DATABASE_URL=postgres://festie:festie@localhost:5433/festie_test
export DATABASE_URL=$TEST_DATABASE_URL
npm test
```

Stop the database with `npm run test:db:down`.

CI uses a different convention: a Postgres service on port 5432 with the user `test_user`.
The local container uses port 5433 and the user `festie`. Both use the database `festie_test`.
Never point `TEST_DATABASE_URL` at a production database.

## End-to-end tests

The e2e suite needs the same database and environment variables, with migrations applied, plus three more steps.

1. Build the web app: `pnpm --dir packages install --frozen-lockfile`, then `pnpm --dir packages --filter @festie/web build`.
   Without the build, the server serves a stub page and the tests fail.
2. Install the browser: `npx playwright install chromium`.
3. Run `npx playwright test --project=chromium --grep-invert screenshot`.

The responsive-design screenshot cases compare against the committed Linux baselines, so `--grep-invert screenshot` leaves them to CI.
No baselines are committed for the `visual-regression*` specs, and CI does not run them.
To use them, create local baselines first with `npm run test:visual:update` and `npm run test:visual:auth:update`, with the backend running.
The command above also picks up these specs. Expect failures there without local baselines, and in the signed-in cases, which need the `visreg-auth` session.
The specs `static-pages`, `brand-mark`, `brand-wordmark`, `web-load-smoke` and `visual-regression*` also need a backend that runs on `http://localhost:4000`.
`day-rows` needs no backend. It reads the stories, so first run `pnpm --dir packages --filter @festie/web build-storybook`.

## Mobile tests

`pnpm --dir packages --filter @festie/mobile test` runs the mobile suite with vitest.
