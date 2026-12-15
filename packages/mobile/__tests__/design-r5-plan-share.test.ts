import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('design sweep r5: plan share, scan, link, SMS and crew plan', () => {
  it('scan shows the switch-festival failure in the mismatch view', () => {
    const src = read('components/PlanQRScan.tsx');
    expect(src).toMatch(/These picks are for \$\{snapshot\.festivalName\}\.[^`]*\$\{notice/);
  });

  it('scan pluralises the header, handles an empty plan, lifts the torch and links to picks', () => {
    const src = read('components/PlanQRScan.tsx');
    expect(src).toContain("preview.total === 1 ? 'set' : 'sets'");
    expect(src).toContain('No picks in this code');
    expect(src).toContain('styles.torchWrap, { bottom: bottomPad }');
    expect(src).toContain("router.navigate('/(tabs)/picks')");
  });

  it('SMS treats Android unknown as neutral, keeps amber for failures and offers an action when empty', () => {
    const src = read('components/SmsHandoff.tsx');
    expect(src).toContain("Messages opened. Festie can't tell if you sent it.");
    expect(src).toContain('statusFailed');
    expect(src).toContain("params: { tab: 'find' }");
    expect(src.match(/Nothing was sent/g)).toHaveLength(1);
  });

  it('link tab shows a missing profile as guidance with a lineup button, and one More button', () => {
    const src = read('components/PlanLinkPanel.tsx');
    expect(src).toContain('Browse the lineup');
    expect(src).not.toContain('Reset your links in More');
  });

  it('crew plan and plan-share use AppPressable, and slot headings carry the day', () => {
    for (const f of ['app/crew-plan.tsx', 'app/plan-share.tsx']) expect(read(f)).not.toContain('TouchableOpacity');
    const plan = read('app/crew-plan.tsx');
    expect(plan).toContain('slotHeading(slot');
    expect(plan).toContain('Open ${COPY.find.name}');
  });
});
