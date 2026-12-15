import {
  View,
  Text,
  TextInput,
  ScrollView,
  type ScrollViewInstance,
  type TextInputInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import ScreenHeader from '../ScreenHeader';
import CreateCrewForm from '../CreateCrewForm';
import Button from '../Button';
import EmptyState from '../EmptyState';
import { useRef, type RefObject } from 'react';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';
import { useStyles } from './styles';
import LiveText from '../LiveText';

interface CrewNoCrewViewProps {
  error: string | null;
  /** Bad invite code from the Join field; shown under that field, not above the Create form. */
  joinError: string | null;
  formScrollStyle: StyleProp<ViewStyle>;
  handleJoin: () => void;
  inviteCode: string;
  inviteInputRef: RefObject<TextInputInstance | null>;
  notice: string | null;
  pendingStart: 'create' | 'join' | null;
  setInviteCode: (value: string) => void;
  tabBodyStyle: StyleProp<ViewStyle>;
}

export default function CrewNoCrewView({
  error,
  joinError,
  formScrollStyle,
  handleJoin,
  inviteCode,
  inviteInputRef,
  notice,
  pendingStart,
  setInviteCode,
  tabBodyStyle,
}: CrewNoCrewViewProps) {
  const styles = useStyles();
  const t = useTokens();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const keyboardInset = useKeyboardInset(() => {
    if (TextInput.State.currentlyFocusedInput()) scrollRef.current?.scrollToEnd();
  });
  return (
  // KAV is dropped: behavior='padding' is a no-op on Android and
  // behavior='height' doesn't scroll the focused field into view when it's
  // deep in the list. automaticallyAdjustKeyboardInsets handles iOS only; on
  // Android useKeyboardInset adds the keyboard height below the form and scrolls to it.
  <View style={styles.screen} testID="crew-screen">
    <ScreenHeader title="Crew" subtitle="Coordinate with friends" icon="people" />
    <ScrollView
      ref={scrollRef}
      style={tabBodyStyle}
      contentContainerStyle={formScrollStyle}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      <EmptyState
        ghostRow="crew"
        title="No crew yet"
        message="Plan with your friends. Make a crew, or join one with a code."
      />

      {/* Leaving the only crew lands here, so its notice must show here too. */}
      {notice ? (
        <LiveText kind="status" style={styles.notice} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {notice}
        </LiveText>
      ) : null}

      {error ? (
        <LiveText style={styles.error} accessibilityLiveRegion="assertive" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {error}
        </LiveText>
      ) : null}

      <CreateCrewForm autoFocus={pendingStart === 'create'} />

      <View style={styles.formGroup}>
        <Text style={styles.formLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Join with code
        </Text>
        <Text style={styles.formHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          6-character code, or paste the invite link
        </Text>
        <TextInput
          ref={inviteInputRef}
          style={styles.input}
          placeholder="K7XQ2M"
          placeholderTextColor={t.colors.text.placeholder}
          value={inviteCode}
          onChangeText={setInviteCode}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={64}
          returnKeyType="done"
          onSubmitEditing={handleJoin}
          accessibilityLabel="Invite code or link"
        />
        {joinError ? (
          <LiveText style={styles.error} accessibilityLiveRegion="assertive" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {joinError}
          </LiveText>
        ) : null}
        <Button
          label="Join with code"
          variant="secondary"
          onPress={handleJoin}
          disabled={!inviteCode.trim()}
          accessibilityHint={inviteCode.trim() ? undefined : 'Enter an invite code or link first.'}
        />
      </View>
      {keyboardInset > 0 ? <View style={{ height: keyboardInset }} /> : null}
    </ScrollView>
  </View>
  );
}
