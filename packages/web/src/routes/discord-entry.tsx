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
import AuthLayout from '../components/auth/AuthLayout';
import Button from '../components/ui/Button';

// Local, not in DISCORD_COPY: the web festie-shared chunk has no byte budget left.
const UNAVAILABLE = 'Discord sign-in is not available yet. Check back soon.';
const linkClass = 'mt-3 inline-flex min-h-11 items-center text-accent-aqua underline underline-offset-2';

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
    <>
      <p role="alert" className="text-[length:var(--font-size-14)] text-text-secondary">{PROVIDER_COPY.loadFailed}</p>
      <Button variant="secondary" fullWidth className="mt-2" onClick={retry}>{PROVIDER_COPY.tryAgain}</Button>
    </>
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
      <AuthLayout subtitle="Discord">
        <div className="relative z-[1] w-full max-w-[360px] text-left">
          {signedIn ? (
            <>
              <p role="status" className="text-text-primary">{DISCORD_COPY.alreadySignedIn}</p>
              <Link to="/cards" className={linkClass}>
                {DISCORD_COPY.goHome}
              </Link>
            </>
          ) : signedIn === false && discord.state === 'off' ? (
            <>
              <p role="status" className="text-text-primary">{UNAVAILABLE}</p>
              <Link to="/login" className={linkClass}>
                {DISCORD_COPY.backToSignIn}
              </Link>
            </>
          ) : discord.state === 'failed' ? (
            <ProvidersFailed retry={discord.retry} />
          ) : (
            <p role="status" className="text-text-secondary">{DISCORD_COPY.connecting}</p>
          )}
        </div>
      </AuthLayout>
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
    try {
      await startDiscordLink(ask);
    } catch (err) {
      setError(mapErrorToUserMessage(err, DISCORD_COPY.signInFailed));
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
      <AuthLayout subtitle="Discord">
        <div className="relative z-[1] w-full max-w-[360px] text-left">
          {alreadyLinked ? (
            <>
              <p role="status" className="text-text-primary">{DISCORD_COPY.alreadyLinked}</p>
              <Link to="/account" className={linkClass}>
                {DISCORD_COPY.goHome}
              </Link>
            </>
          ) : discord.state === 'off' ? (
            <>
              <p role="status" className="text-text-primary">{UNAVAILABLE}</p>
              <Link to="/account" className={linkClass}>
                {DISCORD_COPY.goHome}
              </Link>
            </>
          ) : discord.state === 'failed' ? (
            <ProvidersFailed retry={discord.retry} />
          ) : (
            <>
              {error && <p role="alert" className="mb-3 text-[var(--color-text-danger)] text-[length:var(--font-size-14)]">{error}</p>}
              <p className="mb-3 text-sm text-text-secondary">{DISCORD_COPY.roleNotice}</p>
              <Button variant="primary" fullWidth isLoading={busy} disabled={!verified || discord.state !== 'on'} onClick={() => void link()}>
                {DISCORD_COPY.link}
              </Button>
            </>
          )}
        </div>
        {reauthDialog}
      </AuthLayout>
    </RenderErrorBoundary>
  );
}
