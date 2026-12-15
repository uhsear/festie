import { useEffect, useRef, useState } from 'react';
import { View, Text, Image, Alert, Linking } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { duration as motionDuration } from '@festie/shared/tokens';
import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import { useAuth } from '@festie/shared/hooks';
import { AVATAR_COPY, ACCOUNT_COPY } from '@festie/shared/constants';
import { getApiBase, mapErrorToUserMessage } from '@festie/shared/services';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { absoluteAvatarUrl, displayInitials, identityLabel } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import AppPressable from './AppPressable';
import LiveText from './LiveText';

/**
 * The one identity block on the Account screen: avatar (tap to change the
 * photo), name, @handle, email, status chips, and the upload state line.
 *
 * Wired to the shared, platform-neutral store methods:
 *   - useAuth().uploadAvatar(file) → POST /account/avatar (FormData field
 *     `avatar`), updates user.avatarUrl with rollback. The size and type check
 *     lives inside uploadAvatar, so its message reaches the error line here.
 *   - useAuth().removeAvatar()     → DELETE /account/avatar.
 *
 * Only the file-acquisition step is native-specific. expo-image-picker is loaded
 * lazily via dynamic import() so the bundle/typecheck does not hard-depend on it;
 * if the native module isn't present we surface a clear message instead of crashing.
 */

// Minimal shape of the parts of expo-image-picker we use — declared locally so
// the optional dependency does not need to be installed for typecheck to pass.
interface ImagePickerAsset {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
}
interface ImagePickerResult {
  canceled: boolean;
  assets?: ImagePickerAsset[] | null;
}
interface ImagePickerModule {
  requestMediaLibraryPermissionsAsync: () => Promise<{ granted: boolean }>;
  launchImageLibraryAsync: (options?: {
    mediaTypes?: ('images' | 'videos' | 'livePhotos')[];
    allowsEditing?: boolean;
    aspect?: [number, number];
    quality?: number;
  }) => Promise<ImagePickerResult>;
}

async function loadImagePicker(): Promise<ImagePickerModule | null> {
  try {
    // Dynamic import keeps expo-image-picker optional: the bundle/typecheck does
    // not hard-depend on it, and a missing native module degrades gracefully.
    const mod = (await import('expo-image-picker')) as unknown as {
      default?: ImagePickerModule;
    } & ImagePickerModule;
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

export default function AccountIdentityCard() {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();
  const { uploadAvatar, removeAvatar } = useAuth();
  const user = useAuthStore((s) => s.user);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const locked = busy !== null || offlineMode;
  const [error, setError] = useState<string | null>(null);
  // Set when photo access was denied, so the error line can offer Open Settings.
  const [needsSettings, setNeedsSettings] = useState(false);
  // Transient confirmation after a successful change — a quiet "Saved" beats a
  // modal Alert for a low-stakes action the user can see worked.
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimer.current) clearTimeout(savedTimer.current);
    };
  }, []);

  const avatarUrl = absoluteAvatarUrl(user?.avatarUrl, getApiBase().replace(/\/api\/v1\/?$/, ''));
  const displayName = user ? identityLabel(user) : 'Account';
  const emailVerified = !!user?.emailVerified;
  const hasEmail = !!user?.email;

  const flashSaved = () => {
    haptics.success();
    setSaved(true);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 2200);
  };

  const pickAndUpload = async () => {
    setError(null);
    setNeedsSettings(false);
    setSaved(false);
    const picker = await loadImagePicker();
    if (!picker) {
      setError(AVATAR_COPY.openFailed);
      return;
    }

    try {
      const perm = await picker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError(AVATAR_COPY.permissionDenied);
        setNeedsSettings(true);
        return;
      }

      const result = await picker.launchImageLibraryAsync({
        // SDK 52+ replaced the removed MediaTypeOptions enum with a string array.
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      if (!asset) return;
      setBusy('upload');
      // Expo's fetch rejects RN's { uri } form part; read the bytes via expo-file-system instead.
      const file = new File(asset.uri);
      await uploadAvatar({
        bytes: () => file.bytes(),
        name: asset.fileName ?? 'avatar.jpg',
        type: asset.mimeType ?? 'image/jpeg',
        size: asset.fileSize ?? null,
      });
      flashSaved();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, AVATAR_COPY.uploadFailed));
    } finally {
      setBusy(null);
    }
  };

  const confirmRemove = () => {
    Alert.alert(AVATAR_COPY.removeConfirmTitle, AVATAR_COPY.removeConfirmBody, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: AVATAR_COPY.remove,
        style: 'destructive',
        onPress: () => void handleRemove(),
      },
    ], { cancelable: true });
  };

  const handleRemove = async () => {
    setError(null);
    setNeedsSettings(false);
    setSaved(false);
    setBusy('remove');
    try {
      await removeAvatar();
      flashSaved();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, AVATAR_COPY.removeFailed));
    } finally {
      setBusy(null);
    }
  };

  const hint =
    busy === 'upload' ? AVATAR_COPY.uploading : busy === 'remove' ? AVATAR_COPY.removing : AVATAR_COPY.rules;

  const Container = reduceMotion ? View : Animated.View;

  return (
    <Container entering={reduceMotion ? undefined : FadeInDown.duration(motionDuration.slow)} style={styles.identity}>
      <AppPressable
        onPress={() => void pickAndUpload()}
        disabled={locked}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={avatarUrl ? AVATAR_COPY.change : AVATAR_COPY.add}
        accessibilityState={{ disabled: locked }}
        style={styles.avatarTap}
      >
        {avatarUrl ? (
          <Image
            source={{ uri: avatarUrl }}
            style={styles.avatar}
            accessibilityIgnoresInvertColors
            accessibilityLabel={`${displayName} avatar`}
          />
        ) : (
          <View style={styles.avatarFallback}>
            <Text style={styles.avatarInitials} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {displayInitials(user)}
            </Text>
          </View>
        )}
        {/* Camera affordance badge so it reads as tappable. */}
        <View style={styles.camBadge}>
          <Ionicons name="camera" size={t.iconSize.xs} color={t.colors.text.onLightAccent} />
        </View>
      </AppPressable>

      <View style={styles.identityText}>
      {/* Only the name block is one accessible group; the hint, messages and Remove photo stay reachable. */}
      <View
        style={styles.identityGroup}
        accessible
        accessibilityRole="summary"
        accessibilityLabel={`Signed in as ${displayName}${user?.username ? `, at ${user.username}` : ''}${
          hasEmail ? `, email ${emailVerified ? 'verified' : 'not verified'}` : ''
        }`}
      >
        <Text style={styles.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {displayName}
        </Text>
        {user?.username ? (
          <Text style={styles.handle} numberOfLines={1}>
            @{user.username}
          </Text>
        ) : null}
        {hasEmail ? (
          <View style={styles.identityMeta}>
            {/* Sacrificial NBSP absorbs Android's final-glyph under-measurement
                without rendering the visible punctuation used by the old sentinel. */}
            <Text style={styles.email} numberOfLines={2}>
              {`${user?.email} `}
            </Text>
          </View>
        ) : null}
        <View style={styles.chips}>
          {hasEmail ? (
            <View
              style={[styles.chip, emailVerified ? styles.chipVerified : styles.chipUnverified]}
              accessible accessibilityRole="text"
              accessibilityLabel={emailVerified ? 'Email verified' : 'Email not verified'}
            >
              <Ionicons
                name={emailVerified ? 'checkmark-circle' : 'alert-circle'}
                size={t.iconSize.xs}
                color={emailVerified ? t.colors.status.verified : t.colors.accent.amber}
                style={styles.chipIcon}
              />
              <Text
                style={[styles.chipText, emailVerified ? styles.chipTextVerified : styles.chipTextUnverified]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                numberOfLines={1}
              >
                {emailVerified ? ACCOUNT_COPY.verified : ACCOUNT_COPY.unverified}
              </Text>
            </View>
          ) : null}
          {isAdmin ? (
            <View style={[styles.chip, styles.chipAdmin]} accessible accessibilityRole="text" accessibilityLabel="Administrator">
              <Ionicons name="shield-half" size={t.iconSize.xs} color={t.colors.accent.aqua} style={styles.chipIcon} />
              <Text style={[styles.chipText, styles.chipTextAdmin]} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>
                Admin
              </Text>
            </View>
          ) : null}
        </View>
      </View>

        <View style={styles.photoLine}>
          {saved ? (
            <View style={styles.savedRow}>
              <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.savedIcon} />
              <LiveText kind="status" style={styles.savedText}>Saved</LiveText>
            </View>
          ) : (
            <Text style={styles.hint} accessibilityLiveRegion="polite">
              {hint}
            </Text>
          )}
        </View>
        {error ? (
          <LiveText style={styles.error}>{error}</LiveText>
        ) : null}
        {needsSettings ? (
          <AppPressable
            onPress={() => void Linking.openSettings()}
            accessibilityRole="button"
            accessibilityLabel={AVATAR_COPY.openSettings}
            style={styles.removeBtn}
          >
            <Text style={styles.settingsText}>{AVATAR_COPY.openSettings}</Text>
          </AppPressable>
        ) : null}
        {avatarUrl ? (
          <AppPressable
            onPress={confirmRemove}
            disabled={locked}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={AVATAR_COPY.remove}
            accessibilityState={{ disabled: locked }}
            style={styles.removeBtn}
          >
            <Text style={styles.removeText}>{`${AVATAR_COPY.remove} `}</Text>
          </AppPressable>
        ) : null}
      </View>
    </Container>
  );
}

const useStyles = makeStyles((t) => ({
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[4],
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
  },
  avatarTap: {
    width: 64,
    height: 64,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: t.colors.bg.primary,
  },
  avatarInitials: {
    ...typeStyle('title'),
    color: t.colors.accent.aqua,
  },
  avatarFallback: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.bg.primary,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  camBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.accent.aqua,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: t.colors.bg.secondary,
  },
  identityText: {
    flex: 1,
    gap: t.spacing[1],
  },
  identityGroup: {
    gap: t.spacing[1],
  },
  name: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  handle: {
    ...typeStyle('body'),
    color: t.colors.accent.aqua,
  },
  identityMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  email: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: t.spacing[2],
    paddingVertical: 3,
    borderRadius: t.radii.pill,
    borderWidth: 1,
  },
  chipIcon: {
    marginRight: 4,
  },
  chipText: {
    ...typeStyle('micro'),
  },
  chipVerified: {
    backgroundColor: t.colors.status.verifiedBg,
    borderColor: t.colors.status.verifiedBg,
  },
  chipTextVerified: {
    color: t.colors.status.verified,
  },
  chipUnverified: {
    backgroundColor: t.colors.amberAlpha[12],
    borderColor: t.colors.amberAlpha[20],
  },
  chipTextUnverified: {
    color: t.colors.accent.amber,
  },
  chipAdmin: {
    backgroundColor: t.colors.aquaAlpha[10],
    borderColor: t.colors.aquaAlpha[20],
  },
  chipTextAdmin: {
    color: t.colors.accent.aqua,
  },
  photoLine: {
    marginTop: t.spacing[1],
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  savedIcon: {
    marginRight: 4,
  },
  savedText: {
    ...typeStyle('caption'),
    color: t.colors.status.verified,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  removeBtn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
  },
  settingsText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  removeText: {
    ...typeStyle('label'),
    color: t.colors.text.danger,
  },
}));
