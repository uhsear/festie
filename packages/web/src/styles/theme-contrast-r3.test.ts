import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');

describe('theme contrast guards (design sweep r3)', () => {
  it('UpdatePrompt never pairs bg-accent-aqua with text-text-on-accent (white on aqua in Stage)', () => {
    const src = read('src/components/features/UpdatePrompt.tsx');
    expect(src).toContain('bg-accent-aqua');
    expect(src).not.toContain('text-text-on-accent');
    expect(src).toContain('text-[var(--text-on-light-accent)]');
  });

  it('print block forces dark-on-white text tokens', () => {
    const css = read('src/styles/pages.css');
    const print = css.slice(css.indexOf('@media print'));
    expect(print).toMatch(/--color-text-primary:\s*black !important/);
    expect(print).toMatch(/--color-bg-card:\s*white !important/);
  });

  it('theme cards use the 3:1 input border when unselected', () => {
    expect(read('src/components/account/ThemeSection.tsx')).toContain(": 'border-border-input'");
  });
});
