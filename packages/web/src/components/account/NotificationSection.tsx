import { useEffect, useId, useRef, useState } from 'react';
import { Bell, BellOff, Check, SlidersHorizontal } from 'lucide-react';
import { useNotificationPrefsStore } from '@festie/shared/stores';
import {
  formatTime,
  isValidQuietWindow,
  MUST_SEE_REMINDER_OPTIONS,
  mustSeeOptionLabel,
  QUIET_HOURS_PRESETS,
  quietHoursHint,
  quietPresetLabel,
  reminderDeliveryProblem,
  type ReminderPermission,
  timeZoneCity,
  TOPIC_GLOBAL_KEY,
  visibleNotificationRows,
} from '@festie/shared/utils';
import { useNotificationTopics } from '@festie/shared/hooks';
import { NOTIFICATION_TOPIC_COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { isApiClientError } from '@festie/shared/services/api';
import { useToast } from '../../lib/toastContext';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { cn } from '../../lib/utils';
import Button from '../ui/Button';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import Switch from '../ui/Switch';
import { Card } from '../ui/Card';

function Toggle({
  label,
  ariaLabel,
  hint,
  warning,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  /** The accessible name, when the visible label alone does not tell this switch apart from another. */
  ariaLabel?: string;
  hint?: string;
  /** A problem that stops this setting from working, shown in the warning colour under the hint. */
  warning?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const warningId = `${id}-warning`;
  const describedBy = [hint ? hintId : null, warning ? warningId : null].filter(Boolean).join(' ') || undefined;
  return (
    // A label around the switch makes a tap on the text press it; the switch keeps its own aria-label.
    <label className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-sm text-text-primary">{label}</span>
        {hint ? (
          <span id={hintId} className="block text-xs text-text-muted">
            {hint}
          </span>
        ) : null}
        {warning ? (
          <span id={warningId} className="block text-xs text-accent-amber">
            {warning}
          </span>
        ) : null}
      </span>
      <Switch
        checked={checked}
        onChange={onChange}
        label={ariaLabel ?? label}
        describedBy={describedBy}
        disabled={disabled}
      />
    </label>
  );
}

// A failed save snaps the switch back; the message in the card footer can be off screen, so toast it too.
function usePrefsUpdater() {
  const { toast } = useToast();
  const updatePrefs = useNotificationPrefsStore((s) => s.updatePrefs);
  return (patch: Parameters<typeof updatePrefs>[0]) =>
    updatePrefs(patch).catch((err) => {
      console.warn('Notification prefs update failed', err);
      toast(useUIStore.getState().offlineMode ? NOTIFICATION_TOPIC_COPY.updateFailedOffline : NOTIFICATION_TOPIC_COPY.updateFailed, 'error');
    });
}

const windowLabel = (start: string, end: string) => `${formatTime(start)}–${formatTime(end)}`;

function SkeletonRows({ count }: { count: number }) {
  return (
    <SkeletonGroup className="space-y-3 py-2">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} />
      ))}
    </SkeletonGroup>
  );
}

/**
 * Per-festival notification opt-out, shown only for a festival the user joined.
 * Toggling a topic OFF mutes that topic's push for this festival only. The global
 * switch wins: when it is off, the festival switch is disabled and shows off.
 */
function FestivalTopicsSubsection({ onRetry }: { onRetry: () => void }) {
  const { toast } = useToast();
  const prefs = useNotificationPrefsStore((s) => s.prefs);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { festival, subs, error, setTopic } = useNotificationTopics();
  if (!festival) return null;

  const rows = [
    { topic: 'crew', label: NOTIFICATION_TOPIC_COPY.topicLabels.crew },
    { topic: 'schedule', label: NOTIFICATION_TOPIC_COPY.topicLabels.schedule },
  ] as const;

  return (
    <div className="mt-3 pt-3 border-t border-border">
      <h4 className="text-xs font-medium text-text-muted mb-1">Only for {festival.name}</h4>
      <p className="text-xs text-text-muted mb-1">
        Turn one off to mute it for this festival only. The switches above apply to every festival.
      </p>
      {error ? (
        <>
          <p role="alert" className="text-xs text-[var(--color-text-danger)]">
            Couldn't load settings for {festival.name}.
          </p>
          <Button variant="secondary" size="sm" onClick={onRetry} className="min-h-11">
            Try again
          </Button>
        </>
      ) : !subs ? (
        <SkeletonRows count={2} />
      ) : (
        rows.map(({ topic, label }) => {
          const globalOff = !prefs[TOPIC_GLOBAL_KEY[topic]];
          return (
            <Toggle
              key={topic}
              label={label}
              ariaLabel={`${label} for ${festival.name}`}
              hint={globalOff ? 'Off for every festival' : undefined}
              checked={!globalOff && subs[topic]}
              disabled={globalOff || offlineMode}
              onChange={(v) =>
                setTopic(topic, v).catch(() => toast(useUIStore.getState().offlineMode ? NOTIFICATION_TOPIC_COPY.updateFailedOffline : NOTIFICATION_TOPIC_COPY.updateFailed, 'error'))
              }
            />
          );
        })
      )}
    </div>
  );
}

function QuietHoursEditor({ start, end, disabled }: { start: string; end: string; disabled?: boolean }) {
  const updatePrefs = usePrefsUpdater();
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const problemId = useId();

  useEffect(() => {
    setFrom(start);
    setTo(end);
    setProblem(null);
  }, [start, end]);

  // The cue stays for a moment, so a sighted user sees the save land.
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [saved]);

  const commit = (patch: { dndStart: string; dndEnd: string }) => {
    setSaved(false);
    void updatePrefs(patch).then(() => {
      if (!useNotificationPrefsStore.getState().error) setSaved(true);
    });
  };

  const save = (nextFrom: string, nextTo: string) => {
    if (!isValidQuietWindow(nextFrom, nextTo)) {
      setProblem(nextFrom && nextTo ? "Start and end can't be the same." : 'Enter a start and end time.');
      return;
    }
    setProblem(null);
    if (nextFrom !== start || nextTo !== end) commit({ dndStart: nextFrom, dndEnd: nextTo });
  };

  return (
    <div className="pb-2">
      <div className="flex flex-wrap gap-2 mb-2">
        {QUIET_HOURS_PRESETS.map((p) => {
          const active = p.start === start && p.end === end;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => commit({ dndStart: p.start, dndEnd: p.end })}
              className={cn(
                'min-h-11 px-3 rounded-full border text-xs inline-flex items-center gap-1 disabled:opacity-60',
                active
                  ? 'border-accent-aqua bg-[var(--color-aqua-a08)] text-text-primary'
                  : 'border-border-input text-text-muted',
              )}
            >
              {active ? <Check className="w-3.5 h-3.5 text-accent-aqua" aria-hidden="true" /> : null}
              {quietPresetLabel(p)}
            </button>
          );
        })}
      </div>
      <div className="flex gap-3 text-xs text-text-muted">
        <label className="flex items-center gap-2">
          From
          <input
            type="time"
            step="900"
            value={from}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? problemId : undefined}
            disabled={disabled}
            onChange={(e) => {
              setFrom(e.target.value);
              setSaved(false);
              if (isValidQuietWindow(e.target.value, to)) save(e.target.value, to);
            }}
            onBlur={() => save(from, to)}
            className="min-h-11 px-2 rounded border border-border-input bg-bg-card text-text-primary"
          />
        </label>
        <label className="flex items-center gap-2">
          To
          <input
            type="time"
            step="900"
            value={to}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? problemId : undefined}
            disabled={disabled}
            onChange={(e) => {
              setTo(e.target.value);
              setSaved(false);
              if (isValidQuietWindow(from, e.target.value)) save(from, e.target.value);
            }}
            onBlur={() => save(from, to)}
            className="min-h-11 px-2 rounded border border-border-input bg-bg-card text-text-primary"
          />
        </label>
      </div>
      {problem ? (
        <p id={problemId} role="alert" className="text-xs text-[var(--color-text-danger)] mt-1">
          {problem}
        </p>
      ) : null}
      <p role="status" className="text-xs text-text-secondary mt-1 min-h-4 inline-flex items-center gap-1">
        {saved ? (
          <>
            <Check className="w-3.5 h-3.5 text-accent-aqua" aria-hidden="true" />
            Quiet hours saved
          </>
        ) : null}
      </p>
    </div>
  );
}

function PushSubsection({ push }: { push: PushState }) {
  const { toast, toastError } = useToast();
  const [pushBusy, setPushBusy] = useState(false);
  // A browser or push-service failure carries a raw string ("Subscription failed - no active Service Worker"), so only a server error keeps its own message.
  const toastPushError = (e: unknown, fallback: string) => toastError(isApiClientError(e) ? e : null, fallback);
  // Render nothing while the key request is in flight, so a supported browser never flashes "Not supported".
  if (push.unsupportedReason === 'not-configured' || push.checking) return null;

  const handleEnablePush = async () => {
    if (!push.isSupported) {
      if (push.unsupportedReason === 'ios-needs-install') {
        toast('Add Festie to your Home Screen first. iOS needs the installed PWA to allow notifications.', 'info');
      } else {
        toast(NOTIFICATION_TOPIC_COPY.pushUnsupported, 'error');
      }
      return;
    }
    setPushBusy(true);
    try {
      const res = await push.requestPermission();
      if (res === 'granted') {
        await push.registerToken();
        toast(NOTIFICATION_TOPIC_COPY.pushEnabled, 'success');
      } else if (res === 'denied') {
        toast(NOTIFICATION_TOPIC_COPY.pushBlocked, 'error');
      } else {
        toast(NOTIFICATION_TOPIC_COPY.pushDismissed, 'info');
      }
    } catch (e) {
      toastPushError(e, "Couldn't turn on notifications. Try again.");
    } finally {
      setPushBusy(false);
    }
  };

  // Permission already granted but no subscription (after Disable): subscribe without a prompt.
  const handleResubscribe = async () => {
    setPushBusy(true);
    try {
      await push.registerToken();
      toast(NOTIFICATION_TOPIC_COPY.pushEnabled, 'success');
    } catch (e) {
      toastPushError(e, "Couldn't turn on notifications. Try again.");
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    try {
      await push.unregisterToken();
      toast(NOTIFICATION_TOPIC_COPY.pushDisabled, 'success');
    } catch (e) {
      toastPushError(e, "Couldn't turn off notifications. Try again.");
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div className="space-y-3 pb-3 mb-3 border-b border-border">
      <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
        {push.permission === 'granted' ? (
          <Bell className="w-4 h-4" aria-hidden="true" />
        ) : (
          <BellOff className="w-4 h-4" aria-hidden="true" />
        )}
        Push notifications
      </h3>
      {push.keyError ? (
        <>
          <p className="text-sm text-text-muted" role="alert">
            Couldn't check push notifications. Check your connection, then try again.
          </p>
          <Button variant="secondary" fullWidth onClick={push.retry} className="min-h-[44px]">
            Try again
          </Button>
        </>
      ) : !push.isSupported ? (
        push.unsupportedReason === 'ios-needs-install' ? (
          <p className="text-sm text-text-muted">
            On iOS, notifications work only when Festie is installed to your Home Screen. Tap the Share button in Safari and choose <strong>Add to Home Screen</strong>, then
            open Festie from the new icon to enable notifications.
          </p>
        ) : (
          <p className="text-sm text-text-muted">
            {NOTIFICATION_TOPIC_COPY.pushUnsupported}
          </p>
        )
      ) : push.permission === 'granted' ? (
        <>
          {push.subscribed ? (
            <>
              <p className="text-sm text-text-muted">
                {NOTIFICATION_TOPIC_COPY.pushPitch}
              </p>
              <Button variant="secondary" fullWidth isLoading={pushBusy} onClick={handleDisablePush} className="min-h-[44px]">
                Turn off notifications
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-text-muted">
                Notifications are off on this browser. Turn them on to get crew and schedule alerts.
              </p>
            <Button variant="primary" fullWidth isLoading={pushBusy} onClick={handleResubscribe} className="min-h-[44px]">
              Turn on notifications
            </Button>
            </>
          )}
        </>
      ) : push.permission === 'denied' ? (
        <p className="text-sm text-text-muted">
          {NOTIFICATION_TOPIC_COPY.pushBlocked}
        </p>
      ) : (
        <>
          <p className="text-sm text-text-muted">
            {NOTIFICATION_TOPIC_COPY.pushPitch}
          </p>
          <Button variant="primary" fullWidth isLoading={pushBusy} onClick={handleEnablePush} className="min-h-[44px]">
            Turn on notifications
          </Button>
        </>
      )}
    </div>
  );
}

type PushState = ReturnType<typeof usePushNotifications>;

type MustSeeMinutes = 5 | 10 | 15 | 30 | 60;

/**
 * Per-category notification preferences plus quiet hours, backed by the shared
 * notificationPrefs store (GET/PUT /notifications/prefs). Web parity with the mobile
 * AccountNotificationPrefsSection. Followed by a per-festival topic opt-out.
 */
function PrefsSubsection({ push }: { push: PushState }) {
  const prefs = useNotificationPrefsStore((s) => s.prefs);
  const loaded = useNotificationPrefsStore((s) => s.loaded);
  const error = useNotificationPrefsStore((s) => s.error);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const loadPrefs = useNotificationPrefsStore((s) => s.loadPrefs);
  const updatePrefs = usePrefsUpdater();
  // Remounting the festival subsection re-runs its topics request.
  const [topicsAttempt, setTopicsAttempt] = useState(0);

  useEffect(() => {
    loadPrefs().catch((err) => console.warn('Notification prefs load failed', err));
  }, [loadPrefs]);

  const quietOn = !!prefs.dndStart && !!prefs.dndEnd;
  // Turning quiet hours back on restores the last stored window, else Nights.
  const lastWindow = useRef({ start: '23:00', end: '08:00' });
  if (prefs.dndStart && prefs.dndEnd) lastWindow.current = { start: prefs.dndStart, end: prefs.dndEnd };
  const win = lastWindow.current;

  // Web reminders travel by push, so the switch does nothing while this browser is not subscribed.
  const reminderPermission: ReminderPermission = push.isSupported
    ? push.permission
    : push.unsupportedReason === 'ios-needs-install'
      ? 'ios-needs-install'
      : 'unsupported';
  const reminderNeedsPush =
    !push.checking &&
    reminderDeliveryProblem({
      hasReminder: true,
      permission: reminderPermission,
      setRemindersPref: prefs.setReminders,
      pushSubscribed: push.subscribed,
    }) !== null &&
    prefs.setReminders;

  const quietHint = quietHoursHint(
    windowLabel(win.start, win.end),
    quietOn && prefs.dndTimeZone ? timeZoneCity(prefs.dndTimeZone) : null,
  );

  return (
    <div>
      <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2 mb-1">
        <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
        Notification types
      </h3>
      {!loaded && !error ? (
        <SkeletonRows count={4} />
      ) : !loaded && error ? (
        // The server's real values never arrived; default switches would show settings the user never chose.
        <Button variant="secondary" size="sm" onClick={() => loadPrefs().catch((err) => console.warn('Notification prefs load failed', err))}>
          Try again
        </Button>
      ) : (
        <>
          {offlineMode ? <p className="text-xs text-text-muted mb-1">{NOTIFICATION_TOPIC_COPY.updateFailedOffline}</p> : null}
          {visibleNotificationRows().map((row) => (
            <div key={row.key}>
              <Toggle
                label={row.label}
                hint={row.hint}
                warning={row.key === 'setReminders' && reminderNeedsPush ? 'Needs notifications on in this browser.' : undefined}
                checked={prefs[row.key]}
                disabled={offlineMode}
                onChange={(v) => void updatePrefs({ [row.key]: v })}
              />
              {row.key === 'setReminders' ? (
                <div className="flex items-center justify-between gap-3 py-2">
                  <label htmlFor="must-see-reminder" className="min-w-0">
                    <span className="block text-sm text-text-primary">{NOTIFICATION_TOPIC_COPY.mustSeeTitle}</span>
                    <span className="block text-xs text-text-muted">{NOTIFICATION_TOPIC_COPY.mustSeeHint}</span>
                  </label>
                  <select
                    id="must-see-reminder"
                    value={prefs.mustSeeReminderMinutes ?? ''}
                    disabled={offlineMode}
                    onChange={(e) =>
                      void updatePrefs({
                        mustSeeReminderMinutes: e.target.value === '' ? null : (Number(e.target.value) as MustSeeMinutes),
                      })
                    }
                    className="min-h-11 px-2 rounded border border-border-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua bg-bg-card text-sm text-text-primary disabled:opacity-60"
                  >
                    {MUST_SEE_REMINDER_OPTIONS.map((v) => (
                      <option key={v ?? 'off'} value={v ?? ''}>
                        {mustSeeOptionLabel(v)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 py-2">
            <span className="block text-sm text-text-primary">SOS from your crew</span>
            <span className="text-xs text-text-muted">{push.subscribed ? 'Always on' : 'Needs notifications on in this browser'}</span>
          </div>
          <Toggle
            label="Quiet hours"
            hint={quietHint}
            checked={quietOn}
            disabled={offlineMode}
            onChange={(v) =>
              void updatePrefs(v ? { dndStart: win.start, dndEnd: win.end } : { dndStart: null, dndEnd: null })
            }
          />
          {quietOn ? <QuietHoursEditor start={win.start} end={win.end} disabled={offlineMode} /> : null}
        </>
      )}
      {/* A failed save is toasted by usePrefsUpdater; the inline line is only for a load that never arrived. */}
      {!loaded && error ? (
        <p role="alert" className="text-xs text-[var(--color-text-danger)] mt-2">
          {error}
        </p>
      ) : null}
      {loaded ? <FestivalTopicsSubsection key={topicsAttempt} onRetry={() => setTopicsAttempt((n) => n + 1)} /> : null}
    </div>
  );
}

/** Push opt-in, per-category preferences, quiet hours and per-festival topics in one account card. */
export default function NotificationSection() {
  const push = usePushNotifications();
  return (
    <Card variant="section">
      <PushSubsection push={push} />
      <PrefsSubsection push={push} />
    </Card>
  );
}
