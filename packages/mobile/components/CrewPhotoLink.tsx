import { useEffect, useRef, useState } from 'react';
import { View, Text, Alert, AccessibilityInfo } from 'react-native';
import AppPressable from './AppPressable';
import * as Linking from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import { useCrewStore } from '@festie/shared/stores';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import Button from './Button';
import TextField from './TextField';

interface CrewPhotoLinkProps {
  crewId: string;
  photoAlbumUrl: string | null | undefined;
  onSaved?: () => void;
  /** Archived festival: only a saved album shows, with Open and no edit control. */
  readOnly?: boolean;
}

/**
 * M6 Crew Photo Wall — Phase 1, link-out only. Festie does not host photos yet
 * (the R2 upload pipeline is deferred). This card stores a single shared-album
 * URL (Google Photos / Apple shared album, etc.) any crew member can paste and
 * everyone can open via expo-linking. Mirrors web CrewPhotosCard; writes via the
 * shared updatePhotoAlbum (member-gated PUT /crews/:id/photo-album).
 */
export default function CrewPhotoLink({ crewId, photoAlbumUrl, onSaved, readOnly = false }: CrewPhotoLinkProps) {
  const t = useTokens();
  const styles = useStyles();
  const updatePhotoAlbum = useCrewStore((s) => s.updatePhotoAlbum);

  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(photoAlbumUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  const showNotice = (message: string) => {
    setNotice(message);
    AccessibilityInfo.announceForAccessibility(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3000);
  };

  // Keep the form in sync when the crew's stored URL changes underneath us
  // (e.g. another member sets it and the crew:photo-album-updated event lands).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed the editable URL draft from the store when another member sets it (crew:photo-album-updated); can't be pure derived state because the user edits it locally before saving back.
    setUrl(photoAlbumUrl ?? '');
  }, [photoAlbumUrl]);

  const hasAlbum = !!photoAlbumUrl;
  const trimmed = url.trim();
  // Only accept https links (matches the backend schema); blank clears the link.
  const isValid = trimmed === '' || trimmed.startsWith('https://');

  const open = () => {
    if (photoAlbumUrl) Linking.openURL(photoAlbumUrl).catch(() => {});
  };

  const write = async (next: string | null, message: string) => {
    if (saving) return;
    setSaving(true);
    try {
      await updatePhotoAlbum(crewId, { photoAlbumUrl: next });
      setEditing(false);
      showNotice(message);
      onSaved?.();
    } catch {
      // Error is surfaced via the crew store.
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (!isValid) return;
    return write(trimmed || null, trimmed ? 'Crew photos updated' : 'Crew album removed');
  };

  const handleRemove = () =>
    Alert.alert('Remove the crew album?', 'Everyone in the crew loses this link. You can add it again later.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void write(null, 'Crew album removed') },
    ], { cancelable: true });

  const cancel = () => {
    setUrl(photoAlbumUrl ?? '');
    setEditing(false);
  };

  if (editing && !readOnly) {
    return (
      <View style={styles.editBox}>
        <View style={styles.editHeader}>
          <Ionicons name="images" size={t.iconSize.sm} color={t.colors.accent.aqua} />
          <Text style={styles.editTitle}>Crew photos</Text>
          <AppPressable
            onPress={cancel}
            style={styles.iconButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Cancel editing crew photos"
          >
            <Ionicons name="close" size={t.iconSize.action} color={t.colors.text.secondary} />
          </AppPressable>
        </View>
        <Text style={styles.hint}>Paste a shared album link (Google Photos, Apple shared album, etc.).</Text>
        <TextField
          style={styles.fieldFlush}
          placeholder="https://photos.app.goo.gl/…"
          value={url}
          onChangeText={setUrl}
          maxLength={2048}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="done"
          onSubmitEditing={handleSave}
          accessibilityLabel="Shared album URL"
        />
        {!isValid ? <Text style={styles.errorText}>Link must start with https://</Text> : null}
        <View style={styles.buttonRow}>
          <View style={styles.buttonFlex}>
            <Button
              label="Save"
              loading={saving}
              loadingLabel="Saving…"
              disabled={!isValid}
              onPress={handleSave}
              accessibilityLabel="Save crew photo album link"
            />
          </View>
          {hasAlbum ? (
            <Button
              label="Remove"
              variant="ghost"
              disabled={saving}
              onPress={handleRemove}
              accessibilityLabel="Remove crew photo album"
            />
          ) : null}
        </View>
      </View>
    );
  }

  const noticeText = notice ? <Text style={styles.notice}>{notice}</Text> : null;

  if (!hasAlbum) {
    if (readOnly) return null;
    return (
      <>
        <AppPressable
          style={styles.card}
          onPress={() => setEditing(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Add a shared photo album"
        >
          <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Ionicons name="images-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
          </View>
          <View style={styles.cardInfo}>
            <Text style={styles.cardLabel}>Add a shared photo album</Text>
          </View>
          <Ionicons name="add" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        </AppPressable>
        {noticeText}
      </>
    );
  }

  return (
    <>
      <View style={styles.card}>
        <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="images-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
        </View>
        <View style={styles.cardInfo}>
          <Text style={styles.cardLabel} numberOfLines={1}>
            Crew photos
          </Text>
        </View>
        <AppPressable
          onPress={open}
          style={[styles.actionButton, styles.trailing]}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Open crew photo album"
        >
          <Ionicons name="open-outline" size={t.iconSize.compact} color={t.colors.accent.aqua} />
          <Text style={styles.actionText}>Open</Text>
        </AppPressable>
        {readOnly ? null : (
          <AppPressable
            onPress={() => setEditing(true)}
            style={[styles.iconButton, styles.trailing]}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Edit crew photo album link"
          >
            <Ionicons name="pencil" size={t.iconSize.compact} color={t.colors.text.secondary} />
          </AppPressable>
        )}
      </View>
      {noticeText}
    </>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    minHeight: 56,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  rowIcon: { width: 28, alignItems: 'center' },
  // The 44pt controls reach into the row padding, so a saved album is no taller than an empty row.
  trailing: { marginVertical: -t.spacing[2] },
  cardInfo: {
    flex: 1,
  },
  cardLabel: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[2],
    // WCAG 2.5.5 / Apple HIG >=44pt — paddingHorizontal alone collapses this to
    // ~16-20px tall.
    minHeight: 44,
  },
  actionText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  editBox: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.secondary,
  },
  editHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  editTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  iconButton: {
    padding: t.spacing[1],
    // WCAG 2.5.5 / Apple HIG >=44pt touch target for these small (14-18px)
    // icon-only controls — padding alone can't reach it.
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldFlush: { marginBottom: 0 },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  buttonFlex: {
    flex: 1,
  },
  notice: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    marginTop: t.spacing[1],
  },
  errorText: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
}));
