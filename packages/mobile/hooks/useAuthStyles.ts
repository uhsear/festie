import { makeStyles, typeStyle } from './useTokens';

const COLUMN = 420;

/** The frame of every screen before the app: one column on the page ground, everything on its left edge. */
export const useAuthStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary },
  inner: {
    flexGrow: 1,
    paddingTop: t.spacing[6],
    paddingBottom: t.spacing[6],
    paddingHorizontal: t.spacing[4],
    width: '100%',
    maxWidth: COLUMN + 2 * t.spacing[4],
    alignSelf: 'center',
  },
  /** A screen that ends a task: its words and buttons stand in the middle (AuthDone). */
  innerDone: { justifyContent: 'center' },
  screenLine: { ...typeStyle('heading'), color: t.colors.text.primary },
  line: { ...typeStyle('body'), color: t.colors.text.secondary, marginTop: t.spacing[2] },
  /** Starts the part under the title. */
  body: { marginTop: t.spacing[6] },
  /** Words under a field that stay while a mistake shows (`help` of TextField gives way to it). */
  hint: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary, marginTop: -t.spacing[1], marginBottom: t.spacing[4] },
  linkText: { ...typeStyle('label', 600), color: t.colors.accent.aqua, textDecorationLine: 'underline' },
  gap: { marginTop: t.spacing[4] },
}));
