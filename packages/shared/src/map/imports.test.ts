// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The page runs as one plain script in the phone's WebView and in a lazy chunk on the web.
const SRC = resolve(process.cwd(), 'src');
const IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'([^']+)'/gm;

/** Every file that the start file loads at run time, and every package. */
function reach(start: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    for (const [, name] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      if (!name!.startsWith('.')) {
        packages.add(name!);
        continue;
      }
      const base = resolve(dirname(file), name!);
      visit([`${base}.ts`, join(base, 'index.ts')].find((path) => existsSync(path))!);
    }
  };
  visit(start);
  return { files: [...files].map((f) => relative(SRC, f).replaceAll('\\', '/')), packages: [...packages] };
}

describe('the map page', () => {
  const { files, packages } = reach(join(SRC, 'map/mapPage.ts'));

  it('loads no package, no store, no hook and no barrel', () => {
    expect(files).toEqual(expect.arrayContaining(['map/mapGround.ts', 'map/marksCss.ts', 'utils/mapLayout.ts']));
    expect(packages).toEqual([]);
    expect(files.filter((f) => /^(stores|hooks|services|platform)\/|index\.ts$/.test(f))).toEqual([]);
  });

  it('never turns text into markup or code', () => {
    for (const f of files) {
      const code = readFileSync(join(SRC, f), 'utf8');
      expect(code, f).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|setHTML|document\.write|\beval\(|new Function/);
    }
  });

  it('is in no barrel, so no first load carries it', () => {
    const barrels = globSync('**/index.ts', { cwd: SRC });
    expect(barrels.length).toBeGreaterThan(5);
    for (const barrel of barrels) expect(readFileSync(join(SRC, barrel), 'utf8'), barrel).not.toMatch(/from '[^']*\/map\//);
  });
});
