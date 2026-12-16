import { Component, type ReactNode } from 'react';
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, ScrollView, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';
import * as Updates from 'expo-updates';
import { useUIStore } from '@festie/shared/stores';
import { describeError } from '@festie/shared/utils';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { typeStyle, useTokens, makeStyles, MAX_FONT_SCALE } from '../hooks/useTokens';
import DisplayWords from './DisplayWords';
import Button from './Button';
import BrandMark from './BrandMark';

/**
 * App-wide render error boundary — the mobile analog of the web
 * RenderErrorBoundary (packages/web/src/components/layout/RouteErrorBoundary.tsx).
 *
 * Sentry.wrap() in app/_layout.tsx reports render throws but leaves a blank
 * native screen behind. This class boundary catches render-time throws from
 * any child screen, reports them to Sentry, and shows an on-brand recovery
 * fallback (mark, heading, one sentence, one recovery button) so the user can keep
 * using the app instead of staring at a white screen. Retry resets the boundary,
 * or escapes first when the root passes onEscape (reset alone would loop on a
 * deterministic crash).
 */

interface ErrorBoundaryProps {
  children: ReactNode;
  // Optional escape hatch for a deterministic render crash: reset() alone just
  // re-renders the same crashing tree (an unbreakable retry loop). The root
  // boundary passes a handler that navigates away before resetting.
  onEscape?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Functional fallback so the on-brand styling can pull from the design tokens
 * via the useTokens hook (class components can't call hooks directly).
 */
function ErrorFallback({ error, onReset, onEscape }: { error: Error; onReset: () => void; onEscape?: () => void }) {
  const t = useTokens();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const offline = useUIStore((s) => s.offlineMode);
  // Same wording as the web boundary: say what failed, and show the support ref for a server error.
  const { kind, heading, description } = describeError(error, { offline });
  // The button must match the description above it. 'Try again' and 'Reload' errors say so; only
  // generic and not-found copy points home. A root escape navigates home before it resets.
  const leave = onEscape ?? onReset;
  const retryable = kind === 'network' || kind === 'server' || kind === 'rate-limited';
  const action = kind === 'update' ? 'Reload' : retryable ? 'Try again' : onEscape ? 'Back to the schedule' : RETRY_LABEL;
  // A fresh bundle needs a real reload; if it fails (dev client, no update), fall back to leaving.
  const onPress = kind === 'update' ? () => Updates.reloadAsync().catch(leave) : leave;
  // VoiceOver ignores the alert role, and the crash leaves its focus on nothing.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(`${heading}. ${action}`);
  }, [heading, action]);
  return (
    // Scrolls so the recovery button stays reachable at the largest font scale on a small phone.
    <ScrollView
      style={{ backgroundColor: t.colors.bg.primary }}
      contentContainerStyle={[
        styles.container,
        { padding: t.spacing[12], paddingTop: t.spacing[12] + insets.top, paddingBottom: t.spacing[12] + insets.bottom },
      ]}
      accessibilityRole="alert"
      accessibilityViewIsModal
    >
      <BrandMark />
      <Text
        style={[styles.heading, { color: t.colors.text.primary }]}
        accessibilityRole="header"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        <DisplayWords text={heading} fontSize={styles.heading.fontSize} />
      </Text>
      <Text style={[styles.description, { color: t.colors.text.secondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {kind !== 'generic'
          ? description
          : onEscape
            ? 'Go back to the schedule to keep using Festie.'
            : `Tap ${RETRY_LABEL} to give it another go.`}
      </Text>
      <Button label={action} onPress={onPress} style={{ marginTop: t.spacing[5] }} />
    </ScrollView>
  );
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    // Report to Sentry so a recovered crash still surfaces in dashboards.
    Sentry.captureException(error);
  }

  private reset = () => {
    this.setState({ error: null });
  };

  // Navigate away (via the passed handler) THEN clear the error so the recovered
  // route — not the crashing tree — renders after escape.
  private escape = () => {
    this.props.onEscape?.();
    this.reset();
  };

  render() {
    if (this.state.error) {
      return (
        <ErrorFallback error={this.state.error} onReset={this.reset} onEscape={this.props.onEscape ? this.escape : undefined} />
      );
    }
    return this.props.children;
  }
}

const useStyles = makeStyles((t) => ({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  heading: {
    ...typeStyle('heading'),
    textAlign: 'center',
  },
  description: {
    ...typeStyle('body'),
    textAlign: 'center',
    marginTop: t.spacing[2],
    maxWidth: 320, // fallback copy is short; fixed cap keeps it centered without a token
  },
}));
