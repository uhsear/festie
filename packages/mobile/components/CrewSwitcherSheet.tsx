import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Sentry from '@sentry/react-native';
import { router } from 'expo-router';
import { useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import {
  crewCopy,
  groupCrewsByFestival,
  memberCountLabel,
  mergeFestivals,
  parseInviteCode,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
import TextField from './TextField';
import Avatar from './Avatar';
import Button from './Button';
import CreateCrewForm from './CreateCrewForm';
import SheetShell from './SheetShell';
import LiveText from './LiveText';
import { crewFormStyles } from './crew/formStyles';

type Mode = 'list' | 'create' | 'join';

interface CrewSwitcherSheetProps {
  visible: boolean;
  onClose: () => void;
  initialMode?: Mode;
}

/** Switch, create or join crews. Crews are grouped by festival; past festivals say "Past" in the heading. */
export default function CrewSwitcherSheet({ visible, onClose, initialMode = 'list' }: CrewSwitcherSheetProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const largeText = useLargeText();

  const crews = useCrewStore((s) => s.crews);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const selectCrew = useCrewStore((s) => s.selectCrew);
  const festivals = useFestivalStore((s) => s.festivals);
  const archivedFestivals = useFestivalStore((s) => s.archivedFestivals);
  const currentFestival = useFestivalStore((s) => s.currentFestival);

  const [mode, setMode] = useState<Mode>(initialMode);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  // Every open starts fresh in the requested mode. The reset also runs on close, or the next open would
  // first mount the last form, whose field raises the keyboard.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every open resets the form
    setMode(initialMode);
    setCode('');
    setCodeError(null);
  }, [visible, initialMode]);

  // Keyed on `visible` alone: a festival that stays unknown after the load must not fetch again in a loop.
  useEffect(() => {
    if (!visible) return;
    const { festivals, archivedFestivals, currentFestival, loadArchivedFestivals } = useFestivalStore.getState();
    const known = new Set(mergeFestivals(festivals, archivedFestivals, currentFestival).map((f) => f.id));
    if (useCrewStore.getState().crews.some((c) => c.festivalId && !known.has(c.festivalId))) {
      loadArchivedFestivals().catch((err) => Sentry.captureException(err));
    }
  }, [visible]);

  const groups = useMemo(() => {
    const all = mergeFestivals(festivals, archivedFestivals, currentFestival);
    const list = groupCrewsByFestival(crews, all, currentFestival?.id);
    // Unnamed crews need their own heading, or they read as part of the group above.
    return list.map((g) => ({ ...g, heading: g.label ?? (list.length > 1 ? 'Other festivals' : null) }));
  }, [crews, festivals, archivedFestivals, currentFestival]);

  const join = () => {
    const parsed = parseInviteCode(code);
    if (!parsed) {
      setCodeError(crewCopy.badInviteCode);
      return;
    }
    onClose();
    router.push(`/join/${parsed}`);
  };

  const pick = (id: string) => {
    haptics.select();
    selectCrew(id).catch((err) => {
      Sentry.captureException(err);
      useUIStore.getState().showToast(crewCopy.selectFailed, { kind: 'error' });
    });
    onClose();
  };

  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel="Close" maxHeight="85%" keyboardAvoiding>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {mode === 'create' ? 'Create a crew' : mode === 'join' ? 'Join a crew' : 'Your crews'}
      </Text>
      {mode === 'list' ? (
        <>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {groups.map((g) => (
              <View key={g.festivalId ?? 'unknown'} style={styles.group}>
                {g.heading ? (
                  <Text style={styles.sectionLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {g.status === 'past' ? `${g.heading} · Past` : g.heading}
                  </Text>
                ) : null}
                {g.crews.map((c) => {
                  const selected = c.id === activeCrew?.id;
                  const members = memberCountLabel(c.memberCount ?? c.members?.length ?? 0, c.maxMembers);
                  return (
                    <AppPressable
                      key={c.id}
                      style={[styles.row, selected && styles.rowSelected]}
                      onPress={() => pick(c.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Switch to crew ${c.name}${g.label ? `, ${g.label}` : ''}${g.status === 'past' ? ', Past' : ''}, ${members}`}
                      accessibilityState={{ selected }}
                    >
                      {c.totem_emoji ? <Text style={styles.emoji}>{c.totem_emoji}</Text> : <Avatar name={c.name} size="md" />}
                      <View style={styles.rowBody}>
                        <Text style={styles.rowName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {c.name}
                        </Text>
                        <Text style={styles.rowMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {members}
                        </Text>
                      </View>
                      {selected ? (
                        <Ionicons name="checkmark" size={t.iconSize.action} color={t.colors.accent.aqua} />
                      ) : null}
                    </AppPressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
          {/* In a column flex: 1 has a zero basis, so the buttons take it only side by side. */}
          <View style={[styles.footer, largeText && styles.footerStacked]}>
            <Button label="Create crew" variant="secondary" onPress={() => setMode('create')} style={!largeText && styles.footerButton} maxFontSizeMultiplier={MAX_FONT_SCALE} />
            <Button label="Join with code" variant="secondary" onPress={() => setMode('join')} style={!largeText && styles.footerButton} maxFontSizeMultiplier={MAX_FONT_SCALE} />
          </View>
        </>
      ) : mode === 'create' ? (
        <>
          <CreateCrewForm onCreated={onClose} autoFocus />
          <Button label="Back" variant="ghost" onPress={() => setMode('list')} />
        </>
      ) : (
        <>
          <Text style={styles.fieldLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Invite code or link
          </Text>
          <TextField
            style={styles.input}
            autoFocus
            value={code}
            onChangeText={(v) => {
              setCode(v);
              setCodeError(null);
            }}
            placeholder="e.g. K7XQ2M"
            placeholderTextColor={t.colors.text.placeholder}
            maxLength={64}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={join}
            accessibilityLabel="Invite code or link"
          />
          <Text style={styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            6-character code, or paste the invite link
          </Text>
          {codeError ? (
            <LiveText style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {codeError}
            </LiveText>
          ) : null}
          <Button label="Join" onPress={join} disabled={!code.trim()} />
          <Button label="Back" variant="ghost" onPress={() => setMode('list')} />
        </>
      )}
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  title: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: t.spacing[4],
  },
  group: {
    gap: t.spacing[2],
  },
  sectionLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: 56,
    paddingVertical: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
  },
  rowSelected: {
    borderColor: t.colors.accent.aqua,
  },
  emoji: {
    ...typeStyle('title'),
  },
  rowBody: {
    flex: 1,
  },
  rowName: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowMeta: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  footer: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  footerStacked: {
    flexDirection: 'column',
  },
  footerButton: {
    flex: 1,
  },
  input: {
    marginBottom: 0,
    minHeight: 48,
  },
  fieldLabel: crewFormStyles(t).fieldLabel,
  helper: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
}));
