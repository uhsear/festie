import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('design sweep r6: crew plan card and plan sharing', () => {
  it('crew plan says how many sharing members the Where everyone is card leaves out', () => {
    const src = read('app/crew-plan.tsx');
    expect(src).toContain('hub.whereaboutsMore > 0');
    expect(src).toContain('to see everyone');
  });

  it('crew plan shows the crew name as a wrapping header, not only in the native title', () => {
    const src = read('app/crew-plan.tsx');
    expect(src).toContain('styles.secondaryLine} accessibilityRole="header">\n          {[crew.name, ');
    expect(src).not.toContain('numberOfLines');
    expect(src).not.toContain('title: crew');
  });

  it('crew plan drops the Meet up and Home Base cards once the festival is over and they are empty', () => {
    const src = read('app/crew-plan.tsx');
    expect(src).not.toContain('None set');
    expect(src).toContain('!hub.isPast || !!hub.meetingPoint;');
    expect(src).toContain('!hub.isPast || !!(crew.homeBaseLocation || crew.homeBaseTime);');
    expect(src).toContain('{showMeetUp ? (');
    expect(src).toContain('{showHomeBase ? (');
  });

  it('scan preview lists priority and stage per row', () => {
    const src = read('components/PlanQRScan.tsx');
    expect(src).toContain('PRIORITY_LABELS[priority]');
    expect(src).toContain('stageNames');
  });

  it('accessible names start with the visible label', () => {
    expect(read('components/SmsHandoff.tsx')).not.toContain('accessibilityLabel="Open the SMS');
    expect(read('components/PlanQRScan.tsx')).not.toContain('Turn the flashlight');
    expect(read('components/PlanQRScan.tsx')).not.toContain('picks to my plan');
  });

  it('link panel uses LoadingState and names its buttons', () => {
    const src = read('components/PlanLinkPanel.tsx');
    expect(src).toContain('<LoadingState');
    expect(src).toContain('label="Share link"');
    expect(src).toContain('label="Copy link"');
    expect(src).not.toContain('label="Open link"');
  });

  it('share copy says picks, and the share screen keeps one title on every tab', () => {
    expect(read('components/PlanQRShare.tsx')).toContain('No picks to share yet');
    expect(read('components/PlanQRShare.tsx')).not.toContain('No plan to share yet');
    expect(read('app/plan-share.tsx')).toContain("title: 'Share',");
    expect(read('app/plan-share.tsx')).not.toMatch(/title: tab/);
    expect(read('components/PlanQRShare.tsx')).not.toContain('Works with no signal');
  });

  it('a read-only festival says picks are closed instead of asking for more', () => {
    expect(read('components/PlanQRShare.tsx')).toContain('SET_SHEET_COPY.picksClosed');
    expect(read('components/PlanLinkPanel.tsx')).toContain('SET_SHEET_COPY.picksClosed');
    expect(read('components/SmsHandoff.tsx')).toContain("'This festival has ended.'");
  });
});
