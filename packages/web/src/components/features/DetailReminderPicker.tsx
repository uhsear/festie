import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useNotificationPrefsStore } from '@festie/shared/stores';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { reminderDeliveryProblem, type ReminderPermission } from '@festie/shared/utils';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { useToast } from '../../lib/toastContext';
import { cn } from '../../lib/utils';

interface Props {
  myReminder: number | undefined;
  /** True when `myReminder` is the must-see default; tapping it pins it as an explicit reminder. */
  reminderIsDefault?: boolean;
  reminderBusy: number | null | 'clear';
  onReminderClick: (minutes: number | null) => Promise<void>;
}

// Must match the server's allowed lead times (ALLOWED_REMINDER_MINUTES).
const options: Array<[number, string]> = [
  [5, '5m'],
  [10, '10m'],
  [15, '15m'],
  [30, '30m'],
  [60, '1h'],
];

const baseButtonClass =
  'flex-1 py-2.5 min-h-[44px] rounded-full text-center bg-bg-card border-2 border-border cursor-pointer transition-[background-color,border-color,scale] duration-(--duration-med) ease-(--ease-standard) text-text-primary touch-manipulation appearance-none hover:border-text-muted hover:bg-bg-card-hover press-scale focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2';

const problemLinkClass =
  'min-h-[44px] px-2 underline cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua';

export default function DetailReminderPicker({
  myReminder,
  reminderIsDefault = false,
  reminderBusy,
  onReminderClick,
}: Props) {
  const navigate = useNavigate();
  // An archived festival is read-only: the controls stay visible but disabled, and the banner says why.
  const readOnly = useFestivalReadOnly();
  const { toastError } = useToast();
  const { permissionState, unsupportedReason, requestPermission, registerToken, subscribed } = usePushNotifications();
  const setRemindersPref = useNotificationPrefsStore((s) => s.prefs.setReminders);
  const loadPrefs = useNotificationPrefsStore((s) => s.loadPrefs);

  useEffect(() => {
    loadPrefs().catch((err) => console.warn('Could not load notification preferences', err));
  }, [loadPrefs]);

  const permission: ReminderPermission =
    permissionState === 'unsupported'
      ? unsupportedReason === 'ios-needs-install'
        ? 'ios-needs-install'
        : 'unsupported'
      : permissionState;
  const problem = reminderDeliveryProblem({
    hasReminder: myReminder != null,
    permission,
    setRemindersPref,
    pushSubscribed: subscribed,
  });

  // Ask only from this button, after the user set a reminder; never on mount.
  const turnOn = async () => {
    try {
      const result = await requestPermission();
      if (result === 'granted') await registerToken();
    } catch (e) {
      toastError(e, "Couldn't turn on notifications. Try again.");
    }
  };

  return (
    <div>
      <div className="text-[length:var(--font-size-12)] font-bold uppercase tracking-[0.5px] text-text-secondary mb-2">
        Remind me before it starts
      </div>
      <div className={cn('flex gap-2', problem || reminderIsDefault ? 'mb-2' : 'mb-6')}>
        {options.map(([m, label]) => {
          const active = myReminder === m;
          const isThisBusy = reminderBusy === m;
          const anyBusy = reminderBusy !== null;
          return (
            <button
              key={m}
              className={cn(baseButtonClass, active && 'border-accent-aqua bg-[var(--color-aqua-a08)]')}
              type="button"
              aria-pressed={active ? 'true' : 'false'}
              aria-label={
                active
                  ? reminderIsDefault
                    ? `Default reminder ${label} before, click to keep it`
                    : `Reminder ${label} before, click to clear`
                  : `Remind me ${label} before`
              }
              aria-busy={isThisBusy ? 'true' : 'false'}
              disabled={anyBusy || readOnly}
              onClick={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (reminderBusy !== null) return;
                await onReminderClick(active && !reminderIsDefault ? null : m);
              }}
            >
              <div className="text-[length:var(--font-size-12)] font-bold uppercase tracking-[0.5px]">{label}</div>
            </button>
          );
        })}
      </div>
      {reminderIsDefault && (
        <div className={cn('text-xs text-text-secondary', problem ? 'mb-2' : 'mb-6')}>
          Default for must-see picks. Pick another time to change it, or{' '}
          <button type="button" className={problemLinkClass} onClick={() => void navigate({ to: '/account' })}>
            turn it off in More
          </button>
          .
        </div>
      )}
      {problem && (
        <div role="status" className="mb-6 text-xs text-accent-amber">
          {problem === 'not-enabled' && (
            <>
              Notifications are off, so this reminder can&apos;t reach you.{' '}
              <button type="button" className={problemLinkClass} onClick={() => void turnOn()}>
                Turn on
              </button>
            </>
          )}
          {problem === 'not-subscribed' && (
            <>
              This browser isn&apos;t subscribed to notifications, so this reminder can&apos;t reach you.{' '}
              <button type="button" className={problemLinkClass} onClick={() => void turnOn()}>
                Turn on
              </button>
            </>
          )}
          {problem === 'denied' &&
            `Notifications are blocked for ${window.location.host}. Allow them in your browser settings to get this reminder.`}
          {problem === 'ios-needs-install' && 'To get reminders on iPhone, add Festie to your Home Screen first.'}
          {problem === 'unsupported' &&
            (unsupportedReason === 'not-configured'
              ? "Reminders aren't set up on this server."
              : "This browser can't show reminders. Use the Festie app or another browser.")}
          {problem === 'pref-off' && (
            <>
              Set reminders are turned off in More.{' '}
              <button type="button" className={problemLinkClass} onClick={() => void navigate({ to: '/account' })}>
                Turn on in More
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
