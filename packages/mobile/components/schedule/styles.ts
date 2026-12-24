import { Platform } from 'react-native';
import { elevation } from '@festie/shared/tokens';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

// Each platform's own minimum touch target.
const SCROLL_TOP_SIZE = Platform.OS === 'ios' ? 44 : 48;

export const useStyles = makeStyles((t) => ({
  container: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
    // Clip to the screen frame. The schedule body's internal scroll views can
    // size to tall content; without this, on short screens (or large iOS notch
    // insets) that content overflows the frame's bottom edge and — because RN's
    // default overflow is 'visible' — paints AND intercepts touches over the
    // bottom tab bar, making tabs untappable. Clipping confines it to the body.
    overflow: 'hidden',
  },
  // DC1 — one horizontal control row: LiveDot · view switcher (flex) ·
  // search/filter toggles. Replaces the former two-line live row + switcher.
  // gap[1] (4px) instead of gap[2] (8px) recovers ~12px so both "Timeline" and
  // "Cards" labels fit without clipping on ~360dp phones (toggle targets are 44px
  // so they still comfortably meet WCAG 2.5.5 without the extra gap).
  // The switcher draws a heading above its track, so the row aligns to the bottom; the buttons'
  // 4px bottom margin then centres their 44px on the 52px track.
  // No vertical padding: the header above and the day row below bring the gaps.
  viewSwitcher: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[4],
  },
  // Before set times are out the row holds a search button and the filter icon, with no heading or
  // track to line up with. It is as high as searchBar, so opening search moves nothing below it.
  viewSwitcherUntimed: {
    alignItems: 'center',
    gap: t.spacing[2],
  },
  toggleButtonLevel: {
    marginBottom: 0,
  },
  // minWidth:0 prevents the flex child from overflowing its flex allocation when
  // the SegmentedControl's natural content width exceeds the available space.
  switcherFlex: {
    flex: 1,
    minWidth: 0,
  },
  // What the switch gets on a 360dp phone; less cuts its labels at text scale 1.2. The days take the rest,
  // so four chips fit in a 673dp window. A minWidth here would cut them off: Yoga adds a share on top of it.
  switcherWithDays: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 232,
  },
  // Beside the search field the days take the larger share. Days that do not fit scroll.
  // The negative margin cancels half of the chips' own top padding, which centres them on the search field.
  daySlot: {
    flex: 1.4,
    minWidth: 0,
    marginTop: -t.spacing[1],
    marginLeft: t.spacing[1],
  },
  // On a wide screen the switch or the search field stays under about 480dp,
  rowCap: {
    maxWidth: 560,
  },
  // and with the days beside it, neither one gets much over 400dp.
  rowCapWithDays: {
    maxWidth: 820,
  },
  // DC1 (Option C) — Switch / Now&Next moved into ScreenHeader's trailing slot.
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  headerIconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    // WCAG 2.5.5 / 2.5.8 minimum 44px touch target.
    minWidth: 44,
    minHeight: 44,
  },
  headerNowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderRadius: 22,
  },
  headerNowText: {
    ...typeStyle('label', 700),
    color: t.colors.accent.aqua,
  },
  pickerOffline: {
    ...typeStyle('label'),
    color: t.colors.accent.amber,
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[2],
  },
  toggleButton: {
    alignItems: 'center',
    justifyContent: 'center',
    // WCAG 2.5.5 / 2.5.8 minimum 44px touch target.
    minWidth: 44,
    minHeight: 44,
    marginBottom: t.spacing[1],
    borderRadius: t.radii.default,
  },
  toggleButtonActive: {
    backgroundColor: t.colors.aquaAlpha[12],
  },
  // Active-filter affordance: a small aqua dot on the filter toggle so a
  // collapsed-but-active filter stays discoverable.
  toggleDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: t.colors.accent.aqua,
  },
  // Stands in for viewSwitcher while search is open, so it has no vertical padding either.
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  searchRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    backgroundColor: t.colors.bg.secondary,
  },
  searchInput: {
    flex: 1,
    ...typeStyle('body'),
    // The body line height draws the text lower than the magnifier.
    lineHeight: undefined,
    color: t.colors.text.primary,
    padding: 0,
  },
  searchCancel: {
    minHeight: 44,
    justifyContent: 'center',
  },
  searchCancelText: {
    ...typeStyle('label', 600),
    color: t.colors.accent.aqua,
  },
  // One slim status line that scrolls sideways. The 6 pt padding keeps the chips' hit slop inside
  // the row and the matching negative margin gives the height back, so an empty line takes none.
  // zIndex keeps the lower hit slop above the row that overlaps it.
  statusLine: {
    marginVertical: -6,
    zIndex: 1,
  },
  // The Timeline page has no top padding, so 4 pt on each side keep the chips off the day tabs and the stage strip.
  statusLineTimeline: {
    marginVertical: -2,
  },
  statusHidden: {
    display: 'none',
  },
  // flexGrow 0 keeps the row at the chips' own height inside the page ScrollView.
  statusScroll: {
    flexGrow: 0,
  },
  statusScrollContent: {
    alignItems: 'center',
    gap: t.spacing[2],
    paddingVertical: 6,
  },
  // ScrollTopButton. Neutral, unlike the timeline's aqua Now button: going back up is never the main action.
  scrollTopButton: {
    position: 'absolute',
    width: SCROLL_TOP_SIZE,
    height: SCROLL_TOP_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.elevated,
    ...elevation.low,
  },
  zoneLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    marginTop: t.spacing[1],
  },
  filterRow: {
    paddingTop: t.spacing[1],
    paddingBottom: t.spacing[2],
  },
  filterContent: {
    paddingHorizontal: t.spacing[4],
    gap: t.spacing[2],
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    // WCAG 2.5.5 / 2.5.8 minimum 44x44px touch target (motor accessibility).
    minHeight: 44,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  // Stage chips: layout only. The pill paints on stageChipBg, a sibling behind the label,
  // because Android clips a Text that is a child of a rounded, bordered View.
  stageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    minHeight: 44,
  },
  stageChipBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  // R3 outlined-secondary variant for the "My picks" chip. The SegmentedControl
  // already holds the solid-aqua primary fill; a second solid aqua fill (the
  // old filterChipActive) violates the single-accent-fill-per-screen rule.
  // Outlined tint (aqua border + tinted bg, no solid fill) is the correct
  // secondary treatment for a non-primary toggle alongside a primary control.
  filterChipActiveTinted: {
    backgroundColor: t.colors.aquaAlpha[12],
    borderColor: t.colors.aquaAlpha[70],
  },
  filterChipText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  // Companion text style for the outlined-tinted chip variant (My picks).
  filterChipTextTinted: {
    color: t.colors.accent.aqua,
  },
  daysGoingLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    paddingTop: t.spacing[2],
  },
  genreGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  stageDotSmall: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  stageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingTop: t.spacing[2],
    paddingBottom: t.spacing[1],
  },
  stageDot: {
    width: 10,
    height: 10,
    borderRadius: t.radii.pill,
  },
  earlierRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  earlierText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  stageHeaderText: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  groupByRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingTop: t.spacing[2],
  },
  groupByLabel: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  groupByChips: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  listContent: {
    padding: t.spacing[4],
    paddingTop: t.spacing[2],
    flexGrow: 1,
  },
  separator: {
    height: t.spacing[3],
  },
  cellRow: {
    flexDirection: 'row',
    // A card with a clash chip or a long name is taller; its neighbour keeps its own height.
    alignItems: 'flex-start',
    gap: t.spacing[3],
  },
  cell: {
    flex: 1,
    minWidth: 0,
  },
  // flex:1 binds the cards FlatList / fallback ScrollView to the (overflow-clipped)
  // container so they scroll internally up to the tab bar instead of sizing to
  // content and being clipped.
  scrollBody: {
    flex: 1,
  },
  // Between the pinned header and the scroll body. Always mounted: only its colour changes, so nothing moves.
  scrollEdge: {
    height: 1,
    backgroundColor: 'transparent',
  },
  scrollEdgeShown: {
    backgroundColor: t.colors.border.light,
  },
  timelineBody: {
    // A fixed height, not flex: inside a ScrollView flex:1 resolves to 0.
    overflow: 'hidden',
  },
  fallbackScroll: {
    flexGrow: 1,
    paddingBottom: t.spacing[4],
  },
  // ── Cold-load skeleton (geometry shared with the Picks tab) ───────────────
  skeletonContent: {
    paddingTop: t.spacing[2],
  },
  skeletonDay: {
    marginTop: t.spacing[4],
    marginBottom: t.spacing[3],
  },
  skeletonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    padding: t.spacing[4],
    minHeight: 72,
    marginBottom: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  skeletonCardMain: {
    flex: 1,
    gap: t.spacing[2],
  },
}));
