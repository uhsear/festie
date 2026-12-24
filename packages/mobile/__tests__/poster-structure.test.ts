import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POSTER } from '@festie/shared/tokens';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/**
 * Web (html-to-image) and mobile (view-shot) rasterise differently, so this compares structure:
 * both frames and both card posters place their boxes from the same POSTER.layout numbers, so a
 * box can differ by at most the 4 percent of poster width the plan allows (it differs by 0).
 */
const PAIRS = [
  ['wrap frame', 'web/src/components/wrap/PosterFrame.tsx', 'mobile/components/wrap/PosterFrame.tsx'],
  ['dominant', 'web/src/components/wrap/PosterDominant.tsx', 'mobile/components/wrap/PosterDominant.tsx'],
  ['wrap card', 'web/src/components/wrap/WrapCardPoster.tsx', 'mobile/components/wrap/WrapCardPoster.tsx'],
] as const;

describe('web and mobile posters share one structure', () => {
  for (const [name, web, mobile] of PAIRS) {
    it(`${name}: both read POSTER and use weight ${POSTER.weight}, no 800 or 900`, () => {
      for (const src of [read(web), read(mobile)]) {
        expect(src).toContain('POSTER');
        expect(src).not.toMatch(/fontWeight:\s*['"]?[89]00/);
        expect(src).not.toMatch(/posterFont\((800|900)/);
        expect(src).not.toMatch(/radial-?gradient|RadialGradient/i);
      }
    });
  }

  it('frames both draw one flag in the festival colour, the lockup and the layout y positions', () => {
    for (const src of [read(PAIRS[0][1]), read(PAIRS[0][2])]) {
      expect(src).toContain('posterBand(festivalName)');
      expect(src).toMatch(/const CLOTH_PATH = clothPath\((POSTER\.)?cloth\);/);
      expect(src).toContain('fill={colour} d={CLOTH_PATH}');
      expect(src).toContain('height={cloth.y + cloth.foot}');
      expect(src).toMatch(/<PosterLockup height=\{(layout|L)\.markSize\} \/>/);
      for (const key of ['kickerTop', 'bodyTop', 'bodyWidth', 'footerBottom', 'festivalChars']) expect(src).toContain(key);
    }
    for (const src of [read(PAIRS[1][1]), read(PAIRS[1][2])]) {
      for (const key of ['dominantTop', 'dominantHeight', 'labelTop', 'titleWidth']) expect(src).toContain(key);
    }
  });

  it('frames both cut a long handle and keep the dates whole', () => {
    const [web, mobile] = [read(PAIRS[0][1]), read(PAIRS[0][2])];
    for (const src of [web, mobile]) expect(src).toContain('byline.slice(handle?.length ?? 0)');
    expect(web).toContain('<span style={{ minWidth: 0, ...oneLine }}>{handle}</span>');
    expect(mobile).toMatch(/style=\{\[s\.byline, s\.handle\]\} numberOfLines=\{1\}>\{handle\}/);
    expect(mobile).toContain('handle: { flexShrink: 1 }');
    for (const app of ['web/src/routes/wrap.tsx', 'mobile/app/wrap.tsx']) expect(read(app)).toContain('handle={handle}');
  });

  it('the mobile frame puts the dates under a handle that leaves no room for them', () => {
    const mobile = read(PAIRS[0][2]);
    expect(mobile).toMatch(/bylineRow: \{[^}]*flexWrap: 'wrap'/);
    expect(mobile).toContain('if (e.nativeEvent.layout.y > 0) setStackedByline(byline);');
    expect(mobile).toContain("ownLine: { width: '100%' }");
    expect(mobile).toContain('style={[s.byline, stacked && s.ownLine]}');
    expect(mobile).toContain("byline.slice(handle?.length ?? 0).replace(stacked ? /^ · / : '', '')");
    // The second byline line needs room, so the name takes the small size (the height is checked in poster.test.ts).
    expect(mobile).toContain('posterLine(stacked || festivalName.length > L.festivalChars ? F.longFestival : F.festival)');
  });

  it('memory cards both give the act and stage two lines', () => {
    expect(read(PAIRS[2][1])).toMatch(/clampLines\(2\) \}\}>\{card\.quote\.by\}/);
    expect(read(PAIRS[2][2])).toMatch(/numberOfLines=\{2\}>\{card\.quote\.by\}/);
  });

  it('card posters cap rows at layout.maxRows and size the dominant object from POSTER.dominantSize', () => {
    for (const src of [read(PAIRS[2][1]), read(PAIRS[2][2])]) expect(src).toMatch(/slice\(0, (L|layout)\.maxRows\)/);
    for (const src of [read(PAIRS[1][1]), read(PAIRS[1][2])]) expect(src).toContain('POSTER.dominantSize');
  });

  it('both lock-screen posters draw the model band and no radial glow', () => {
    for (const p of ['web/src/components/features/LockscreenPoster.tsx', 'mobile/components/LockscreenPoster.tsx']) {
      const src = read(p);
      expect(src).toContain('bg.band');
      expect(src).not.toMatch(/radial-?gradient|glow/i);
    }
  });

  it('both lock-screen posters draw the shared flag and the pick marks of the app, never font characters', () => {
    for (const p of ['web/src/components/features/LockscreenPoster.tsx', 'mobile/components/LockscreenPoster.tsx']) {
      const src = read(p);
      expect(src).toContain('fill={flag.color} d={flag.path}');
      for (const key of ['row', 'time', 'corner', 'legend']) expect(src).toContain(`LOCKSCREEN_MARK_U.${key}`);
      expect(src).toContain('festieIconParts(LOCKSCREEN_MARK_ICON[icon])');
      expect(src).toContain('PRIORITY_SYMBOLS');
      expect(src).not.toMatch(/[★●○]/);
      expect(src).not.toMatch(/gradient|blur/i);
    }
  });

  it('both schedule posters draw the shared layout: one cloth, whole act names and the footer lockup', () => {
    for (const p of ['web/src/components/features/ScheduleImagePoster.tsx', 'mobile/components/ScheduleImagePoster.tsx']) {
      const src = read(p);
      expect(src).toContain('schedulePosterLayout(model, format)');
      expect(src).toContain('fill={p.cloth.color} d={p.cloth.path}');
      expect(src).toContain('{row.name}');
      expect(src).toContain('<PosterLockup height={p.footer.nameHeight} palette={p.palette} />');
      expect(src).not.toMatch(/radial-?gradient/i);
    }
  });

  it('both posters draw the lockup from the shared path data, with no image asset and no font', () => {
    for (const p of ['web/src/components/wrap/PosterLockup.tsx', 'mobile/components/wrap/PosterLockup.tsx']) {
      const src = read(p);
      expect(src).toContain('festieNameArt(colors)');
      expect(src).not.toMatch(/require\(|<Image|<img|fontFamily/);
    }
  });

  it('both frames place the lockup in the footer box, from the same left edge and bottom', () => {
    for (const src of [read(PAIRS[0][1]), read(PAIRS[0][2])]) {
      expect(src).toMatch(/left: (layout|L)\.left, bottom: (layout|L)\.footerBottom/);
      expect(src.indexOf('<PosterLockup')).toBeGreaterThan(src.indexOf('{children}'));
    }
  });
});
