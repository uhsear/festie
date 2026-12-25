import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('T28 mobile SOS tools', () => {
  it('CrewCheckIn uses the shared hook and error helper, no raw fontSize', () => {
    const src = read('components/CrewCheckIn.tsx');
    expect(src).toContain('useCheckIn');
    expect(src).toContain('checkinErrorMessage');
    expect(src).toContain("from '@festie/shared/hooks'");
    expect(src).not.toMatch(/fontSize/);
  });

  it('CrewCheckIn takes its chips from the shared CHECKIN_DURATIONS, like web', () => {
    const src = read('components/CrewCheckIn.tsx');
    expect(src).toContain('CHECKIN_DURATIONS.map(');
    expect(src).not.toMatch(/\[15, 30, 60, 120\]/);
  });

  it('BeaconModal flashes via shared constant, honours reduce motion and Android back', () => {
    const src = read('components/BeaconModal.tsx');
    expect(src).toContain('BEACON_FLASH_MS');
    expect(src).toContain('useReduceMotion');
    expect(src).toContain('onRequestClose');
    const specs = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]!);
    for (const spec of specs) {
      const ok =
        spec.startsWith('.') ||
        // T41: expo (native-module gate) plus type-only imports of the gated modules.
        ['react', 'react-native', '@expo/vector-icons', 'expo', 'expo-keep-awake', 'expo-brightness'].includes(spec) ||
        spec.startsWith('@festie/shared/');
      expect(ok, spec).toBe(true);
    }
  });

  it('caps the Beacon row text, so the row does not fill the screen at the largest sizes', () => {
    const src = read('components/BeaconModal.tsx');
    expect(src).toContain('<Text style={styles.rowTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
    expect(src).toContain('<Text style={styles.rowSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
  });

  it.each([
    ['components/CrewCheckIn.tsx', '<Ionicons name="timer-outline"'],
    ['components/schedule/ScheduleViewSwitcher.tsx', '<Ionicons name="search"'],
    ['components/OfflineReadinessCard.tsx', '<View style={styles.statusIcon}'],
  ])('%s keeps its decorative icon away from screen readers', (file, icon) => {
    const src = read(file);
    const tag = src.slice(src.indexOf(icon), src.indexOf('>', src.indexOf(icon)));
    expect(tag).toContain('accessibilityElementsHidden');
    expect(tag).toContain('importantForAccessibility="no-hide-descendants"');
  });

  it('CrewSos has no walk sheet of its own, and the guide adds no status-bar inset in an iOS page sheet', () => {
    expect(read('components/CrewSos.tsx')).not.toMatch(/<Modal|insets/);
    expect(read('components/guide/GuideView.tsx').match(/insets\.top/g)).toHaveLength(1);
    expect(read('app/compass.tsx')).toContain("Platform.OS === 'ios' ? SafeAreaProvider : Fragment");
  });

  it('CrewSos and SosBanner show who has seen the SOS', () => {
    expect(read('components/CrewSos.tsx')).toContain('sosSeenLabel(');
    expect(read('components/SosBanner.tsx')).toContain('sosSeenLabel(');
  });
});
