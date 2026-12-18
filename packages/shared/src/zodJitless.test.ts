import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import './zodJitless';

describe('zodJitless', () => {
  it('sets zod to jitless so object schemas never probe eval', () => {
    expect(z.config().jitless).toBe(true);
    expect(z.object({ a: z.string() }).parse({ a: 'x' })).toEqual({ a: 'x' });
  });

  // Only the modules that build zod schemas need zodJitless, so it loads with them and zod stays off first paint.
  // Any file that imports zod must import zodJitless first: the web CSP forbids the eval probe zod would run.
  it('is imported before zod in every file that imports zod', () => {
    const roots = [__dirname, path.resolve(__dirname, '../../web/src'), path.resolve(__dirname, '../../mobile')];
    const zodImporters: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && entry.name !== 'zodJitless.ts') {
          const source = readFileSync(full, 'utf8');
          const zodAt = source.search(/from ['"]zod(\/[^'"]*)?['"]/);
          if (zodAt < 0) continue;
          const jitlessAt = source.search(/^import ['"][./]*\/?zodJitless['"];?$/m);
          if (jitlessAt < 0 || jitlessAt > zodAt) zodImporters.push(path.relative(path.resolve(__dirname, '../..'), full));
        }
      }
    };
    roots.forEach(walk);
    expect(zodImporters).toEqual([]);
  });
});
