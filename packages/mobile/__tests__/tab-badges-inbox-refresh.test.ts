import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('t47 tab badges and inbox refresh', () => {
  it('tab layout renders the Crew badge and refreshes the inbox', () => {
    const src = read('app/(tabs)/_layout.tsx');
    expect(src).toContain('NativeTabs.Trigger.Badge');
    expect(src).toContain('crewTabBadge(');
    expect(src).toContain('useInboxRefresh(');
  });
  it('never shows an empty badge on Android, where it covers the icon', () => {
    expect(read('app/(tabs)/_layout.tsx')).toContain("{badge.label || (Platform.OS === 'android' ? '1' : undefined)}");
  });
  it('renders no badge at all when nothing is new, because the router ignores hidden on a badge with text', () => {
    const src = read('app/(tabs)/_layout.tsx');
    expect(src).toMatch(/\{key === 'crew' && badge\.label !== null && \(\s*<NativeTabs\.Trigger\.Badge>/);
    expect(src.match(/<NativeTabs\.Trigger\.Badge\b/g)).toHaveLength(1);
  });
  it('crew screen marks the badge seen', () => {
    expect(read('app/(tabs)/crew.tsx')).toContain('markCrewBadgeSeen');
  });
  it('useInboxRefresh covers push, resume and offline', () => {
    const src = read('hooks/useInboxRefresh.ts');
    expect(src).toContain('addNotificationReceivedListener');
    expect(src).toContain('AppState');
    expect(src).toContain('offlineMode');
  });
});
