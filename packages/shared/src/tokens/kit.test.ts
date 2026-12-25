import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buttonSize, iconButton } from './buttons.js';
import { typeRoles } from './typography.js';

const packages = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file: string) => readFileSync(resolve(packages, file), 'utf8');
const web = read('web/src/components/ui/Button.tsx');
const webIcon = read('web/src/components/ui/IconButton.tsx');
const phone = read('mobile/components/Button.tsx');
const phoneIcon = read('mobile/components/IconButton.tsx');

// One Tailwind step is 4 px.
const step = (px: number) => String(px / 4);
/** The body of a style in a mobile StyleSheet. */
const style = (src: string, name: string) => src.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? '';

describe('web and phone draw one button table', () => {
  it('has the numbers of the kit', () => {
    expect(buttonSize).toEqual({
      md: { height: 44, side: 16, text: 14, icon: 16 },
      lg: { height: 52, side: 18, text: 16, icon: 20 },
    });
    expect(iconButton).toEqual({ size: 44, floating: 48, icon: 20 });
  });

  it('web md', () => {
    const { height, side, icon } = buttonSize.md;
    // text-sm is 14 px.
    expect(web).toContain(`['min-h-${step(height)} px-${step(side)} max-[360px]:px-3 py-1.5 text-sm [&_svg]:size-${step(icon)}'`);
  });

  it('web lg', () => {
    const { height, side, text, icon } = buttonSize.lg;
    expect(web).toContain(
      `['min-h-[${height / 16}rem] px-${step(side)} py-2 text-[length:min(${text / 16}rem,${text * 1.3}px)] [&_svg]:size-${step(icon)}'`,
    );
  });

  it('phone md and lg read the shared table', () => {
    expect(style(phone, 'base')).toContain('minHeight: buttonSize.md.height');
    expect(style(phone, 'base')).toContain('paddingHorizontal: buttonSize.md.side');
    expect(style(phone, 'sizeLg')).toContain('minHeight: buttonSize.lg.height');
    expect(style(phone, 'sizeLg')).toContain('paddingHorizontal: buttonSize.lg.side');
    expect(phone).toContain("buttonSize[size === 'lg' ? 'lg' : 'md'].icon");
    // md words are the label role and lg words are the body role.
    expect(phone).toContain("...typeStyle('label', 600");
    expect(phone).toContain("labelLg: typeStyle('body', 600)");
    expect([typeRoles.label.size, typeRoles.body.size]).toEqual([buttonSize.md.text, buttonSize.lg.text]);
    expect(phone).toContain('LARGE_WORDS_CAP = 1.3');
    // The narrow phone keeps the height and takes the 12 px sides of the web.
    expect(style(phone, 'sizeSm')).toContain(`minHeight: ${buttonSize.md.height}`);
  });

  it('sets the words in 600, and in 700 on a filled button', () => {
    expect(web).toMatch(/rounded-full border border-transparent font-semibold/);
    expect(web.match(/font-bold/g)).toHaveLength(2);
    expect(web).toMatch(/bg-accent-aqua [^']*font-bold/);
    expect(web).toMatch(/bg-accent-coral-strong [^']*font-bold/);
    expect(phone).toContain("filled = !on && (variant === 'primary' || variant === 'danger')");
    expect(phone).toContain("labelFilled: typeStyle('label', 700");
    expect(phone).toContain("labelLgFilled: typeStyle('body', 700)");
  });

  it('draws the quiet ground and its old names the same', () => {
    expect(web).toContain("const quiet = 'bg-[var(--color-overlay-5)]");
    expect(style(phone, 'quiet')).toContain('t.colors.overlay[5]');
    for (const old of ['ghost', 'utility']) {
      expect(web).toContain(`${old}: quiet,`);
      expect(phone).toContain(`${old}: (s) => s.quiet,`);
    }
  });

  it('draws one round icon button', () => {
    expect(webIcon).toContain(`min-h-${step(iconButton.size)} min-w-${step(iconButton.size)} rounded-full [&_svg]:size-${step(iconButton.icon)}`);
    const ground = web.match(/const floatingGround =\s*'([^']+)'/)?.[1];
    expect(webIcon).toContain(`'min-h-${step(iconButton.floating)} min-w-${step(iconButton.floating)} border ${ground}'`);
    expect(style(phoneIcon, 'base')).toMatch(/width: iconButton\.size[\s\S]*height: iconButton\.size[\s\S]*borderRadius: t\.radii\.pill/);
    expect(style(phoneIcon, 'floating')).toMatch(/width: iconButton\.floating[\s\S]*height: iconButton\.floating/);
    expect(phoneIcon).toContain('sign(iconButton.icon, color)');
  });
});
