import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('t22 mobile share hub', () => {
  it('plan-share has the Link tab, the new label and the tab param', () => {
    const src = read('app/plan-share.tsx');
    expect(src).toContain('Meeting point');
    expect(src).toContain('plan-share-tab-link');
    expect(src).toContain('useLocalSearchParams');
    expect(src).not.toContain('Text crew');
  });

  it('old and pushed links with ?tab= still open that tab', () => {
    const src = read('app/plan-share.tsx');
    for (const key of ['link', 'show', 'scan', 'text']) expect(src).toContain(`key: '${key}'`);
    expect(src).toContain("TABS.some((x) => x.key === tabParam) ? (tabParam as Tab) : 'show'");
  });

  it('scanner reads the URL form and handles a blocked camera', () => {
    const src = read('components/PlanQRScan.tsx');
    expect(src).toContain('extractPlanSnapshotText(');
    expect(src).toContain('canAskAgain');
    expect(src).toContain('Linking.openSettings()');
  });

  it('QR share builds a URL from the shared snapshot helper', () => {
    const src = read('components/PlanQRShare.tsx');
    expect(src).toContain('buildPlanQrUrl(');
    expect(src).toContain('buildPlanSnapshotInput(');
    expect(src).not.toContain('function pickShareMeetingPoint');
  });

  it('link panel offers a retry and announces status', () => {
    const src = read('components/PlanLinkPanel.tsx');
    expect(src).toContain('Try again');
    expect(src).toContain('accessibilityLiveRegion="polite"');
  });

  it('crew plan up-next label carries priority, time and stage', () => {
    const src = read('app/crew-plan.tsx');
    expect(src).toContain('accessibilityLabel={`Open ${artist}, ${PRIORITY_LABEL[g.priority]}');
  });
});
