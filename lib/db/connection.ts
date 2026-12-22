// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { Pool, type PoolClient } from 'pg';
import { createLogger } from '../logger.js';

// Simple LRU cache for parsed JSON objects to reduce allocation
const parseJsonCache = new Map<string, any>();
const MAX_PARSE_CACHE_SIZE = 1000;

const txLog = createLogger('db:connection');

const POOL_RESTART_CODES = new Set(['57P01', '57P02', '57P03']);

/**
 * Execute a function within a transaction
 * @param pool - PostgreSQL connection pool
 * @param fn - Async function that receives a client
 * @returns Result of fn
 */
export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    // ROLLBACK failing (e.g. connection already dropped) must never mask the
    // real error that triggered the rollback — log it separately and rethrow err.
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      txLog.error('withTransaction:rollback-failed', { rollbackError: (rollbackErr as Error)?.message, originalError: (err as Error)?.message });
    }
    throw err;
  } finally {
    client.release();
  }
}

// 40P01 deadlock detected, 40001 serialization failure: the database aborted this transaction only.
const RETRYABLE_TX_CODES = new Set<unknown>(['40P01', '40001']);

/** True when Postgres aborted the transaction for a deadlock or a serialization failure, so the same work can run again. */
export const isRetryableTxError = (error: unknown): boolean => RETRYABLE_TX_CODES.has((error as { code?: string } | null)?.code);

/**
 * withTransaction, retried when Postgres aborts it for a deadlock (40P01) or a serialization
 * failure (40001). fn must touch only the database, so a second run is safe. The last failure,
 * and any other error, is rethrown unchanged: a route maps it to 503 "Festie is busy. Try again."
 * Global lock order for every writer: festivals in id order, then artists in id order.
 */
export async function withTransactionRetry<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withTransaction(pool, fn);
    } catch (err) {
      if (attempt >= attempts || !isRetryableTxError(err)) throw err;
      txLog.warn('withTransactionRetry:retry', { code: (err as { code: string }).code, attempt });
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.floor(Math.random() * 30)));
    }
  }
}

export const isoOrNull = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

export function parseJsonObject(value: any, fallback: any = {}): any {
  if (!value) return fallback;

  // PostgreSQL JSONB returns JavaScript objects directly — no parsing needed
  if (typeof value === 'object') return value;

  // Check cache first (for string values)
  if (parseJsonCache.has(value)) {
    return parseJsonCache.get(value);
  }

  try {
    const parsed = JSON.parse(value);
    const result = parsed && typeof parsed === 'object' ? parsed : fallback;

    // Cache the parsed result
    parseJsonCache.set(value, result);
    if (parseJsonCache.size > MAX_PARSE_CACHE_SIZE) {
      // Remove oldest entry (LRU eviction)
      const oldestKey = parseJsonCache.keys().next().value;
      if (oldestKey !== undefined) parseJsonCache.delete(oldestKey);
    }

    return result;
  } catch {
    return fallback;
  }
}

export function serializeJson(value: unknown, fallback: unknown = {}): string {
  return JSON.stringify(value ?? fallback);
}

/**
 * Open PostgreSQL database connection pool
 * @param opts - Options {databaseUrl, log}
 * @returns {pool} PostgreSQL connection pool
 * @throws If pool cannot be created
 */
export function openPlannerDatabase({ databaseUrl, log = null, poolSize = 15, poolMin = 2 }: { databaseUrl: string; log?: { error?: (...args: unknown[]) => void; warn?: (...args: unknown[]) => void } | null; poolSize?: number; poolMin?: number }): { pool: Pool } {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: poolSize,
    min: poolMin,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 3000,
    statement_timeout: 30000,
  });

  // Optional error logging
  if (log?.error) {
    // Log only the fields that explain the failure: pg attaches the whole client
    // (connection parameters, backend key, buffers) to errors it emits here.
    pool.on('error', (err: Error & { code?: string }) => {
      // A PostgreSQL restart (57P01/02/03) kills every idle client at once; the pool replaces them itself.
      const level = err.code && POOL_RESTART_CODES.has(err.code) && log.warn ? 'warn' : 'error';
      log[level]?.('Unexpected error on idle client', { error: err.message, code: err.code });
    });
  }

  return { pool };
}
