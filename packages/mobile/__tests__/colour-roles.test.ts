import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

describe('colour roles (DP-29)', () => {
  it('clash surfaces read the clash tokens, never coral', () => {
    for (const file of ['components/ClashCards.tsx', 'components/ClashPrompt.tsx']) {
      const src = read(file);
      expect(src, file).toContain('colors.clash.mark');
      expect(src, file).not.toContain('accent.coral');
      expect(src, file).not.toContain('ring.coral');
    }
  });

  it('a priority heading on Picks draws the pick mark, not a dot', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src.match(/<PriorityIcon priority=\{item\.priority\} [^>]*filled/g)).toHaveLength(2);
    expect(src).not.toContain('styles.dot');
  });

  it('a failed save is red, while offline, queued and retrying stay amber', () => {
    expect(read('components/SetCardMobile.tsx')).toMatch(/failedText: \{[^}]*colors\.text\.danger/);
    expect(read('components/SetCardMobile.tsx')).toMatch(/retryText: \{[^}]*colors\.text\.danger/);
    expect(read('components/SetCardMobile.tsx')).toMatch(/retryingInk: \{[^}]*colors\.accent\.amber/);
    expect(read('components/CrewSyncMarker.tsx')).toContain('failed ? t.colors.text.danger : t.colors.text.secondary');
    const chip = read('components/SaveStatusChip.tsx');
    expect(chip).toContain("status.kind === 'failed'");
    expect(chip).toContain('? t.colors.text.danger');
    expect(chip).toContain('offline && styles.chipWarn');
    expect(chip).toContain('offline ? t.colors.accent.amber : t.colors.text.muted');
    expect(chip).toMatch(/chipWarn: \{[^}]*colors\.amberAlpha/);
    expect(read('app/set/[setId].tsx')).toContain('retryingPick ? styles.statusWarn : styles.statusFailed');
  });

  it('the failed-sync banner is coral delivery.failed, not accent.coral', () => {
    const src = read('components/OfflineBanner.tsx');
    expect(src).toContain('backgroundColor: t.colors.delivery.failed');
    expect(src).not.toContain('accent.coral');
  });

  it('the set sheet shows a neighbour pick with the shared priority colour, glyph and full label', () => {
    const src = read('components/SetContextSection.tsx');
    expect(src).toContain('priorityColor(t, pick)');
    expect(src).toContain('<PriorityIcon priority={pick}');
    expect(src).toContain('PRIORITY_LABELS[pick]');
    expect(src).not.toContain('accent.aqua');
  });

  it('live sites read the live group, not coral', () => {
    for (const file of ['components/LiveBadge.tsx', 'components/StatusWord.tsx', 'components/LiveDot.tsx', 'components/NowNextStrip.tsx', 'components/SetCardMobile.tsx']) {
      expect(read(file), file).not.toContain('accent.coral');
    }
    expect(read('components/LiveBadge.tsx')).toContain('<StatusWord ');
    expect(read('components/StatusWord.tsx')).toContain('colors.live.fill');
    expect(read('components/SetCardMobile.tsx')).toMatch(/cardLive: \{[^}]*colors\.live\.fill/);
  });

  it('the timeline next-pick countdown is not coral', () => {
    expect(read('components/TimelineView.tsx')).not.toContain('accent.coral');
  });

  it('an active must pick on a TBA card is an outline, not a fill', () => {
    const src = read('components/TBASection.tsx');
    expect(src).toContain('active && { borderColor: accent }');
    expect(src).toContain('active && !outline && { backgroundColor: accent }');
  });

  it('the picks poster takes every colour from the shared model', () => {
    const src = read('components/ScheduleImagePoster.tsx');
    for (const colour of ['color: t.fill', 'stroke={i.color}', 'i.solid ? i.color', 'backgroundColor: b.color', 'backgroundColor: sheet.color', 'backgroundColor: model.ground']) {
      expect(src).toContain(colour);
    }
    expect(src).not.toMatch(/['"]#[0-9a-f]{3,8}['"]|rgba?\(/i);
  });

  it('crew activity colours only SOS coral and battery-low amber', () => {
    const src = read('components/CrewActivity.tsx');
    expect(src).not.toContain('accent.green');
    // The whole row icon colour: the "Show more" text and chevron below stay aqua.
    expect(src.replace(/\s+/g, ' ')).toContain(
      "color={ it.type === 'sos_raised' ? t.colors.accent.coral : it.type === 'battery-low' ? t.colors.accent.amber : t.colors.text.secondary }",
    );
  });

  it('the check-in timer icon is amber only while a timer runs', () => {
    expect(read('components/CrewCheckIn.tsx')).toContain('color={checkin ? t.colors.accent.amber : t.colors.text.secondary}');
  });

  it('the average rating tile is not drawn like a link', () => {
    expect(read('components/AccountHistorySection.tsx')).not.toContain('statValueAccent');
  });

  it('floating controls spread the elevation tokens instead of copying shadow props', () => {
    for (const file of [
      'components/SosControl.tsx',
      'components/MapPlaceCard.tsx',
      'components/OfflineMap.tsx',
      'components/picks/styles.ts',
      'components/schedule/styles.ts',
    ]) {
      const src = read(file);
      expect(src, file).toMatch(/\.\.\.elevation\.(low|high)/);
      expect(src, file).not.toContain("shadowColor: '#000'");
    }
  });
});
