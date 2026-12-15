import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');

describe('theme contrast guards (design sweep r3)', () => {
  it('UpdatePrompt never pairs bg-accent-aqua with text-text-on-accent (white on aqua in Stage)', () => {
    const src = read('src/components/features/UpdatePrompt.tsx');
    expect(src).not.toContain('text-text-on-accent');
    // The reload CTA is the shared primary Button, which owns the aqua + dark-label pairing.
    expect(src).toContain('<Button');
    const button = read('src/components/ui/Button.tsx');
    expect(button).toContain("'bg-accent-aqua text-[var(--text-on-light-accent)]");
  });

  it('no web tsx pairs bg-accent-aqua with text-text-on-accent', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [],
      );
    const bad = walk(resolve(process.cwd(), 'src')).filter((f) => {
      const src = readFileSync(f, 'utf8');
      return /(?:hover:)?bg-accent-aqua[^"'`]*text-text-on-accent|text-text-on-accent[^"'`]*(?:hover:)?bg-accent-aqua/.test(src);
    });
    expect(bad).toEqual([]);
  });

  it('theme-init sets the iOS status-bar meta for Daylight', () => {
    const js = read('public/theme-init.js');
    expect(js).toContain('apple-mobile-web-app-status-bar-style');
    expect(js).toContain("daylight ? 'default' : 'black-translucent'");
  });

  it('select chevron has a Daylight stroke matching the muted token', () => {
    expect(read('src/styles/base.css')).toMatch(/data-theme='daylight'\] select[^}]*%2345455c/);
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
