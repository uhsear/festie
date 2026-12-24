import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const members = read('components/crew/CrewMembersTab.tsx');
const lock = read('components/CrewLockRow.tsx');
const header = members.slice(members.indexOf('ListHeaderComponent'), members.indexOf('ListEmptyComponent'));
const empty = members.slice(members.indexOf('ListEmptyComponent'), members.indexOf('ListFooterComponent'));
const footer = members.slice(members.indexOf('ListFooterComponent'));

describe('crew Members tab on an ended festival', () => {
  it('gates the invite bar, Your days and the empty-state invite on readOnly', () => {
    expect(footer).toContain('{!readOnly && crew.inviteCode ? (');
    expect(footer).toContain('{!readOnly && crewFestival ? (');
    expect(empty).toContain("message={readOnly ? undefined : 'Share your invite code to bring friends in.'}");
    expect(empty).toMatch(/action=\{\s*!readOnly && crew\.inviteCode && !inviteExpired\s*\?/);
  });

  it('lists members first, then Your days, then the invite card', () => {
    expect(header).not.toContain('<CrewMyDays');
    expect(header).not.toContain('crew.inviteCode');
    expect(footer.indexOf('<CrewMyDays')).toBeGreaterThan(-1);
    expect(footer.indexOf('<CrewMyDays')).toBeLessThan(footer.indexOf('>Invite and setup</SectionLabel>'));
    expect(footer.indexOf('>Invite and setup</SectionLabel>')).toBeLessThan(footer.indexOf('>Manage</SectionLabel>'));
  });

  it('pairs the members, then Your days and the invite beside Manage, on a wide screen', () => {
    expect(members).toMatch(/chunkCells\([\s\S]{0,120}paneWidth \? 2 : 1,/);
    expect(members).toContain('paneWidth ? { width: paneWidth } : null');
    expect(footer).toContain('days={festivalDays} columnWidth={paneWidth} />');
    const right = footer.indexOf('right={');
    expect(right).toBeGreaterThan(footer.indexOf('>Invite and setup</SectionLabel>'));
    expect(right).toBeLessThan(footer.indexOf('>Manage</SectionLabel>'));
  });

  it('puts the new-crew row first when read-only, else under Manage', () => {
    expect(header).toContain('{readOnly ? newCrewRow : null}');
    expect(header.indexOf('{staleNote}')).toBeLessThan(header.indexOf('{readOnly ? newCrewRow : null}'));
    expect(footer).toMatch(/^ListFooterComponent=\{\s*<>\{readOnly \? null : \(/);
    expect(footer.indexOf('{newCrewRow}')).toBeGreaterThan(footer.indexOf('>Manage</SectionLabel>'));
    expect(members.match(/crew-action-reform/g)).toHaveLength(1);
  });

  it('draws no row in the outline and tint of the selected crew tab', () => {
    for (const file of ['CrewMembersTab.tsx', 'CrewPlanTab.tsx', 'styles.ts']) {
      expect(read(`components/crew/${file}`), file).not.toContain('overlapTogglePrimary');
    }
  });

  it('keeps the avatar and key icon away from screen readers', () => {
    expect(members).toMatch(/<Avatar [^>]*\bdecorative \/>/);
    expect(members).toMatch(/name="key-outline"[^>]*importantForAccessibility="no-hide-descendants"/);
  });
});

describe('Home Base once the festival is over', () => {
  it('hides only the empty card, so a saved Home Base stays and can still be corrected', () => {
    expect(read('components/CrewHomeBase.tsx')).toContain('if (!hasHomeBase && (!isOwner || ended)) return null;');
  });
});

describe('crew with an expired invite', () => {
  it('draws no invite card on Find', () => {
    const screen = read('app/(tabs)/crew.tsx');
    expect(screen).toContain("const inviteExpired = inviteExpiry === 'Expired';");
    expect(screen).toContain('inviteExpired ? null : <CrewInviteCard ');
  });

  it('leaves Add meeting point the filled button when that card is gone', () => {
    const points = read('components/CrewMeetingPoints.tsx');
    const selector = points.slice(points.indexOf('const inviteCardShown'), points.indexOf('const { hiddenIds'));
    expect(selector).toContain("formatInviteExpiry(s.activeCrew.inviteExpiresAt) !== 'Expired'");
  });
});

describe('crew lock hint', () => {
  it('follows the switch in the text and the accessibility hint', () => {
    expect(lock).toContain('const hint = locked ? COPY.crewLock.hintOn : COPY.crewLock.hintOff;');
    expect(lock).toContain('accessibilityHint={hint}');
    expect(lock).toMatch(/\{hint\}\s*<\/Text>/);
  });
});
