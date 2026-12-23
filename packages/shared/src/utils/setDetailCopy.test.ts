import { describe, it, expect } from 'vitest';
import { setDetailStageName, setShareText, whoGoingTitle, whoGoingEmptyLine } from './setDetailCopy';

describe('setDetailCopy', () => {
  it('falls back to Stage TBA', () => {
    expect(setDetailStageName('')).toBe('Stage TBA');
    expect(setDetailStageName('Main')).toBe('Main');
  });

  it('builds the share text with festival and time when known', () => {
    expect(setShareText('Mau5', 'Fest')).toBe('Catch Mau5 — Fest 🎶');
    expect(setShareText('Mau5')).toBe('Catch Mau5 🎶');
    expect(setShareText('Mau5', 'Fest', '21:00')).toMatch(/^Catch Mau5 — Fest at .*9:00.* 🎶$/);
  });

  it('says "Your crew" without claiming the listed members are going', () => {
    expect(whoGoingTitle({ inCrew: true, going: 2, total: 5 })).toBe('Your crew');
    expect(whoGoingTitle({ inCrew: true, going: 0, total: 5 })).toBe('No one in your crew going yet');
  });

  it('uses sentence case without a crew', () => {
    expect(whoGoingTitle({ going: 3, total: 3 })).toBe("Who's going (3)");
    expect(whoGoingTitle({ going: 0, total: 4 })).toBe('4 going');
    expect(whoGoingTitle({ going: 0, total: 0 })).toBe('Nobody else going yet');
  });

  it('speaks of the past once the festival is archived', () => {
    expect(whoGoingTitle({ inCrew: true, going: 2, total: 5, over: true })).toBe('Your crew');
    expect(whoGoingTitle({ inCrew: true, going: 0, total: 5, over: true })).toBe('No one in your crew picked it');
    expect(whoGoingTitle({ going: 3, total: 3, over: true })).toBe('Who picked it (3)');
    expect(whoGoingTitle({ going: 0, total: 4, over: true })).toBe('4 picked it');
    expect(whoGoingTitle({ going: 0, total: 0, over: true })).toBe('Nobody else picked it');
    expect(whoGoingEmptyLine({ going: 0, notes: 0, total: 0, over: true })).toBeNull();
  });
});

describe('whoGoingEmptyLine', () => {
  it('stays null while rows or notes exist', () => {
    expect(whoGoingEmptyLine({ going: 1, notes: 0, total: 0 })).toBeNull();
    expect(whoGoingEmptyLine({ going: 0, notes: 1, total: 0 })).toBeNull();
  });
  it('explains an anonymous count and invites friends when nobody is going', () => {
    expect(whoGoingEmptyLine({ going: 0, notes: 0, total: 12 })).toBe('Join a crew to see who.');
    expect(whoGoingEmptyLine({ going: 0, notes: 0, total: 0 })).toMatch(/show up here/);
  });
});
