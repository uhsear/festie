// Builds the test schema with the production migration runner. Never apply
// migrations/*.sql with a bare psql loop: it leaves most versions unrecorded,
// so the runner later re-applies them and resurrects objects that newer
// migrations dropped (see tests/ci-migration-path.test.ts).
export {};
const url = process.env.TEST_DATABASE_URL ?? 'postgres://festie:festie@localhost:5433/festie_test';
// lib/config refuses an implicit DATABASE_URL in a test process, so set both before it loads.
process.env.DATABASE_URL = url;
process.env.NODE_ENV = 'test';
const { ensureTestSchema } = await import('../../tests/_test-schema');
await ensureTestSchema(url);
