process.env.REDIS_ENABLED = 'false';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';
import zlib from 'node:zlib';
import express from 'express';

import { configureMiddleware } from '../lib/middleware.js';
import { sendError, ErrorCodes } from '../lib/response.js';
// @ts-expect-error plain .mjs build script has no type declarations
import { precompressDist } from '../scripts/precompress-dist.mjs';

const SOURCE = `console.log(${JSON.stringify('festie '.repeat(400))});`;
const SENTINEL = 'SENTINEL-FROM-BR-FILE';

let ROOT = '';
let WEB_DIST = '';
let server: http.Server;
let port = 0;

function writeBr(file: string, content: string) {
  fs.writeFileSync(`${file}.br`, zlib.brotliCompressSync(content));
}

before(async () => {
  ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'festie-precompressed-'));
  WEB_DIST = path.join(ROOT, 'web-dist');
  fs.mkdirSync(path.join(ROOT, 'uploads', 'basemaps'), { recursive: true });
  fs.mkdirSync(path.join(WEB_DIST, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(WEB_DIST, 'fonts'), { recursive: true });
  for (const name of [
    'assets/index-AbCd1234.js',
    'assets/plain-EfGh5678.js',
    'boot-guard.js',
    'favicon.svg',
    'fonts/a.woff2',
  ]) {
    fs.writeFileSync(path.join(WEB_DIST, name), SOURCE);
  }
  fs.writeFileSync(path.join(WEB_DIST, 'assets', 'index-AbCd1234.css'), 'a{color:red}'.repeat(200));
  writeBr(path.join(WEB_DIST, 'assets', 'index-AbCd1234.js'), SENTINEL);
  writeBr(path.join(WEB_DIST, 'assets', 'index-AbCd1234.css'), 'a{color:red}'.repeat(200));
  writeBr(path.join(WEB_DIST, 'boot-guard.js'), SENTINEL);

  const app = express();
  configureMiddleware(
    app as any,
    {
      express,
      config: {
        TRUST_PROXY: false,
        PUBLIC_ORIGIN: '',
        NODE_ENV: 'production',
        PUBLIC_DIR: ROOT,
        WEB_DIST,
        JSON_LIMIT: '1mb',
        API_VERSION: '1',
        REQUEST_TIMEOUT_MS: 10_000,
        MOBILE_ORIGINS: [],
        PROFILE_RATE_LIMIT_MAX: 100,
        OVERLAP_RATE_LIMIT_MAX: 100,
      },
      log: { info() {}, warn() {}, error() {}, debug() {} },
      state: {
        metrics: {
          totalRequests: 0,
          totalDuration: 0,
          requestCount: 0,
          totalErrors: 0,
          statusCodes: {},
          endpointLatency: {},
        },
        timers: [],
      },
      contentSecurityPolicy: "default-src 'self'",
      enforceAllowedOrigin: (_req: any, _res: any, next: any) => next(),
      avatarDirPath: () => path.join(ROOT, 'uploads', 'avatars'),
      isAllowedOrigin: () => false,
      setNoStore: () => {},
      getRequestIp: (req: any) => req.ip || '127.0.0.1',
      rateLimit: () => (_req: any, _res: any, next: any) => next(),
      authRateLimit: (_req: any, _res: any, next: any) => next(),
      loginIpRateLimit: (_req: any, _res: any, next: any) => next(),
      sendError,
      ErrorCodes,
      generateOpenAPISpec: () => ({}),
      stores: { auditLog: { insert: async () => {} } },
    } as any,
  );
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

after(() => {
  server.close();
  fs.rmSync(ROOT, { recursive: true, force: true });
});

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function get(urlPath: string, headers: Record<string, string>): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: urlPath, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
        );
      })
      .on('error', reject);
  });
}

/** The response body as text, after undoing whatever Content-Encoding the server chose. */
function decoded(res: RawResponse): string {
  const encoding = res.headers['content-encoding'];
  if (encoding === 'br') return zlib.brotliDecompressSync(res.body).toString();
  if (encoding === 'gzip') return zlib.gunzipSync(res.body).toString();
  return res.body.toString();
}

describe('precompressed hashed assets', () => {
  it('serves the .br file with its encoding, type and immutable caching when the client accepts br', async () => {
    const res = await get('/assets/index-AbCd1234.js', { 'Accept-Encoding': 'br, gzip' });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'br');
    assert.match(String(res.headers['vary']), /Accept-Encoding/i);
    assert.equal(res.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.match(String(res.headers['cache-control']), /max-age=31536000, immutable/);
    assert.equal(decoded(res), SENTINEL);
  });

  it('keeps the query string and the css content type', async () => {
    const res = await get('/assets/index-AbCd1234.css?v=1', { 'Accept-Encoding': 'br' });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'br');
    assert.equal(res.headers['content-type'], 'text/css; charset=utf-8');
    assert.equal(decoded(res), 'a{color:red}'.repeat(200));
  });

  it('falls back to gzip when the client does not accept br', async () => {
    const res = await get('/assets/index-AbCd1234.js', { 'Accept-Encoding': 'gzip' });
    assert.equal(res.headers['content-encoding'], 'gzip');
    assert.equal(decoded(res), SOURCE);
  });

  it('serves identity when the client sends no Accept-Encoding', async () => {
    const res = await get('/assets/index-AbCd1234.js', {});
    assert.equal(res.headers['content-encoding'], undefined);
    assert.equal(decoded(res), SOURCE);
  });

  it('honours br;q=0', async () => {
    const res = await get('/assets/index-AbCd1234.js', { 'Accept-Encoding': 'br;q=0, gzip' });
    assert.equal(res.headers['content-encoding'], 'gzip');
    assert.equal(decoded(res), SOURCE);
  });

  it('serves the plain file when no .br exists', async () => {
    const res = await get('/assets/plain-EfGh5678.js', { 'Accept-Encoding': 'br' });
    assert.equal(res.status, 200);
    assert.equal(decoded(res), SOURCE);
  });

  it('never serves a .br for a range request', async () => {
    const res = await get('/assets/index-AbCd1234.js', { 'Accept-Encoding': 'br', Range: 'bytes=0-9' });
    assert.equal(res.status, 206);
    assert.equal(res.body.toString(), SOURCE.slice(0, 10));
  });

  it('never serves a .br for a non-hashed root file', async () => {
    const res = await get('/boot-guard.js', { 'Accept-Encoding': 'br' });
    assert.equal(res.status, 200);
    assert.equal(decoded(res), SOURCE);
  });
});

describe('dist cache lifetimes', () => {
  it('gives non-hashed root files a short revalidated TTL', async () => {
    for (const name of ['/boot-guard.js', '/favicon.svg']) {
      const res = await get(name, {});
      assert.equal(res.headers['cache-control'], 'public, max-age=300, must-revalidate', name);
    }
  });

  it('keeps the 7 day TTL for files in dist subfolders', async () => {
    const res = await get('/fonts/a.woff2', {});
    assert.equal(res.headers['cache-control'], 'public, max-age=604800');
  });
});

describe('precompressDist', () => {
  it('writes a smaller .br beside each hashed js and css file of at least 1 KiB', async () => {
    const dist = fs.mkdtempSync(path.join(ROOT, 'pre-'));
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'assets', 'big-AbCd1234.js'), SOURCE);
    fs.writeFileSync(path.join(dist, 'assets', 'big-AbCd1234.css'), 'a{color:red}'.repeat(200));
    fs.writeFileSync(path.join(dist, 'assets', 'tiny-AbCd1234.js'), 'x=1');
    fs.writeFileSync(path.join(dist, 'assets', 'big-AbCd1234.js.map'), SOURCE);
    fs.writeFileSync(path.join(dist, 'boot-guard.js'), SOURCE);

    const written = await precompressDist(dist);

    assert.equal(written.length, 2);
    const packed = fs.readFileSync(path.join(dist, 'assets', 'big-AbCd1234.js.br'));
    assert.ok(packed.length < SOURCE.length);
    assert.equal(zlib.brotliDecompressSync(packed).toString(), SOURCE);
    assert.ok(fs.existsSync(path.join(dist, 'assets', 'big-AbCd1234.css.br')));
    assert.ok(!fs.existsSync(path.join(dist, 'assets', 'tiny-AbCd1234.js.br')));
    assert.ok(!fs.existsSync(path.join(dist, 'assets', 'big-AbCd1234.js.map.br')));
    assert.ok(!fs.existsSync(path.join(dist, 'boot-guard.js.br')));
  });
});
