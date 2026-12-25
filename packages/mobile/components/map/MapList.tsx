import type { ReactNode } from 'react';
import { SectionList, Text, View, type ViewProps } from 'react-native';
import type { DockSection } from '@festie/shared/utils/mapDock';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import EndFade, { useScrollMore } from '../EndFade';
import { MapRow, type OnAct } from './MapParts';

interface MapListProps {
  sections: readonly DockSection[];
  /** The tiles. They stand over the list, but under a call for help. */
  tiles: ReactNode;
  /** Touch handlers for the part that scrolls. */
  body: ViewProps;
  onAct: OnAct;
  /** What stays under the list. */
  children?: ReactNode;
}

/**
 * Everything on the map as rows, so nobody has to aim at it. It draws only the rows near the screen, because a large
 * festival has hundreds of places.
 */
export default function MapList({ sections, tiles, body, onAct, children }: MapListProps) {
  const t = useTokens();
  const s = useStyles();
  const { more, scrollProps } = useScrollMore(true);
  const calls = sections.find((section) => section.key === 'sos');
  const rest = sections.filter((section) => section !== calls).map(({ key, title, rows }) => ({ key, title, data: rows }));
  return (
    <>
      {calls ? null : tiles}
      <View style={s.list} {...body}>
        <SectionList
          style={s.list}
          sections={rest}
          keyExtractor={(row) => row.key}
          renderItem={({ item }) => <MapRow row={item} onAct={onAct} />}
          renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
          ListHeaderComponent={
            calls ? (
              <>
                <SectionTitle>{calls.title}</SectionTitle>
                {calls.rows.map((row) => (
                  <MapRow key={row.key} row={row} onAct={onAct} />
                ))}
                <View style={s.tiles}>{tiles}</View>
              </>
            ) : undefined
          }
          // The first pass fills the tallest phone, so the dock takes its full height at once.
          initialNumToRender={18}
          stickySectionHeadersEnabled={false}
          bounces={false}
          {...scrollProps}
        />
      </View>
      <View>
        <EndFade visible={more} side="bottom" color={t.colors.bg.card} />
        {children}
      </View>
    </>
  );
}

function SectionTitle({ children }: { children: string }) {
  const s = useStyles();
  return (
    <Text style={s.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

const useStyles = makeStyles((t) => ({
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  tiles: {
    paddingTop: t.spacing[2],
  },
  title: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[2],
    paddingTop: t.spacing[3],
    paddingBottom: 2,
  },
}));
