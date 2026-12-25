import type { ReactElement, ReactNode } from 'react';
import { Text, View, type ViewProps } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_TAB_STROKE, FESTIE_ICON_VIEWBOX } from '@festie/shared/brand';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppPressable from './AppPressable';

export type NoticeTone = 'info' | 'done' | 'wait' | 'failed';

interface NoticeProps extends Omit<ViewProps, 'children'> {
  /** Draws the sign: `(size, color) => <Sign size={size} color={color} />`. It alone takes the colour of the tone. */
  sign?: (size: number, color: string) => ReactElement;
  tone?: NoticeTone;
  title?: string;
  text?: string;
  /** One quiet pill. It drops under the words when they leave it no room. */
  action?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  /** No ground, line, padding or corner: for a notice inside a card. */
  flat?: boolean;
  /** Takes the place of `title` and `text`, for words that need their own live region or press. */
  children?: ReactNode;
}

/** The X of a notice, drawn with the line of Festie's own signs. */
export function CloseSign() {
  const t = useTokens();
  return (
    <Svg
      width={t.iconSize.md}
      height={t.iconSize.md}
      viewBox={FESTIE_ICON_VIEWBOX}
      fill="none"
      stroke={t.colors.text.secondary}
      strokeWidth={FESTIE_ICON_TAB_STROKE}
      strokeLinecap="round"
      accessible={false}
      importantForAccessibility="no"
    >
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

/** One sentence about the app or the festival: a sign, words, at most one action and Close. */
export default function Notice({
  sign,
  tone = 'info',
  title,
  text,
  action,
  onClose,
  closeLabel = 'Close',
  flat = false,
  children,
  style,
  ...rest
}: NoticeProps) {
  const t = useTokens();
  const s = useStyles();
  const ink = {
    info: t.colors.accent.aqua,
    done: t.colors.accent.aqua,
    wait: t.colors.accent.amber,
    failed: t.colors.text.danger,
  }[tone];

  return (
    <View {...rest} style={[s.row, !flat && s.ground, style]}>
      {sign ? <View style={s.sign}>{sign(t.iconSize.md, ink)}</View> : null}
      <View style={s.content}>
        <View style={s.words}>
          {children ?? (
            <>
              {title ? <Text style={s.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>{title}</Text> : null}
              {text ? <Text style={s.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>{text}</Text> : null}
            </>
          )}
        </View>
        {action}
      </View>
      {onClose ? (
        <AppPressable style={s.close} onPress={onClose} borderless accessibilityRole="button" accessibilityLabel={closeLabel}>
          <CloseSign />
        </AppPressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  ground: {
    minHeight: 60,
    // 7 and a line of 1 make the 8 of the drawing, so one line of words gives 60 exactly.
    paddingVertical: 7,
    paddingLeft: t.spacing[4],
    paddingRight: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  // The middle of the first 44 of the words and of Close.
  sign: {
    marginTop: (44 - t.iconSize.md) / 2,
    marginRight: t.spacing[3],
  },
  content: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: t.spacing[3],
  },
  // Under this basis the action goes to a row of its own.
  words: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 160,
    minHeight: 44,
    paddingVertical: 3,
    justifyContent: 'center',
  },
  title: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  text: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
