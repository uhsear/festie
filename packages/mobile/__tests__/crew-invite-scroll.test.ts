import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const src = read('app/(tabs)/crew.tsx');
const findTab = read('components/crew/CrewFindTab.tsx');

describe('crew invite card scrolls with the tab body', () => {
  it('is not pinned in the crew chrome', () => {
    const chrome = src.slice(
      src.indexOf('<View style={[styles.crewChrome, tabletInset]}>'),
      src.indexOf('<CrewTabBar'),
    );
    expect(chrome).not.toContain('inviteCard');
  });

  it('renders once on Find only, not on Plan, Money or Members next to the invite bar', () => {
    expect(findTab.match(/\{inviteCard\}/g)?.length).toBe(1);
    for (const name of ['Plan', 'Money', 'Members']) expect(read(`components/crew/Crew${name}Tab.tsx`)).not.toContain('inviteCard');
    expect(src.match(/inviteCard=\{inviteCard\}/g)?.length).toBe(1);
    expect(read('components/crew/CrewMembersTab.tsx')).not.toContain('inviteCard');
  });

  it('sits after SOS on Find so SOS stays visible without scrolling', () => {
    const sos = findTab.indexOf('<CrewSos');
    const card = findTab.indexOf('{inviteCard}');
    expect(sos).toBeGreaterThan(-1);
    expect(card).toBeGreaterThan(sos);
    expect(card).toBeLessThan(findTab.indexOf('<CrewCheckIn'));
  });

  it('keeps the iOS tab bar inset', () => {
    expect(src).toContain('const tabBarInset = useTabBarInset();');
    expect(src).toContain('[styles.flex1, { marginBottom: tabBarInset }]');
    expect(src).toContain('bottomInset={tabBarInset}');
  });
});
