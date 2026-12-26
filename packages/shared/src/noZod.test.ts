import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

describe('zod in the apps', () => {
  // zod costs the website about 8 KB, and its eval probe breaks the web CSP. Only tests and the server use it.
  it('is imported by no file that ships in an app', () => {
    const roots = [__dirname, path.resolve(__dirname, '../../web/src'), path.resolve(__dirname, '../../mobile')];
    const zodImporters: string[] = [];
    let scanned = 0;
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          scanned += 1;
          if (/(?:from|import|import\(|require\()\s*['"]zod(?:\/[^'"]*)?['"]/.test(readFileSync(full, 'utf8'))) {
            zodImporters.push(path.relative(path.resolve(__dirname, '../..'), full));
          }
        }
      }
    };
    roots.forEach(walk);
    expect(scanned).toBeGreaterThan(500);
    expect(zodImporters).toEqual([]);
  });
});
