// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Side-effect module: raises the libuv threadpool from 4 to 8 threads unless the operator set
 * UV_THREADPOOL_SIZE. libuv reads the variable when the pool first starts, so this must be the first
 * import of lib/instrument.ts, the preload that runs before any module that can queue pool work.
 * scrypt, gzip, fs and DNS share the pool; four threads let a burst of logins (one scrypt each, 16 MiB)
 * queue every gzip behind them. Each extra thread adds at most 16 MiB while a scrypt runs.
 * Works on Linux, where production runs. On Windows (Node 22) the pool has already started, so set the variable
 * in the shell there.
 */
process.env.UV_THREADPOOL_SIZE ??= '8';
