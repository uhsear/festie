import { useEffect, useState } from 'react';
import { ACCOUNT_FIRST_LOAD_COPY } from '../constants/accountFirstLoadCopy';
import { mapErrorToUserMessage } from '../services/errors';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';

const RESEND_COOLDOWN_S = 30;

/**
 * The resend action of every verify-email control. `sent` is true only for a send made by this control; `error`
 * goes away once any control sends a link. `onResult` hears whether each send worked; `onFailure` gets the message
 * of one that did not, for a control that shows it outside its own render (a toast).
 */
export function useResendVerification(
  failureCopy: string = ACCOUNT_FIRST_LOAD_COPY.emailSendFailed,
  onResult?: (ok: boolean) => void,
  onFailure?: (message: string) => void,
) {
  const resendVerification = useAuthStore((s) => s.resendVerification);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const lastSend = useUIStore((s) => s.verificationSent);
  const [failure, setFailure] = useState<{ message: string; lastSend: typeof lastSend } | null>(null);
  const error = failure && failure.lastSend === lastSend ? failure.message : '';

  const resend = async () => {
    // Read before the request, so a send that another control finishes meanwhile also outdates this failure.
    const lastSendAtStart = useUIStore.getState().verificationSent;
    // A button that waits out the cooldown stays pressable, because a disabled one drops the keyboard focus.
    if (
      lastSendAtStart?.email === useAuthStore.getState().user?.email &&
      Date.now() - (lastSendAtStart?.at ?? 0) < RESEND_COOLDOWN_S * 1000
    )
      return;
    setBusy(true);
    setFailure(null);
    try {
      await resendVerification();
      setSent(true);
      onResult?.(true);
    } catch (err) {
      const message = mapErrorToUserMessage(err, failureCopy);
      setFailure({ message, lastSend: lastSendAtStart });
      onResult?.(false);
      onFailure?.(message);
    } finally {
      setBusy(false);
    }
  };

  return { busy, sent, error, resend };
}

/**
 * For a web resend button: while it waits it says so and keeps the keyboard focus, which `disabled` would drop.
 * The words stay the same for the whole wait, because a screen reader reads each change on the focused button.
 */
export const waitingProps = (cooldown: number) =>
  cooldown > 0 ? { 'aria-disabled': true, className: 'opacity-60', title: ACCOUNT_FIRST_LOAD_COPY.verifyCooldownHint } : {};

/**
 * Whether any control sent a link to the signed-in user's current address, and the seconds until the next
 * send. A new link makes the earlier one invalid, so every control waits out the same cooldown.
 */
export function useVerificationSent() {
  const email = useAuthStore((s) => s.user?.email);
  const at = useUIStore((s) => (s.verificationSent?.email === email ? s.verificationSent?.at : undefined));
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (at === undefined) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - at >= RESEND_COOLDOWN_S * 1000) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [at]);

  if (at === undefined) return { sent: false, cooldown: 0 };
  // `now` is older than a send made since the last tick, so cap the count at the full cooldown.
  const left = Math.ceil(RESEND_COOLDOWN_S - (now - at) / 1000);
  return { sent: true, cooldown: Math.min(RESEND_COOLDOWN_S, Math.max(0, left)) };
}
