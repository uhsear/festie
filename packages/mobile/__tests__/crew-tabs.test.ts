import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('crew tabs share keys with @festie/shared', () => {
  it('CrewTabBar renders CREW_TABS', () => {
    expect(read('components/CrewTabBar.tsx')).toContain('CREW_TABS');
  });

  it('crew.tsx parses the tab param and does not repeat the Map tab', () => {
    const src = read('app/(tabs)/crew.tsx');
    expect(src).toContain('parseCrewTab(');
    expect(src).not.toContain('crew-action-map');
    expect(src).not.toContain('crew-action-find');
    expect(src).not.toContain("'/find'");
  });

  it('Find shows SOS, then the status block, then meeting points', () => {
    const src = read('components/crew/CrewFindTab.tsx');
    const status = src.indexOf('<CrewStatus');
    expect(src).toContain('<CrewSos');
    expect(status).toBeGreaterThan(src.indexOf('<CrewSos'));
    expect(status).toBeLessThan(src.indexOf('<CrewMeetingPoints'));
  });
});
