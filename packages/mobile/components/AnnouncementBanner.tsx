import { useEffect, useLayoutEffect, useState } from 'react';
import { AccessibilityInfo, AppState, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAnnouncementStore, useFestivalDataStore } from '@festie/shared/stores';
import { announcementTarget, pickBannerAnnouncement } from '@festie/shared/utils';
import type { FestivalAnnouncement } from '@festie/shared/types';
import { ANNOUNCEMENT_COPY } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { leaveSheet, openScreen } from '../lib/leaveSheet';
import { pushTargetHref } from '../lib/pushRoutes';
import Button from './Button';
import Notice from './Notice';

interface AnnouncementBannerProps {
  /** Pad for the status bar. False when a bar above (Offline or SOS) already does. */
  padTop: boolean;
  /** Reports whether the banner is showing, so the chrome applies the top inset once. */
  onActiveChange?: (active: boolean) => void;
}

const BODY_LINES = 2;
// Expanded body scrolls inside this share of the window, so a long announcement cannot cover the screen.
const EXPANDED_BODY_MAX_SHARE = 0.25;

/** The announcement text column. Keyed by id at the call site, so a new announcement starts collapsed. */
function AnnouncementText({ a, kicker, label }: { a: FestivalAnnouncement; kicker: string; label: string }) {
  const s = useStyles();
  const { height: windowHeight } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const [measuredLines, setMeasuredLines] = useState(0);
  const canExpand = measuredLines > BODY_LINES;
  const readLabel = expanded ? ANNOUNCEMENT_COPY.banner.readLess : ANNOUNCEMENT_COPY.banner.readMore;

  return (
    <View>
      {/* Label the text group, not the row, so iOS keeps Read more, Open and Dismiss focusable. */}
      <View accessible accessibilityRole="summary" accessibilityLabel={label}>
        <Text style={s.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {a.title}
        </Text>
        <Text style={s.kicker} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {kicker}
        </Text>
        {expanded ? (
          <ScrollView style={{ maxHeight: windowHeight * EXPANDED_BODY_MAX_SHARE }} nestedScrollEnabled>
            <Text style={s.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {a.body}
            </Text>
          </ScrollView>
        ) : (
          <Text style={s.text} numberOfLines={BODY_LINES} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {a.body}
          </Text>
        )}
      </View>
      {/* iOS reports only the clamped lines, so count them on an unclamped hidden copy. */}
      <Text
        style={[s.text, s.measure]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        onTextLayout={(e) => setMeasuredLines(e.nativeEvent.lines.length)}
      >
        {a.body}
      </Text>
      {canExpand ? (
        <Button
          label={readLabel}
          variant="utility"
          size="sm"
          style={s.readMore}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          onPress={() => setExpanded((v) => !v)}
          accessibilityState={{ expanded }}
        />
      ) : null}
    </View>
  );
}

/**
 * App-wide "From Festie" banner for admin announcements, mounted at the root under
 * the SOS banner. Shows the newest urgent (else newest) announcement the user has
 * not dismissed on this device. Reloads when the festival changes and when the app
 * returns to the foreground.
 */
export default function AnnouncementBanner({ padTop, onActiveChange }: AnnouncementBannerProps) {
  const t = useTokens();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const festivalId = useFestivalDataStore((st) => st.currentFestivalId);
  const items = useAnnouncementStore((st) => st.items);
  const dismissed = useAnnouncementStore((st) => st.dismissed);
  const load = useAnnouncementStore((st) => st.load);
  const dismiss = useAnnouncementStore((st) => st.dismiss);

  useEffect(() => {
    void load(festivalId);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load(festivalId);
    });
    return () => sub.remove();
  }, [festivalId, load]);

  const a = pickBannerAnnouncement(items, dismissed);
  const active = a !== null;
  const id = a?.id;
  const kicker = a ? ANNOUNCEMENT_COPY.banner.kicker(a.severity) : '';
  const label = a ? ANNOUNCEMENT_COPY.banner.label(kicker, a.title, a.body) : '';

  // A layout effect, so the header below takes or gives back the top inset in the same frame.
  useLayoutEffect(() => {
    onActiveChange?.(active);
    return () => onActiveChange?.(false);
  }, [active, onActiveChange]);

  // Announce once per new id, not on every re-render.
  useEffect(() => {
    if (id) AccessibilityInfo.announceForAccessibility(label);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- announce once per new id; label derives from the same announcement
  }, [id]);

  if (!a) return null;
  const urgent = a.severity === 'urgent';

  return (
    <View style={[s.banner, { paddingTop: (padTop ? insets.top : 0) + t.spacing[2] }]}>
      <Notice
        sign={(size, color) => <Ionicons name={urgent ? 'warning-outline' : 'megaphone-outline'} size={size} color={color} />}
        tone={urgent ? 'failed' : 'info'}
        action={
          a.screen !== 'home' ? (
            <Button
              label={ANNOUNCEMENT_COPY.banner.open}
              variant="utility"
              size="sm"
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              onPress={() =>
                leaveSheet(() => {
                  openScreen(router, pushTargetHref(announcementTarget(a)));
                  dismiss(a.id);
                })
              }
            />
          ) : null
        }
        onClose={() => dismiss(a.id)}
        closeLabel={ANNOUNCEMENT_COPY.banner.dismiss}
      >
        <AnnouncementText key={a.id} a={a} kicker={kicker} label={label} />
      </Notice>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // The page ground around the card, up behind the status bar.
  banner: {
    paddingHorizontal: t.spacing[3],
    backgroundColor: t.colors.bg.primary,
  },
  kicker: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  title: {
    ...typeStyle('label', 700),
    color: t.colors.text.primary,
  },
  text: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
  },
  measure: {
    position: 'absolute',
    left: 0,
    right: 0,
    opacity: 0,
  },
  readMore: {
    alignSelf: 'flex-start',
    marginTop: t.spacing[2],
  },
}));
