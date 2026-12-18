import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('crew activity poll', () => {
  it('polls through the foreground helper, tied to screen focus, not a bare interval', () => {
    const src = read('components/CrewActivity.tsx');
    expect(src).toContain('useFocusEffect');
    expect(src).toContain('startForegroundPoll(fetchFeed');
    expect(src).not.toMatch(/setInterval\(fetchFeed/);
  });

  it('registers the open feed with activityFeedMounted while focused and unregisters on blur', () => {
    const src = read('components/CrewActivity.tsx');
    expect(src).toContain('markActivityFeedMounted()');
    expect(src).toMatch(/stopPoll\(\);\s+markClosed\(\);/);
  });

  it('keeps the low-power cadence', () => {
    const src = read('components/CrewActivity.tsx');
    expect(src).toContain('lowPowerMode ? 120_000 : 30_000');
  });
});

describe('tab content background', () => {
  it('paints every native tab with the theme background so the default near-white never shows', () => {
    const src = read('app/(tabs)/_layout.tsx');
    expect(src).toContain('contentStyle={{ backgroundColor: colors.bg.primary }}');
  });
});
