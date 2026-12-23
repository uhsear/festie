import { Platform } from 'react-native';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/** Touch target floor: 44pt on iOS, 48dp on Android (mobile DESIGN.md Targets). */
export const MIN_TARGET = Platform.OS === 'android' ? 48 : 44;

/** Three pick pills share one row: above this scale "Maybe" broke in two on a small phone. */
export const PICK_FONT_SCALE = 1.2;

export const useStyles = makeStyles((t) => ({
  // R4: glass sheet surface — bg.elevated + 24px top-corner radii +
  // 1px glass.border + inset top highlight hairline.
  // RN has no backdrop-filter; the translucent surface + top-highlight
  // hairline approximate the glass edge without blur (platform limitation).
  container: {
    flex: 1,
    backgroundColor: t.colors.bg.elevated,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: t.colors.glass.border,
    // Top-highlight: a brighter top border edge simulates the glass inset.
    // We use borderTopColor to distinguish the top edge from the sides.
    borderTopColor: t.colors.border.light,
    overflow: 'hidden',
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Fixed header above the scroll body: stage, status and the two buttons, then the time.
  // Side padding matches the scroll content so the pill lines up with the name.
  headerBar: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: t.spacing[5],
    paddingBottom: t.spacing[2],
    gap: t.spacing[1],
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  headerBadges: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  headerButtons: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  headerButton: {
    width: MIN_TARGET,
    height: MIN_TARGET,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.bg.secondary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  // Loading / not-found states have no header row; close floats top-right.
  floatingClose: {
    position: 'absolute',
    right: t.spacing[4],
    zIndex: 10,
  },
  content: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    padding: t.spacing[5],
    paddingTop: t.spacing[2],
    // paddingBottom is applied at the call site via useListBottomInset (F11) so
    // the last input clears the home indicator on notched iPhones.
    gap: t.spacing[6],
  },
  intro: {
    gap: t.spacing[2],
  },
  pickGroup: {
    gap: t.spacing[3],
  },
  // One moving block, so it repeats the gap of `content`.
  belowPick: {
    gap: t.spacing[6],
  },
  artistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  artistAvatar: {
    width: 64,
    height: 64,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.secondary,
  },
  artistText: {
    flex: 1,
  },
  stagePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
  },
  // 12px caption role: the stage name is meaning-bearing text, too small at the 10px micro role.
  stageText: {
    ...typeStyle('caption', 600),
    textTransform: 'uppercase',
  },
  artist: {
    ...typeStyle('display-lg'),
    color: t.colors.text.primary,
  },
  subtitle: {
    ...typeStyle('body'),
    color: t.colors.text.muted,
  },
  time: {
    ...typeStyle('body', undefined, { tabular: true }),
    color: t.colors.text.primary,
  },
  // Artist and time on one line over the date line: a long name shortens, the time never does.
  scrolledLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
  },
  scrolledArtist: {
    flexShrink: 1,
  },
  moved: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  stageActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chip: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  chipText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  linkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  spotifySection: {
    gap: t.spacing[2],
  },
  // Keeps the link pill at its own width.
  spotifyLinkRow: {
    flexDirection: 'row',
  },
  spotifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.card,
  },
  spotifyText: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  spotifyTrack: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
  },
  panelButton: {
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.card,
  },
  spotifyEmbed: {
    borderRadius: t.radii.default,
    overflow: 'hidden',
  },
  spotifyWebView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  section: {
    gap: t.spacing[2],
  },
  sectionLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  pickLabel: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  // Reminder chips: wrap to a second line instead of cramming all five across
  // one cramped row. Each chip sizes to its label (no flex:1) and keeps a 44pt
  // touch target.
  reminderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  reminderChip: {
    minWidth: 56,
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[3],
    borderWidth: 1,
    // Unselected chips need the 3:1 input border to read as a control.
    borderColor: t.colors.border.input,
  },
  priorityButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    // WCAG 2.5.5 / 2.5.8 minimum touch target.
    minHeight: MIN_TARGET,
    // The label is centred, so side padding only matters on a small phone, where "Maybe" needs the room.
    paddingHorizontal: t.spacing[1],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[3],
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  // Locked controls (archived festival, save in flight) wear the token pair, never an opacity.
  controlLocked: {
    backgroundColor: t.colors.bg.disabled,
  },
  controlLockedText: {
    color: t.colors.text.disabled,
  },
  priorityText: {
    // Bumped from the 10px micro role to 12px (caption) for legibility — the
    // 10px picker labels were too small to read comfortably. Weight 500 is
    // passed into typeStyle so the correct SpaceGrotesk_500Medium cut is
    // selected on native (a post-spread fontWeight override is inert there).
    ...typeStyle('caption', 500),
    color: t.colors.text.muted,
    textAlign: 'center',
    flexShrink: 1,
  },
  joinBox: {
    gap: t.spacing[3],
    padding: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.overlay[2],
  },
  joinCopy: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  // Join CTA migrated to components/Button (F8).
  crewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  crewInfo: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  // Large text: the name takes the whole line and "View as" drops below it.
  crewInfoLarge: {
    flexBasis: '100%',
  },
  viewAsButton: {
    minHeight: MIN_TARGET,
    paddingHorizontal: t.spacing[2],
    justifyContent: 'center',
  },
  viewAsText: { ...typeStyle('label'), color: t.colors.accent.aqua },
  crewName: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    // Basis auto: a long name sends the priority to the next line instead of breaking letter by letter.
    flexGrow: 1,
    flexShrink: 1,
  },
  // F27: non-color priority label beside the colored dot.
  crewPriority: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  crewNoteRow: {
    gap: t.spacing[1],
    paddingVertical: t.spacing[2],
    borderTopWidth: 1,
    // R2 hairline: neutral white 0.08 section divider (was border.default 0.06).
    borderTopColor: t.colors.glass.border,
  },
  crewNoteName: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  crewNoteText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  statusText: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  statusWarn: {
    ...typeStyle('caption'),
    color: t.colors.accent.amber,
    flexShrink: 1,
  },
  statusFailed: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    flexShrink: 1,
  },
  statusAction: {
    minHeight: MIN_TARGET,
    minWidth: MIN_TARGET,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[2],
  },
  statusActionText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  // Read-only note: the disabled token pair, never an opacity (it would dim the border and typed text).
  noteInputLocked: {
    backgroundColor: t.colors.bg.disabled,
    color: t.colors.text.disabled,
  },
  noteInput: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    minHeight: 64,
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    // border.light (0.10) not default (0.06): the input sits on the glass
    // sheet surface and the dimmer hairline was effectively invisible.
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.input,
    textAlignVertical: 'top',
  },
}));
