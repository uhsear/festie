import { config } from 'zod/v4/core';

/**
 * Web-only side-effect module: import it before anything that builds a zod schema. Zod's JIT
 * fast path probes `new Function('')` when an object schema is built. The web CSP forbids eval,
 * so that probe fires a script-src violation on every page load even though zod catches it.
 *
 * Imports `config` from the core entry, not the classic `z`: the setting lives on `globalThis`,
 * so it still reaches every schema, and the classic builders stay out of the first-paint chunks.
 */
config({ jitless: true });
