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
    expect(src).toContain('styles.screenTitle} accessibilityRole="header">{crewPlanTitle(crew.name)}');
    expect(src).not.toContain('title: crewPlanTitle');
  });

  it('crew plan drops the Meet up and Home Base prompts once the festival is over', () => {
    const src = read('app/crew-plan.tsx');
    expect(src.match(/None set/g)).toHaveLength(2);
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
    expect(src).toContain('label="Open link"');
  });

  it('share copy says picks, and the offline entry is titled Share offline', () => {
    expect(read('components/PlanQRShare.tsx')).toContain('No picks to share yet');
    expect(read('components/PlanQRShare.tsx')).not.toContain('No plan to share yet');
    expect(read('app/plan-share.tsx')).toContain("tab === 'link' ? COPY.picks.share : COPY.picks.shareOffline");
  });
});
