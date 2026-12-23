// Source-level guards: mobile tests run without an RN renderer.
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('sharing status stays in step across the account screen', () => {
  const privacy = read('components/AccountPrivacySection.tsx');

  it('the privacy summary reloads when Discord sharing changes elsewhere', () => {
    expect(privacy).toContain('const sharingVersion = useDiscordSharingVersion();');
    expect(privacy).toContain('[userId, sharingVersion, load]');
  });

  it('the Discord row tells the others only after the save succeeded', () => {
    const row = read('components/DiscordSharingRow.tsx');
    expect(row).toMatch(/setEnabled\(await setDiscordSharing\(next\)\);\s+notifyDiscordSharingChanged\(\);\s+\} catch/);
  });

  it('an unrelated profile edit does not reload the privacy card', () => {
    const deps = [...privacy.matchAll(/^ {2}\}, \[(.*)\]\);$/gm)].map((m) => m[1]);
    expect(deps).toEqual(['', 'userId, sharingVersion, load', 'userId', 'loadBlocked', 'refreshSignal, userId, load, loadBlocked']);
  });

  it('a failed public-page switch reports next to the switch, not under Reset', () => {
    const src = read('components/AccountPublicScheduleSection.tsx');
    const error = src.indexOf('{error ? <LiveText');
    expect(error).toBeGreaterThan(src.indexOf('testID="public-schedule-switch"'));
    expect(error).toBeLessThan(src.indexOf('{on ? ('));
  });
});
