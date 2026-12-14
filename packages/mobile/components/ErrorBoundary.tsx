import { Component, type ReactNode } from 'react';
import { View, Text } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { typeStyle, useTokens, makeStyles } from '../hooks/useTokens';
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
 * fallback (mark, heading, one sentence, one Retry button) so the user can keep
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
function ErrorFallback({ onReset, onEscape }: { onReset: () => void; onEscape?: () => void }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View
      style={[styles.container, { backgroundColor: t.colors.bg.primary, padding: t.spacing[12] }]}
      accessibilityRole="alert"
    >
      <BrandMark />
      <Text style={[styles.heading, { color: t.colors.text.primary }]} accessibilityRole="header">
        <DisplayWords text="Something broke" fontSize={styles.heading.fontSize} />
      </Text>
      <Text style={[styles.description, { color: t.colors.text.secondary }]}>
        Tap Retry to try again. Your picks are saved on this device.
      </Text>
      <Button label="Retry" onPress={onEscape ?? onReset} style={{ marginTop: t.spacing[5] }} />
    </View>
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
        <ErrorFallback onReset={this.reset} onEscape={this.props.onEscape ? this.escape : undefined} />
      );
    }
    return this.props.children;
  }
}

const useStyles = makeStyles((t) => ({
  container: {
    flex: 1,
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
