import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RETRY_ALL_LABEL, RETRY_LABEL } from '@festie/shared/constants/retryCopy';

const root = join(__dirname, '..');
// A string or JSX text that starts with "Retry" (not Retrying, Retry-After, onRetry).
const RETRY_LITERAL = /(['"`>]|·\s)Retry(?![A-Za-z-])/;

const sourceFiles = ['app', 'components'].flatMap((dir) =>
  (readdirSync(join(root, dir), { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .map((f) => join(dir, f).replaceAll('\\', '/')),
);

// shortcut: whole-line comment stripping only, a trailing // comment is still scanned; upgrade if it false-positives.
const codeLines = (src: string) => {
  let inBlock = false;
  return src.split('\n').filter((line) => {
    const t = line.trim();
    if (inBlock) {
      if (t.includes('*/')) inBlock = false;
      return false;
    }
    if (t.startsWith('/*')) {
      if (!t.includes('*/')) inBlock = true;
      return false;
    }
    return !t.startsWith('//') && !t.startsWith('*');
  });
};

describe('R6gaps-70: one retry label', () => {
  it('is Try again', () => {
    expect(RETRY_LABEL).toBe('Try again');
    expect(RETRY_ALL_LABEL).toBe('Try again for all');
  });
  it('scans the app and components trees', () => {
    expect(sourceFiles.length).toBeGreaterThan(50);
  });
  it('no source file has a literal Retry label', () => {
    const offenders = sourceFiles.flatMap((file) =>
      codeLines(readFileSync(join(root, file), 'utf8'))
        .filter((line) => RETRY_LITERAL.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });
});
