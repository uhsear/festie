import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = __dirname;
// A transition list that names `scale`: without it the press eases nowhere and the release snaps back in one frame.
const EASES_SCALE = /transition-\[[^\]]*\bscale\b[^\]]*\]/;

const sourceFiles = (readdirSync(root, { recursive: true }) as string[])
  .filter((f) => /\.tsx$/.test(f) && !/\.(test|stories)\./.test(f))
  .map((f) => f.replaceAll('\\', '/'));

/** The class expression around `at`: the enclosing cn(...) call, else the line. */
const classExpression = (src: string, at: number) => {
  for (let open = src.lastIndexOf('cn(', at); open >= 0; open = src.lastIndexOf('cn(', open - 1)) {
    let depth = 0;
    for (let i = open + 2; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')' && --depth === 0) {
        if (i > at) return src.slice(open, i);
        break;
      }
    }
  }
  return src.slice(src.lastIndexOf('\n', at) + 1, src.indexOf('\n', at));
};

describe('press-scale comes with a scale transition', () => {
  it('every press-scale element eases its scale', () => {
    let seen = 0;
    const offenders = sourceFiles.flatMap((file) => {
      const src = readFileSync(join(root, file), 'utf8');
      return [...src.matchAll(/\bpress-scale\b/g)].flatMap((m) => {
        seen++;
        const line = src.slice(0, m.index).split('\n').length;
        return EASES_SCALE.test(classExpression(src, m.index)) ? [] : [`${file}:${line}`];
      });
    });
    expect(seen).toBeGreaterThan(20);
    expect(offenders).toEqual([]);
  });
});
