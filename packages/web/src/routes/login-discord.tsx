import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@festie/shared';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { redeemDiscordCode } from '@festie/shared/services/oauth';
import { ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores/authStore';
import { PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { safeReturnPath } from '@festie/shared/utils';
import { useToast } from '../lib/toastContext';
import { DISCORD_POPUP_MESSAGE, handOffReauthCode, hasFreshPendingReauth } from '../lib/discord';
import { startSignedInHandoff } from '../hooks/useFestivalLoader';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import MessagePage from '../components/auth/MessagePage';
import { buttonClasses } from '../components/ui/Button';
import DiscordConsentDialog from '../components/account/DiscordConsentDialog';
import { authReady, isAuthenticated } from './auth-guard';

type View =
  | { kind: 'working' }
  | { kind: 'popup' }
  /** `linking`: a signed-in user came to link Discord, so the ways on differ. */
  | { kind: 'error'; message: string; linking: boolean }
  | { kind: 'consent'; to: string };

export default function LoginDiscordPage() {
  return (
    <RenderErrorBoundary name="login-discord">
      <LoginDiscordInner />
    </RenderErrorBoundary>
  );
}

// window.opener survives navigation, so a tab another site opened has one too. Only our own origin is the reauth popup's opener.
function isSameOriginOpener(): boolean {
  try {
    return !!window.opener && window.opener !== window && window.opener.location.origin === window.location.origin;
  } catch {
    return false;
  }
}

function LoginDiscordInner() {
  const { code, next: rawNext, popup: reauthPopup } = useSearch({ from: '/login/discord' });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<View>({ kind: 'working' });
  const started = useRef(false);

  useEffect(() => {
    // The one-time code must be redeemed once, even when React runs this effect twice.
    if (started.current) return;
    started.current = true;
    const next = safeReturnPath(rawNext) ?? undefined;

    // Keep the code out of history, the address bar and referrers.
    const url = new URL(window.location.href);
    url.searchParams.delete('code');
    window.history.replaceState(window.history.state, '', url);

    const fail = (message: string) => setView({ kind: 'error', message, linking: isAuthenticated() });

    if (!code) {
      fail(DISCORD_COPY.missingCode);
      return;
    }

    // Re-auth popup: hand the code to the window that opened us. Only our own origin may receive it.
    if (isSameOriginOpener()) {
      window.opener.postMessage({ type: DISCORD_POPUP_MESSAGE, code }, window.location.origin);
      setView({ kind: 'popup' });
      window.close();
      return;
    }

    // The Discord round trip can cost the popup its opener. The server flags a reauth landing, and a fresh marker
    // means a popup is waiting on the channel, so hand the code over unredeemed: the waiting page redeems it and
    // retries its action. A link or login landing has no flag and redeems its own code.
    if (reauthPopup && hasFreshPendingReauth() && handOffReauthCode(code)) {
      setView({ kind: 'popup' });
      window.close();
      return;
    }

    void (async () => {
      try {
        await authReady();
        // A signed-in user is linking or re-confirming. The store action only understands a sign-in, and a code is single use.
        if (isAuthenticated()) {
          const result = await redeemDiscordCode(code);
          if (result.status === 'linked') {
            void queryClient.invalidateQueries({ queryKey: ['auth', 'identities'] });
            // No toast: the page says "Discord linked", and a toast covers Allow in large text on a small phone.
            setView({ kind: 'consent', to: next ?? '/account' });
          } else if (result.status === 'needs-signup') {
            await navigate({ to: '/signup/finish', state: { ...result, next, provider: 'discord' } as never, replace: true });
          } else {
            // A sign-in answered while a session already exists: reload so the app picks up the new cookie.
            window.location.assign(result.status === 'signed-in' ? (next ?? '/cards') : (next ?? '/account'));
          }
          return;
        }
        const result = await useAuthStore.getState().redeemDiscord(code);
        if (result.status === 'needs-signup') {
          // State, not the URL: the signup token must stay out of history and logs.
          await navigate({ to: '/signup/finish', state: { ...result, next, provider: 'discord' } as never, replace: true });
          return;
        }
        startSignedInHandoff();
        if (result.reactivated) toast(ACCOUNT_REACTIVATED_MESSAGE, 'success');
        await (next ? navigate({ href: next }) : navigate({ to: '/cards' }));
      } catch (err) {
        fail(mapErrorToUserMessage(err, DISCORD_COPY.failedLine));
      }
    })();
  }, [code, rawNext, reauthPopup, navigate, queryClient, toast]);

  return (
    <>
      {view.kind === 'working' && <MessagePage title={PROVIDER_COPY.providerLabel.discord} waiting={DISCORD_COPY.signingIn} />}
      {view.kind === 'popup' && <MessagePage role="status" title={DISCORD_COPY.popupDone} line={DISCORD_COPY.popupDoneLine} />}
      {view.kind === 'error' && (
        <MessagePage role="alert" title={DISCORD_COPY.failedTitle} line={view.message}>
          {/* Both pages ask first whether Discord is on: its start address answers bare JSON while it is off. */}
          <Link to={view.linking ? '/discord/link' : '/discord/signin'} className={buttonClasses({ size: 'lg' })}>
            {PROVIDER_COPY.tryAgain}
          </Link>
          <Link to={view.linking ? '/account' : '/login'} className={buttonClasses({ variant: 'secondary', size: 'lg' })}>
            {view.linking ? DISCORD_COPY.notNow : DISCORD_COPY.backToSignIn}
          </Link>
        </MessagePage>
      )}
      {view.kind === 'consent' && (
        <>
          <MessagePage picture="done" title={PROVIDER_COPY.linked(PROVIDER_COPY.providerLabel.discord)} />
          <DiscordConsentDialog open onDone={() => void navigate({ href: view.to })} />
        </>
      )}
    </>
  );
}
