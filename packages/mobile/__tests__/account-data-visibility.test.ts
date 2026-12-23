import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('T48 mobile Account: your data and who sees it', () => {
  it('AccountDataSection uses exportErrorMessage, not the raw error text', () => {
    const src = read('components/AccountDataSection.tsx');
    expect(src).toContain('exportErrorMessage');
    expect(src).not.toContain('err.message');
  });

  it('the delete form offers Download my data first', () => {
    expect(read('components/AccountDangerSection.tsx')).toContain('DATA_COPY.downloadFirst');
  });

  it('Privacy and sharing renders AccountPrivacySection before the public page section', () => {
    const src = read('app/settings/[section].tsx');
    expect(src).toContain('<AccountPrivacySection refreshSignal={historyReload} />');
    expect(src.indexOf('<AccountPrivacySection refreshSignal={historyReload} />')).toBeLessThan(src.indexOf('<AccountPublicScheduleSection refreshSignal={historyReload} />'));
  });

  it('the public schedule hint is the short one', () => {
    expect(read('components/AccountPublicScheduleSection.tsx')).not.toContain('Turning it off hides this page');
  });

  it('AccountPrivacySection stops sharing, reads server status and lets text wrap', () => {
    const src = read('components/AccountPrivacySection.tsx');
    expect(src).toContain('stopAllSharing');
    expect(src).toContain('fetchSharingStatus');
    expect(src).not.toContain('numberOfLines');
  });

  it('the shared realtime store sync registers and removes crew:status-updated', () => {
    const src = read('../shared/src/hooks/useRealtimeSync.ts');
    expect(src).toContain("socket.on('crew:status-updated'");
    expect(src).toContain("socket.off('crew:status-updated'");
  });
});

describe('Account audit fixes', () => {
  it('owner handover uses ModalSelect, not a capped Alert.alert picker', () => {
    const src = read('components/AccountDangerSection.tsx');
    expect(src).toContain('<ModalSelect');
    expect(src).not.toContain('h.candidates.slice(0, 10)');
    expect(src).not.toContain('pickOwner');
  });

  it('history cards allow two lines for artist names and map errors', () => {
    const src = read('components/AccountHistorySection.tsx');
    expect(src).not.toMatch(/artistName\} numberOfLines=\{1\}/);
    expect(src).toContain('mapErrorToUserMessage(err');
    expect(src).not.toContain('err.message');
  });

  it('reset share links button is short with a full accessibility label', () => {
    expect(read('components/AccountPublicScheduleSection.tsx')).toContain('accessibilityLabel={RESET_LABEL}');
  });

  it('push toggle is disabled offline', () => {
    const src = read('components/AccountNotificationsSection.tsx');
    expect(src).toContain('const switchDisabled = busy || offlineMode;');
    expect(src).toContain('disabled={switchDisabled}');
  });

  it('setting a password confirms with a toast', () => {
    expect(read('components/AccountPasswordSection.tsx')).toContain('showToast(PROVIDER_COPY.passwordSetDone');
  });
});
