import { describe, expect, it } from 'vitest';
import type { UserReport } from '../types/moderation';
import { REPORT_STATUS_FILTERS, reportReasonLabel, reportSubLine, reportSubject } from './reportText';

const member: UserReport = {
  id: 'r1',
  reporterUsername: 'alice',
  reportedUsername: 'bob',
  reportedUserId: 'u2',
  crewId: 'c1',
  crewName: 'Night Owls',
  reason: 'harassment',
  festivalId: null,
  setId: null,
  setLabel: '',
  details: '',
  status: 'open',
  resolutionNote: null,
  createdAt: '2026-11-26T12:00:00.000Z',
  resolvedAt: null,
};
const set: UserReport = {
  ...member,
  reportedUsername: '',
  reportedUserId: null,
  crewId: null,
  crewName: '',
  reason: 'wrong_time',
  festivalId: 'f1',
  setId: 's1',
  setLabel: 'Fest - Artist',
};

describe('report text', () => {
  it('words a member report', () => {
    expect(reportReasonLabel(member)).toBe('Harassment or bullying');
    expect(reportSubject(member)).toBe('bob');
    expect(reportSubLine(member)).toBe('Reported: bob · By: alice · Crew: Night Owls');
  });

  it('words a set report', () => {
    expect(reportReasonLabel(set)).toBe('Wrong time');
    expect(reportSubject(set)).toBe('Fest - Artist');
    expect(reportSubLine(set)).toBe('Set: Fest - Artist · By: alice');
  });

  it('shows an unknown reason as sent', () => {
    const reason = 'brand_new' as UserReport['reason'];
    expect(reportReasonLabel({ ...member, reason })).toBe('brand_new');
    expect(reportReasonLabel({ ...set, reason })).toBe('brand_new');
  });

  it('lists the status filters in tab order', () => {
    expect(REPORT_STATUS_FILTERS).toEqual([
      { id: 'open', label: 'Open' },
      { id: 'actioned', label: 'Actioned' },
      { id: 'dismissed', label: 'Dismissed' },
    ]);
  });
});
