import { describe, it, expect } from 'vitest';
import { daysAnnounceQueuedText, daysAnnouncementSummary } from '@festie/shared/utils';
import { read } from './read-source';

const screen = read('app/admin/lineup-import.tsx');
const days = read('components/admin/AnnounceDaysPanel.tsx');
const alerts = read('components/admin/SetTimeAlertsPanel.tsx');

describe('lineup import screen mounts both panels', () => {
  it('mounts Announce days and Set-time alerts with the reload key', () => {
    expect(screen).toContain('<AnnounceDaysPanel festivalId={festivalId} festivalName={festivalName} refreshKey={panelsKey} />');
    expect(screen).toContain('<SetTimeAlertsPanel festivalId={festivalId} refreshKey={panelsKey} onLoaded={setReleases} />');
  });

  it('reloads the panels after an import and after an undo', () => {
    expect(screen.match(/setPanelsKey\(\(k\) => k \+ 1\)/g)).toHaveLength(2);
  });

  it('renders Set-time alerts only outside the manage scope', () => {
    expect(screen).toContain('{manage ? null : (');
    expect(screen).toContain('<SetTimeAlertsPanel festivalId={festivalId} refreshKey={panelsKey} onLoaded={setReleases} />');
  });

  it('uses the shared Try again label on the history error', () => {
    expect(screen).toContain('label={RETRY_LABEL}');
    expect(screen).not.toContain('label="Retry"');
  });
});

describe('AnnounceDaysPanel', () => {
  it('asks to confirm before it sends, and never sends from the button press', () => {
    expect(days).toContain('onPress={() => setConfirmOpen(true)}');
    expect(days).toContain('onConfirm={() => void send()}');
    expect(days).toContain('lineupImportApi.announceDays(festivalId)');
  });

  it('disables the button while blocked and reloads after a send', () => {
    expect(days).toContain('!days || !!days.blocked || busy');
    expect(days).toMatch(/daysAnnounceQueuedText[\s\S]*await reload\(\)/);
  });

  it('shows the shared refusal copy and the queued result', () => {
    const count = {
      festivalName: 'Wasteland', actsWithDay: 0, actsTotal: 4, recipients: 0, audience: 0,
      emailRecipients: 0, emailCut: 0, emailOff: null, reason: 'no_days' as const,
    };
    expect(daysAnnouncementSummary(count).blocked).toBe('Give acts a day before you announce days.');
    expect(daysAnnounceQueuedText(12)).toBe('Days announcement queued for 12 people.');
  });
});

describe('SetTimeAlertsPanel', () => {
  it('uses the shared builders and the time-releases api', () => {
    expect(alerts).toContain('timeReleaseApi.panel(festivalId)');
    expect(alerts).toContain('timeReleaseApi.send(festivalId, timeReleaseSendBody(target, isRetry, note))');
    expect(alerts).toContain('timeReleaseCanPress(panel, row, nowMs)');
  });

  it('gates the send behind a confirm dialog and the partial tick', () => {
    expect(alerts).toContain('disabled={!!partialText && !partialOk}');
    expect(alerts).toContain('onPress={() => setConfirmOpen(true)}');
    expect(alerts).toContain('onConfirm={() => void send()}');
  });

  it('maps the 409 reasons to plain copy', () => {
    expect(alerts).toContain('timeReleaseRefusalText(err.code)');
  });

  it('uses the shared Try again label and keeps it as the prefix of the accessibility label', () => {
    for (const src of [days, alerts]) {
      expect(src).toContain("from '@festie/shared/constants/retryCopy'");
      expect(src).toContain('label={RETRY_LABEL}');
      expect(src).not.toMatch(/label="Retry"|'Retry'/);
    }
    expect(alerts).toContain("accessibilityLabel={`${retry ? RETRY_LABEL : 'Send alert'} for ${row.date}`}");
    expect(days).toContain('accessibilityLabel={`${RETRY_LABEL} loading the days announcement`}');
  });

  it('imports only its own deps and @festie/shared', () => {
    expect(alerts + days).not.toMatch(/from 'socket\.io-client'/);
  });
});
