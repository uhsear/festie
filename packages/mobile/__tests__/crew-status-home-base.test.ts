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
    // Ghost, so Add meeting point above it is the one button that leads.
    expect(src).toContain('<Button variant="ghost" icon="add" label={COPY.homeBase.set}');
    expect(src).not.toContain('dashed');
  });
  it('names the status button by its visible text, so Voice Control finds it', () => {
    const src = read('components/CrewStatus.tsx');
    expect(src).toContain("{mine ? 'Update mine' : 'Share status'}");
    expect(src).not.toContain('Share your status');
  });
});
