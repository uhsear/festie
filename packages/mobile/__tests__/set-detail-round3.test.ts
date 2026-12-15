import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const screen = readFileSync(join(__dirname, '..', 'app/set/[setId].tsx'), 'utf8');

describe('mobile set detail sheet, design sweep round 3', () => {
  it('goes read-only on an archived festival', () => {
    expect(screen).toContain('useFestivalReadOnly()');
    expect(screen).toContain('if (!set || !currentFestival || readOnly || priorityBusy) return;');
    expect(screen).toContain('if (!set || !currentFestival || readOnly) return;');
    expect(screen).toContain('disabled={readOnly}');
  });

  it('offers Remove pick and guards double taps with a busy state', () => {
    expect(screen).toContain('label="Remove pick"');
    expect(screen).toContain('setPriorityBusy(true)');
    expect(screen).toContain('.finally(() => setPriorityBusy(false))');
  });

  it('keeps an active must pick as a coral outline, not a fill', () => {
    expect(screen).toMatch(/isMust\s*\?\s*\{ borderColor: accent \}/);
  });

  it('uses the shared status label, share text, who-going title and stage fallback', () => {
    expect(screen).toContain('label={badgeStatus.label}');
    expect(screen).not.toContain("'Live now'");
    expect(screen).toContain('setShareText(');
    expect(screen).toContain('whoGoingTitle(');
    expect(screen).toContain('setDetailStageName(');
    expect(screen).not.toContain("|| 'Unknown'");
  });

  it('puts the share link in the message on Android only', () => {
    expect(screen).toContain("Platform.OS === 'ios'");
    expect(screen).toContain('nativeSharePayload(text, shareUrl');
  });

  it('toasts when a link cannot open', () => {
    expect(screen).toContain("Couldn't open that link.");
  });

  it('uses AppPressable for the reminder panel, chips and status actions', () => {
    expect(screen).not.toMatch(/<TouchableOpacity\s+style=\{(styles\.panelButton|styles\.statusAction|\[\s*styles\.reminderChip)/);
    expect(screen).toContain("canRemind ? 'notifications-outline' : 'create-outline'");
  });

  it('imports only declared deps and shared subpaths', () => {
    expect(screen).not.toMatch(/from '(zustand|zod|socket\.io-client)/);
  });
});
