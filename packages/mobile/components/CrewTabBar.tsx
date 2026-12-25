import { useEffect, useRef } from 'react';
import { View, Text, ScrollView, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { CREW_TABS, crewCopy, type CrewTabKey } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import EndFade, { useScrollMore } from './EndFade';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
import CountBadge from './CountBadge';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { TAB_ROLE } from '../lib/tabRole';

export type { CrewTabKey };

// Keys and labels come from @festie/shared so web and mobile stay in step.
// 'Find' owns the mid-festival "where is everyone / where do we meet" cluster
// (SOS, live location, meeting points) and is the default tab.

interface CrewTabBarProps {
  activeTab: CrewTabKey;
  onTabChange: (tab: CrewTabKey) => void;
  /**
   * Per-tab badge content on the pill's top right corner. A number renders a small
   * count pill; `true` renders a dot indicator. Falsy values render nothing.
   */
  badges?: Partial<Record<CrewTabKey, number | boolean>>;
}

/**
 * P1-2 — segmented Crew tab bar (mobile mirror of web's CrewTabBar). Splits the
 * crew screen's many sections into Find / Members / Plan / Money tabs so
 * the screen reads as tabs instead of one long scroll. It stands beside the SOS
 * button, so it is label-only and as wide as its parent. Horizontally scrollable
 * for narrow phones; each tab is a >=44pt touch target. Coral is reserved for
 * the badges (open polls / unsettled balance), matching the web pattern.
 *
 * The tint and ink of the active tab are the only selection cue. The R14
 * sliding bar above it was removed on owner feedback (2026-10-29): it doubled
 * the highlight.
 */
export default function CrewTabBar({ activeTab, onTabChange, badges }: CrewTabBarProps) {
  const t = useTokens();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const xs = useRef<Record<string, number>>({});
  const { more, less, scrollProps } = useScrollMore();

  // Keep the active tab in view, clear of the left edge fade (narrow phones / large text).
  const reveal = (x: number, animated: boolean) => scrollRef.current?.scrollTo({ x: Math.max(0, x - t.spacing[8]), animated });
  useEffect(() => {
    const x = xs.current[activeTab];
    if (x != null) reveal(x, !reduceMotion);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rest only sets how to scroll, not when
  }, [activeTab]);

  // Light selection tick when switching to a different tab — the segmented bar
  // feels physical, and a no-op re-tap (same tab) stays silent.
  const handlePress = (key: CrewTabKey) => {
    if (key !== activeTab) haptics.select();
    onTabChange(key);
  };

  return (
    <View style={styles.barOuter}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.bar}
        accessibilityRole="tablist"
        {...scrollProps}
      >
        <View style={styles.trackEdge} pointerEvents="none" />
        {CREW_TABS.map((tab) => {
          const active = tab.key === activeTab;
          const badge = badges?.[tab.key];
          return (
            <AppPressable
              key={tab.key}
              onLayout={(e) => {
                xs.current[tab.key] = e.nativeEvent.layout.x;
                // Crew can open on a later tab, from a link or a notification.
                if (active) reveal(e.nativeEvent.layout.x, false);
              }}
              testID={`crew-tab-${tab.key}`}
              style={[styles.tab, width < 390 && styles.tabNarrow, active && styles.tabActive]}
              onPress={() => handlePress(tab.key)}
              accessibilityRole={TAB_ROLE}
              accessibilityState={{ selected: active }}
              accessibilityLabel={
                typeof badge === 'number' && badge > 0
                  ? `${tab.label}${crewCopy.tabBadgeOpen(badge)}`
                  : badge === true
                    ? `${tab.label}${crewCopy.tabBadgeAttention}`
                    : tab.label
              }
            >
              {/* Trailing NBSP absorbs Fabric's single-line under-measure that clipped "Money" to "Mone" (see OfflineStatusChip). */}
              <Text
                style={[styles.label, active && styles.labelActive]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                textBreakStrategy="simple"
              >
                {tab.label + ' '}
              </Text>
              {typeof badge === 'number' && badge > 0 ? (
                <View style={styles.countBadge}>
                  <CountBadge>{badge}</CountBadge>
                </View>
              ) : badge === true ? (
                <View style={styles.dotBadge} />
              ) : null}
            </AppPressable>
          );
        })}
      </ScrollView>
      <EndFade side="left" visible={less} chevron />
      <EndFade visible={more} chevron />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // Wrapper: pins bar to content height (same intent as the old flexGrow:0 on
  // the bare ScrollView).
  barOuter: {
    flexGrow: 0,
  },
  bar: {
    flexDirection: 'row',
    // Room for the count badge above the track: the scroll view clips what leaves it.
    paddingVertical: t.spacing[2],
    // Fill the viewport when the four tabs fit (a 360dp phone at normal text) so the
    // bar has no dead horizontal scroll; narrower screens scroll and show EndFade.
    flexGrow: 1,
  },
  // One track behind the tabs. It scrolls with them.
  trackEdge: {
    position: 'absolute',
    top: t.spacing[2],
    right: 0,
    bottom: t.spacing[2],
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  tab: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    // 2 under the grid step: at 8 the four labels need 265dp, over the 256dp a 360dp phone leaves beside SOS.
    paddingHorizontal: t.spacing[2] - 2,
    paddingVertical: t.spacing[2],
    minHeight: 44, // WCAG 2.5.5 / Apple HIG minimum touch target
    minWidth: 44, // keeps a short label such as Find a full touch target
    borderRadius: t.radii.pill,
  },
  // The labels are bolder than before, and a 360dp phone still has to show all four.
  tabNarrow: {
    paddingHorizontal: 5,
  },
  tabActive: {
    backgroundColor: t.colors.bg.chosen,
  },
  label: {
    ...typeStyle('label', 600),
    color: t.colors.text.secondary,
  },
  labelActive: {
    color: t.colors.text.chosen,
  },
  // The badges lie over the pill, so they add no width.
  countBadge: {
    position: 'absolute',
    top: -6,
    right: -2,
    borderRadius: t.radii.pill,
    // CountBadge is translucent: without this the pill border shows through the number.
    backgroundColor: t.colors.bg.primary,
  },
  // Inside the corner, on the border: past the edge the scroll view would cut the last tab's dot.
  dotBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: t.colors.accent.aqua,
  },
}));
