import { describe, it, expect } from 'vitest';
import { setDetailStageName, setShareText, whoGoingTitle } from './setDetailCopy';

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

  it('names the crew when one is active', () => {
    expect(whoGoingTitle({ crewName: 'Pals', going: 2, total: 5 })).toBe('Pals (2 going)');
    expect(whoGoingTitle({ crewName: 'Pals', going: 0, total: 5 })).toBe('No one in Pals going yet');
  });

  it('uses sentence case without a crew', () => {
    expect(whoGoingTitle({ going: 3, total: 3 })).toBe("Who's going (3)");
    expect(whoGoingTitle({ going: 0, total: 4 })).toBe('4 going');
    expect(whoGoingTitle({ going: 0, total: 0 })).toBe('Nobody else going yet');
  });
});
