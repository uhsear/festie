import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@festie/shared';
import { PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { getProviders } from '@festie/shared/services/oauth';
import { goToDiscord, startDiscordLink } from '../lib/discord';
import { useIdentities } from '../hooks/useIdentities';
import { useReauthPrompt } from '../hooks/useReauthPrompt';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { authReady, isAuthenticated } from './auth-guard';
import MessagePage from '../components/auth/MessagePage';
import Button, { buttonClasses } from '../components/ui/Button';

/**
 * Resolves with whether the visitor really has a session. authReady() trusts a persisted user without
 * asking the server, so an expired cookie would read as signed in here: probe once to be sure.
 */
async function verifiedSignedIn(): Promise<boolean> {
  await authReady();
  const { sessionChecked, checkSession } = useAuthStore.getState();
  if (!sessionChecked) await checkSession();
  return isAuthenticated();
}

/** Reads /auth/providers. Discord's start and link-ticket endpoints answer a bare 404 JSON page while it is off, so never go there then. */
function useDiscordAvailability() {
  const { data, isError, refetch } = useQuery({ queryKey: ['auth', 'providers'], queryFn: getProviders, staleTime: 5 * 60_000 });
  const state = data ? (data.discord != null ? 'on' : 'off') : isError ? 'failed' : 'loading';
  return { state, retry: () => void refetch() } as const;
}

function ProvidersFailed({ retry }: { retry: () => void }) {
  return (
    <MessagePage role="alert" title={PROVIDER_COPY.loadFailedTitle} line={PROVIDER_COPY.loadFailedLine}>
      <Button size="lg" onClick={retry}>{PROVIDER_COPY.tryAgain}</Button>
    </MessagePage>
  );
}

/** Target of the "Sign up / sign in with Discord" button in the Discord server. */
export function DiscordSigninPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const discord = useDiscordAvailability();
  const started = useRef(false);
  useEffect(() => {
    let live = true;
    void verifiedSignedIn().then((ok) => live && setSignedIn(ok));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (signedIn !== false || discord.state !== 'on' || started.current) return;
    started.current = true;
    goToDiscord('login');
  }, [signedIn, discord.state]);

  return (
    <RenderErrorBoundary name="discord-signin">
      {signedIn ? (
        <MessagePage role="status" picture="done" title={DISCORD_COPY.alreadySignedIn}>
          <Link to="/cards" className={buttonClasses({ size: 'lg' })}>
            {DISCORD_COPY.openFestie}
          </Link>
        </MessagePage>
      ) : signedIn === false && discord.state === 'off' ? (
        <MessagePage role="status" title={DISCORD_COPY.unavailableTitle} line={DISCORD_COPY.unavailable}>
          <Link to="/login" className={buttonClasses({ size: 'lg' })}>
            {DISCORD_COPY.backToSignIn}
          </Link>
        </MessagePage>
      ) : discord.state === 'failed' ? (
        <ProvidersFailed retry={discord.retry} />
      ) : (
        <MessagePage title={PROVIDER_COPY.providerLabel.discord} waiting={DISCORD_COPY.connecting} />
      )}
    </RenderErrorBoundary>
  );
}

/** Target of the "Link my existing account" button. The route guard sends signed-out users to /login first. */
export function DiscordLinkPage() {
  const navigate = useNavigate();
  const [verified, setVerified] = useState(false);
  const discord = useDiscordAvailability();
  const { data } = useIdentities();
  const identities = data?.identities ?? [];
  const { ask, reauthDialog } = useReauthPrompt({ hasPassword: data?.hasPassword !== false, linked: identities.map((i) => i.provider) });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alreadyLinked = identities.some((i) => i.provider === 'discord');
  const started = useRef(false);
  const attempt = useRef<AbortController | null>(null);
  useEffect(() => () => attempt.current?.abort(), []);

  // The route guard trusts a persisted user; an expired cookie would leave this page failing with 401s, so send that visitor to sign in.
  useEffect(() => {
    let live = true;
    void verifiedSignedIn().then((ok) => {
      if (!live) return;
      if (ok) setVerified(true);
      else void navigate({ to: '/login', search: { next: '/discord/link' }, replace: true });
    });
    return () => {
      live = false;
    };
  }, [navigate]);

  const link = async () => {
    setBusy(true);
    setError('');
    const { signal } = (attempt.current = new AbortController());
    try {
      await startDiscordLink(ask, signal);
    } catch (err) {
      setError(mapErrorToUserMessage(err, DISCORD_COPY.failedLine));
    } finally {
      setBusy(false);
    }
  };

  // Start once the sign-in methods are known, so the re-auth prompt matches the account (password or provider only).
  useEffect(() => {
    if (!verified || !data || discord.state !== 'on' || alreadyLinked || started.current) return;
    started.current = true;
    void link();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per page visit
  }, [verified, data, discord.state, alreadyLinked]);

  return (
    <RenderErrorBoundary name="discord-link">
      {alreadyLinked ? (
        <MessagePage role="status" title={PROVIDER_COPY.linked(PROVIDER_COPY.providerLabel.discord)} line={DISCORD_COPY.alreadyLinked}>
          <Link to="/account" className={buttonClasses({ size: 'lg' })}>
            {DISCORD_COPY.openFestie}
          </Link>
        </MessagePage>
      ) : discord.state === 'off' ? (
        <MessagePage role="status" title={DISCORD_COPY.unavailableTitle} line={DISCORD_COPY.unavailable}>
          <Link to="/account" className={buttonClasses({ size: 'lg' })}>
            {DISCORD_COPY.openFestie}
          </Link>
        </MessagePage>
      ) : discord.state === 'failed' ? (
        <ProvidersFailed retry={discord.retry} />
      ) : (
        // One page for "Link Discord" and its failure, so the button keeps the focus.
        <MessagePage role={error ? 'alert' : undefined} title={error ? DISCORD_COPY.failedTitle : DISCORD_COPY.link} line={error || DISCORD_COPY.roleNotice}>
          <Button size="lg" isLoading={busy} disabled={!verified || discord.state !== 'on'} onClick={() => void link()}>
            {error ? PROVIDER_COPY.tryAgain : DISCORD_COPY.link}
          </Button>
          {/* Only a real page load replaces a load of Discord that already started. After a failure none is on its way. */}
          <Link to="/account" reloadDocument={!error} onClick={() => attempt.current?.abort()} className={buttonClasses({ variant: 'secondary', size: 'lg' })}>
            {DISCORD_COPY.notNow}
          </Link>
        </MessagePage>
      )}
      {reauthDialog}
    </RenderErrorBoundary>
  );
}
