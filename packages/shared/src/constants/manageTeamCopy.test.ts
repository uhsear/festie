import { describe, expect, it } from 'vitest';
import { MANAGE_TEAM_COPY, nameAfterBy } from './manageTeamCopy';

describe('nameAfterBy', () => {
  it.each([
    ['A former teammate', 'a former teammate'],
    ['A teammate', 'a teammate'],
    ['A teammate at Venue Co', 'a teammate at Venue Co'],
    ['Festie support', 'Festie support'],
    ['A Boogie', 'A Boogie'],
    ['A teammates Club', 'A teammates Club'],
  ])('%s reads as %s', (label, expected) => {
    expect(nameAfterBy(label)).toBe(expected);
  });

  it('applies to both "Added by" lines of the team screen', () => {
    expect(MANAGE_TEAM_COPY.addedBy('A former teammate', true)).toBe('Added by a former teammate.');
    expect(MANAGE_TEAM_COPY.invitationAddedBy('A former teammate')).toBe('Added by a former teammate.');
  });
});
