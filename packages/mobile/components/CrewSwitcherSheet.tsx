import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Sentry from '@sentry/react-native';
import { router } from 'expo-router';
import { useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import {
  crewCopy,
  groupCrewsByFestival,
  memberCountLabel,
  parseInviteCode,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
import Avatar from './Avatar';
import Button from './Button';
import CreateCrewForm from './CreateCrewForm';
import SheetShell from './SheetShell';
import LiveText from './LiveText';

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

  const crews = useCrewStore((s) => s.crews);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const selectCrew = useCrewStore((s) => s.selectCrew);
  const festivals = useFestivalStore((s) => s.festivals);
  const currentFestival = useFestivalStore((s) => s.currentFestival);

  const [mode, setMode] = useState<Mode>(initialMode);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  // Every open starts fresh in the requested mode.
  useEffect(() => {
    if (!visible) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every open resets the form
    setMode(initialMode);
    setCode('');
    setCodeError(null);
  }, [visible, initialMode]);

  const groups = useMemo(
    () => groupCrewsByFestival(crews, festivals, currentFestival?.id),
    [crews, festivals, currentFestival?.id],
  );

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
    <SheetShell visible={visible} onClose={onClose} backdropLabel="Close your crews" maxHeight="85%" keyboardAvoiding>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {mode === 'create' ? 'Create a crew' : mode === 'join' ? 'Join a crew' : 'Your crews'}
      </Text>
      {mode === 'list' ? (
        <>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {groups.map((g) => (
              <View key={g.festivalId ?? 'unknown'} style={styles.group}>
                {g.label ? (
                  <Text style={styles.sectionLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {g.status === 'past' ? `${g.label} · Past` : g.label}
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
          <View style={styles.footer}>
            <Button label="Create crew" variant="secondary" onPress={() => setMode('create')} style={styles.footerButton} />
            <Button label="Join with code" variant="secondary" onPress={() => setMode('join')} style={styles.footerButton} />
          </View>
        </>
      ) : mode === 'create' ? (
        <>
          <CreateCrewForm onCreated={onClose} />
          <Button label="Back" variant="ghost" onPress={() => setMode('list')} />
        </>
      ) : (
        <>
          <Text style={styles.fieldLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Invite code or link
          </Text>
          <TextInput
            style={styles.input}
            autoFocus
            value={code}
            onChangeText={(v) => {
              setCode(v);
              setCodeError(null);
            }}
            placeholder="K7XQ2M"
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
  footerButton: {
    flex: 1,
  },
  input: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 48,
  },
  fieldLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  helper: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
}));
