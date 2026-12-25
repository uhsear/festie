import { HStack, Image, RoundedRectangle, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  activityBackgroundTint,
  containerBackground,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  opacity,
  padding,
  preferredColorScheme,
} from '@expo/ui/swift-ui/modifiers';
import type { OngoingCard } from '@festie/shared/utils';
import { createLiveActivity, createWidget, type LiveActivityEnvironment, type WidgetEnvironment } from 'expo-widgets';

/**
 * Festie "Now & Next" iOS Live Activity + Home-Screen Widget (expo-widgets).
 *
 * Both surfaces present the same on-device model that powers the Android ongoing
 * notification (`buildOngoingNotificationModel`), as single fields (`OngoingCard`).
 *
 * Live Activity: Lock Screen banner + Dynamic Island, driven from JS via
 * lib/liveActivity.ts (start/update/end).
 *
 * Home-screen widget: systemSmall (2x2) and systemMedium (4x2). Timeline is kept
 * current by hooks/useOngoingNotification.ts calling lib/liveActivity.ts
 * updateWidgetSnapshot() whenever the model changes, the same rhythm as the Live
 * Activity update.
 *
 * Only builds made with FESTIE_LIVE_ACTIVITY=1 carry the extension (app.config.js);
 * lib/liveActivity.ios.ts loads this file only for those builds. Loading it hands both
 * layouts to the extension as text, so an OTA changes them on such a build.
 *
 * Design: a label that says what the card means, the timer when the set is still to
 * come, then the set with its stage rail. Now is marked by a live-green dot and the
 * word (shape plus word, never colour alone). Ground is black with white text in both
 * system schemes (Stage); coral stays reserved for danger/SOS. Text sizes are fixed,
 * because iOS cuts a banner above 160 pt and a tile never grows.
 *
 * Isolated runtime: 'widget' functions cannot read module scope or the app theme, so
 * each keeps the one mirrored token value (colors.live.text) and builds its own parts.
 * nowNextWidget.test.ts keeps the value in step with the token. The widget extension
 * does not bundle Clash Display (expo-widgets has no font option), so all text uses the
 * system face, and the FESTIE name does not appear in it.
 */
interface NowNextProps extends OngoingCard {
  /** ISO target time rendered by SwiftUI as a native, live-updating timer. */
  endsAt?: string | null;
}

const NowNextActivity = (props: NowNextProps, _environment: LiveActivityEnvironment) => {
  'widget';

  // Widget-marked functions run in an isolated runtime and cannot reference
  // module-scope values. Keep the mirrored token (colors.live.text) inside the function.
  const live = '#39ff14';
  const startingNow = ', starting now';
  const isNow = props.kind === 'now';
  const isNext = props.kind === 'next';
  const endsAt = props.endsAt ? new Date(props.endsAt) : null;
  // A native timer counts up after its target, so a set in its last minute has the words and no timer.
  const startsNow = isNext && endsAt !== null && endsAt.getTime() - Date.now() < 60_000;
  const timer = startsNow ? null : endsAt;
  const label = isNow ? 'Now' : startsNow ? `Next${startingNow}` : timer ? 'Next, starts in' : 'Next';
  const quiet = opacity(0.8);

  const dot = <Image systemName="circle.fill" size={8} color={live} modifiers={[accessibilityHidden()]} />;
  const labelRow = isNow ? (
    <HStack spacing={6}>
      {dot}
      <Text modifiers={[font({ weight: 'semibold', size: 12 }), foregroundStyle(live)]}>{label}</Text>
    </HStack>
  ) : isNext ? (
    <Text modifiers={[font({ weight: 'semibold', size: 12 }), quiet]}>{label}</Text>
  ) : null;

  const card = (nameSize: number) => (
    <HStack spacing={8} modifiers={[fixedSize({ horizontal: false, vertical: true })]}>
      {props.stageColor ? (
        <RoundedRectangle cornerRadius={2} modifiers={[foregroundStyle(props.stageColor), frame({ width: 4 })]} />
      ) : null}
      <VStack alignment="leading" spacing={1}>
        <Text modifiers={[font({ weight: 'semibold', size: nameSize }), lineLimit(isNext && timer ? 1 : 2)]}>{props.name}</Text>
        {props.time ? (
          // Two texts, so a long stage name is cut and the time never is.
          <HStack spacing={0}>
            {props.stage ? <Text modifiers={[font({ size: 13 }), lineLimit(1), quiet]}>{props.stage}</Text> : null}
            <Text modifiers={[font({ size: 13 }), lineLimit(1), layoutPriority(1), quiet]}>
              {props.stage ? `, ${props.time}` : props.time}
            </Text>
          </HStack>
        ) : null}
        {props.note ? (
          <Text modifiers={[font({ size: 13 }), lineLimit(props.time ? 1 : 3), quiet]}>{props.note}</Text>
        ) : null}
      </VStack>
    </HStack>
  );

  // The island has no room for words, so its bar says them. Where the timer stands beside it, VoiceOver
  // reads the running time from the timer itself: a number in the label would soon be old.
  const mark = (spoken: string) =>
    props.stageColor ? (
      <HStack spacing={5} modifiers={[accessibilityElement('ignore'), accessibilityLabel(spoken)]}>
        {isNow ? dot : null}
        <RoundedRectangle
          cornerRadius={2}
          modifiers={[foregroundStyle(props.stageColor), frame({ width: 4, height: 18 })]}
        />
      </HStack>
    ) : (
      <Image systemName="checkmark" size={14} modifiers={[accessibilityLabel(props.name)]} />
    );
  const state = isNow ? 'Now' : 'Next';

  return {
    // Lock Screen / banner.
    banner: (
      <VStack
        alignment="leading"
        spacing={4}
        modifiers={[
          frame({ maxWidth: Infinity, alignment: 'leading' }),
          padding({ all: 14 }),
          activityBackgroundTint('black'),
          preferredColorScheme('dark'),
        ]}
      >
        {labelRow}
        {isNext && timer ? (
          <Text date={timer} dateStyle="timer" modifiers={[font({ weight: 'bold', size: 32 }), monospacedDigit()]} />
        ) : null}
        {card(isNow ? 20 : 17)}
      </VStack>
    ),
    // Dynamic Island: compact, minimal, expanded. A long time ("10:45:30") shrinks to fit beside the camera.
    compactLeading: mark(
      `${state}, ${props.name}${startsNow ? startingNow : !timer ? '' : isNow ? ', ends in' : ', starts in'}`,
    ),
    compactTrailing: timer ? (
      // A timer takes all the width it can get, which would stretch the island.
      <Text
        date={timer}
        dateStyle="timer"
        modifiers={[
          font({ weight: 'semibold', size: 15 }),
          monospacedDigit(),
          lineLimit(1),
          minimumScaleFactor(0.7),
          multilineTextAlignment('trailing'),
          frame({ maxWidth: 60, alignment: 'trailing' }),
        ]}
      />
    ) : props.time ? (
      <Text modifiers={[font({ weight: 'semibold', size: 15 }), monospacedDigit(), lineLimit(1), minimumScaleFactor(0.7)]}>
        {props.time}
      </Text>
    ) : null,
    minimal: mark(`${state}, ${props.name}, ${props.time}`),
    expandedLeading: labelRow,
    expandedTrailing: timer ? (
      <Text
        date={timer}
        dateStyle="timer"
        modifiers={[font({ weight: 'bold', size: 17 }), monospacedDigit(), multilineTextAlignment('trailing')]}
      />
    ) : null,
    expandedBottom: (
      <VStack alignment="leading" modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' })]}>
        {card(17)}
      </VStack>
    ),
  };
};

export const NowNextActivityFactory = createLiveActivity<NowNextProps>('NowNextLiveActivity', NowNextActivity);
export default NowNextActivityFactory;

// ---------------------------------------------------------------------------
// Home-screen widget layout (systemSmall + systemMedium).
//
// Uses the same NowNextProps shape as the Live Activity so a single content
// object from lib/liveActivity.ios.ts keeps both surfaces in sync. This
// home-screen widget name matches app.config.js; the Live Activity uses its own
// runtime-only name above.
// ---------------------------------------------------------------------------

const NowNextWidget = (props: NowNextProps, env: WidgetEnvironment) => {
  'widget';

  const live = '#39ff14';
  const startingNow = ', starting now';
  const isSmall = env.widgetFamily === 'systemSmall';
  const isNow = props.kind === 'now';
  const isNext = props.kind === 'next';
  const endsAt = props.endsAt ? new Date(props.endsAt) : null;
  const startsNow = isNext && endsAt !== null && endsAt.getTime() - Date.now() < 60_000;
  const timer = isNext && !startsNow ? endsAt : null;
  const quiet = opacity(0.8);
  // The meeting point needs the wide tile; what to do next always shows.
  const note = props.time && isSmall ? '' : props.note;

  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[
        frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
        // iOS 17 and later already add margins of their own.
        padding({ all: env.widgetContentMargins ? 0 : 14 }),
        containerBackground('black', 'widget'),
        preferredColorScheme('dark'),
      ]}
    >
      {isNow ? (
        <HStack spacing={6}>
          <Image systemName="circle.fill" size={8} color={live} modifiers={[accessibilityHidden()]} />
          <Text modifiers={[font({ weight: 'semibold', size: 12 }), foregroundStyle(live)]}>Now</Text>
        </HStack>
      ) : isNext ? (
        <Text modifiers={[font({ weight: 'semibold', size: 12 }), quiet]}>
          {startsNow ? `Next${startingNow}` : timer ? 'Next, starts in' : 'Next'}
        </Text>
      ) : null}
      {timer ? (
        <Text
          date={timer}
          dateStyle="timer"
          modifiers={[
            font({ weight: 'bold', size: isSmall ? 27 : 32 }),
            monospacedDigit(),
            lineLimit(1),
            minimumScaleFactor(0.7),
          ]}
        />
      ) : null}
      <HStack spacing={8} modifiers={[fixedSize({ horizontal: false, vertical: true })]}>
        {props.stageColor ? (
          <RoundedRectangle cornerRadius={2} modifiers={[foregroundStyle(props.stageColor), frame({ width: 4 })]} />
        ) : null}
        <VStack alignment="leading" spacing={1}>
          <Text
            modifiers={[font({ weight: 'semibold', size: isNow && !isSmall ? 20 : 17 }), lineLimit(timer ? 1 : isSmall ? 3 : 2)]}
          >
            {props.name}
          </Text>
          {isSmall ? (
            // A small tile has no room for both on one line.
            <VStack alignment="leading" spacing={1}>
              {props.stage ? <Text modifiers={[font({ size: 13 }), lineLimit(1), quiet]}>{props.stage}</Text> : null}
              {props.time ? <Text modifiers={[font({ size: 13 }), lineLimit(1), quiet]}>{props.time}</Text> : null}
            </VStack>
          ) : props.time ? (
            <HStack spacing={0}>
              {props.stage ? <Text modifiers={[font({ size: 13 }), lineLimit(1), quiet]}>{props.stage}</Text> : null}
              <Text modifiers={[font({ size: 13 }), lineLimit(1), layoutPriority(1), quiet]}>
                {props.stage ? `, ${props.time}` : props.time}
              </Text>
            </HStack>
          ) : null}
          {note ? (
            <Text modifiers={[font({ size: 13 }), lineLimit(props.time ? 1 : 3), quiet]}>{note}</Text>
          ) : null}
        </VStack>
      </HStack>
    </VStack>
  );
};

// The last argument shows until the app has sent its first card.
export const NowNextWidgetInstance = createWidget<NowNextProps>('NowNextActivity', NowNextWidget, {
  kind: 'none',
  name: 'Open the app to plan your sets',
  stage: '',
  stageColor: '',
  time: '',
  note: '',
});
