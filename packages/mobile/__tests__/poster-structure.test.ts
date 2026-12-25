import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POSTER } from '@festie/shared/tokens';
import { posterBand } from '@festie/shared/utils/festivalTint';
import { POSTER_FACES } from '@festie/shared/utils/posterType';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/**
 * Web (html-to-image) and mobile (view-shot) rasterise differently, so this compares structure: both apps draw the
 * model of @festie/shared/utils/sharePoster and decide no place, size or colour of their own.
 * poster-frame.test.ts and the web PosterFrame.test.tsx compare every drawn box with that model.
 */
const FRAMES = ['web/src/components/wrap/PosterFrame.tsx', 'mobile/components/wrap/PosterFrame.tsx'] as const;
const POSTERS = [
  ['wrap card', 'web/src/components/wrap/WrapCardPoster.tsx', 'mobile/components/wrap/WrapCardPoster.tsx', 'wrapCardPoster({ card, festivalName, byline, handle })'],
  ['crew wrap', 'web/src/components/features/CrewWrapPoster.tsx', 'mobile/components/CrewWrapPoster.tsx', 'crewWrapPoster({ crewName, festivalName, wrap, showMoney, byline })'],
  ['QR poster', 'web/src/components/manage/FestivalLinkPoster.tsx', 'mobile/components/manage/FestivalLinkPoster.tsx', 'qrPosterLayout(name, link, dates)'],
] as const;

describe('web and mobile posters share one structure', () => {
  for (const [name, web, mobile, model] of POSTERS) {
    it(`${name}: both draw the shared model in the frame, with no text, colour or font of their own`, () => {
      for (const src of [read(web), read(mobile)]) {
        expect(src).toContain(model);
        expect(src).toMatch(/<PosterFrame model=\{(model|p)\}/);
        expect(src).not.toMatch(/<Text|<span|<p>|font(Family|Size|Weight)|#[0-9a-f]{3,8}\b/i);
      }
    });
  }

  it(`share pictures use no weight above ${POSTER.weight} and no gradient, glow or blur`, () => {
    for (const face of Object.values(POSTER_FACES)) expect(face.weight).toBeLessThanOrEqual(POSTER.weight);
    for (const p of [...FRAMES, ...POSTERS.flatMap(([, web, mobile]) => [web, mobile]), 'shared/src/utils/sharePoster.ts', 'shared/src/utils/qrPoster.ts']) {
      const src = read(p);
      expect(src).not.toMatch(/fontWeight:\s*['"]?[89]00/);
      expect(src).not.toMatch(/posterFont\((800|900)/);
      expect(src).not.toMatch(/gradient|glow|blur|shadow/i);
    }
  });

  it('both frames draw every part of the model, the lockup last under the children', () => {
    for (const src of FRAMES.map(read)) {
      for (const part of ['model.paths.map(', 'model.icons.map(', 'model.texts.map(', 'model.ground']) expect(src).toContain(part);
      expect(src).toContain('<PosterLockup height={logo.height * u} oneInk />');
      expect(src.indexOf('{children}')).toBeGreaterThan(src.indexOf('<PosterLockup'));
    }
  });

  it('every picture is one flag in the festival colour', () => {
    for (const festival of ['Coachella', 'Tomorrowland', 'EDC Orlando 2027']) {
      const { colour } = posterBand(festival);
      const card = wrapCardPoster({ card: { kind: 'plan', kicker: '', headline: 'Nala' }, festivalName: festival });
      for (const model of [card, qrPosterLayout(festival, 'https://festie.us/f/x')]) expect(model.paths[0]!.fill).toBe(colour);
    }
  });

  it('both cut a long handle and keep the dates whole', () => {
    const handle = `@${'w'.repeat(40)}`;
    const model = wrapCardPoster({ card: { kind: 'plan', kicker: '', headline: 'Nala' }, festivalName: 'Coachella', handle, byline: `${handle} · Aug 30 – Sep 2, 2027` });
    const texts = model.texts.map((t) => t.t);
    expect(texts[0]).toMatch(/^@w+…’s festival$/);
    expect(texts[1]).toBe('Coachella · Aug 30 – Sep 2, 2027');
    for (const app of ['web/src/routes/wrap.tsx', 'mobile/app/wrap.tsx']) expect(read(app)).toContain('handle={handle}');
  });

  it('the dates get their own line under a festival name that leaves no room for them', () => {
    const festivalName = 'The Annual Moonlit Orchard Music & Arts Festival of Central Florida 2027';
    const texts = wrapCardPoster({ card: { kind: 'plan', kicker: '', headline: 'Nala' }, festivalName, byline: 'Aug 30 – Sep 2, 2027' }).texts.map((t) => t.t);
    expect(texts.slice(1, 3).join(' ')).toBe(festivalName);
    expect(texts[3]).toBe('Aug 30 – Sep 2, 2027');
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
});
