import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('design sweep r4: plan share, scan, link, SMS and crew plan', () => {
  it('scan keeps its screen on save, undo and meeting failures; only decode failures use the error phase', () => {
    const src = read('components/PlanQRScan.tsx');
    const errorPhaseSets = src.match(/setPhase\('error'\)/g) ?? [];
    expect(errorPhaseSets).toHaveLength(1);
    expect(src).toContain("setNotice(\"Couldn't undo.");
    expect(src).toContain("setNotice(\"Couldn't save the meeting point.");
  });

  it('scan puts the Add button before the pick list, uses aqua icons and stacks name over time', () => {
    const src = read('components/PlanQRScan.tsx');
    expect(src.indexOf('Add ${n} to my picks')).toBeLessThan(src.indexOf('styles.summaryCard'));
    expect(src).not.toContain('accent.coral');
    expect(src).toContain('summaryCol');
    expect(src).toContain('LoadingState');
    expect(src).toContain('enableTorch');
    expect(src).toContain('Switch to ${snapshot.festivalName}');
  });

  it('panel titles are headers and the SMS status is a live region', () => {
    expect(read('components/PlanLinkPanel.tsx')).toContain('accessibilityRole="header"');
    expect(read('components/PlanQRShare.tsx')).toContain('accessibilityRole="header"');
    const sms = read('components/SmsHandoff.tsx');
    expect(sms).toContain('accessibilityRole="header"');
    expect(sms).toContain('accessibilityLiveRegion="polite"');
    expect(sms).not.toContain('Composer closed.');
  });

  it('link tab offers sign-in when signed out and no longer calls every error offline', () => {
    const src = read('components/PlanLinkPanel.tsx');
    expect(src).toContain("setReturnTo('/plan-share')");
    expect(src).toContain('mapErrorToUserMessage');
    expect(src).not.toContain('OFFLINE');
  });

  it('plan-share tab bar wraps instead of scrolling off-screen', () => {
    const src = read('app/plan-share.tsx');
    expect(src).toContain("flexWrap: 'wrap'");
    expect(src).not.toContain('horizontal');
  });

  it('crew plan shows the faces row, the crew name line, slot headers and an Added chip', () => {
    const src = read('app/crew-plan.tsx');
    expect(src).toContain('<CrewFacesRow />');
    expect(src).toContain('[crew.name, hub.festivalName ?? festivalName, memberCountLabel(hub.memberCount)]');
    expect(src).not.toContain("'s plan`");
    expect(src).toContain('styles.slotTime} accessibilityRole="header"');
    expect(src).toContain('Added');
    expect(src).toContain('styles.sosLine');
  });
});
