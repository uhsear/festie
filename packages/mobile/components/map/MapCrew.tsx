import { Text, View } from 'react-native';
import type { DockRow } from '@festie/shared/utils/mapDock';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import PressableScale from '../PressableScale';
import { LiveSpot, type OnAct } from './MapParts';

/**
 * "Sharing your spot, 40 min left" with Stop, the only place on the map that ends a share. The crew view itself is a
 * card like the others (MapDockCard).
 */
export function MapShareStrip({ row, onAct }: { row: DockRow; onAct: OnAct }) {
  const s = useStyles();
  const { button, title, value } = row;
  const stop = button?.act;
  return (
    <View style={s.strip}>
      <LiveSpot />
      <Text style={s.words}>
        {title}
        {value ? <Text style={s.strong}>{`, ${value}`}</Text> : null}
      </Text>
      {button && stop ? (
        <PressableScale style={s.stop} onPress={() => onAct(stop)} accessibilityRole="button" accessibilityLabel={button.name ?? button.label}>
          <Text style={s.strong}>{button.label}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  strip: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: t.spacing[1],
    paddingLeft: t.spacing[3],
    paddingRight: t.spacing[1],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.cardHover,
  },
  words: {
    ...typeStyle('label', 400, { brandFace: true, tabular: true }),
    flex: 1,
    color: t.colors.text.primary,
  },
  strong: {
    ...typeStyle('label', 600, { brandFace: true, tabular: true }),
    color: t.colors.text.primary,
  },
  stop: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
  },
}));
