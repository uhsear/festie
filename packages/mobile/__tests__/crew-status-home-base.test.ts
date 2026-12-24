import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('t26 mobile status and Home Base source guards', () => {
  it('CrewStatus uses presets, expiry and auto-arrive', () => {
    const src = read('components/CrewStatus.tsx');
    expect(src).toContain('useAutoArrive(');
    expect(src).toContain('isStatusFresh(');
    expect(src).toContain('CREW_STATUS_PRESETS');
    expect(src).not.toContain('STATUS_OPTIONS');
  });
  it('CrewHomeBase can remove Home Base', () => {
    const src = read('components/CrewHomeBase.tsx');
    expect(src).toContain('Remove Home Base');
    expect(src).toContain('location: null, time: null');
  });
  it('CrewHomeBase offers a real button, not a dashed card, when nothing is set', () => {
    const src = read('components/CrewHomeBase.tsx');
    // The album row's look, so it does not read as switched off, and Add meeting point above it still leads.
    expect(src).toMatch(
      /if \(!hasHomeBase\) \{[^<]*(?:<>\s*)?<AppPressable\s+style=\{styles\.addRow\}[^<]*accessibilityRole="button"\s+accessibilityLabel=\{COPY\.homeBase\.set\}/,
    );
    const look = (file: string, style: string) => {
      const body = read(file).match(new RegExp(` ${style}: \\{([^}]*)\\}`))![1]!;
      return ['minHeight', 'borderColor', 'backgroundColor', 'gap'].map((key) => body.match(new RegExp(`${key}: ([^,]+),`))![1]);
    };
    expect(look('components/CrewHomeBase.tsx', 'addRow')).toEqual(look('components/CrewPhotoLink.tsx', 'card'));
    expect(src).not.toContain('dashed');
  });
  it('names the status button by its visible text, so Voice Control finds it', () => {
    const src = read('components/CrewStatus.tsx');
    expect(src).toContain("{mine ? 'Update mine' : 'Share status'}");
    expect(src).not.toContain('Share your status');
  });
});
