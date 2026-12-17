import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { goToDiscord, startDiscordLink } from '../lib/discord';
import { useIdentities } from '../hooks/useIdentities';
import { useReauthPrompt } from '../hooks/useReauthPrompt';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { authReady, isAuthenticated } from './auth-guard';
import AuthLayout from '../components/auth/AuthLayout';
import Button from '../components/ui/Button';

/** Target of the "Sign up / sign in with Discord" button in the Discord server. */
export function DiscordSigninPage() {
  const [signedIn, setSignedIn] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Wait for the stored session to load: a signed-in user must not be sent to Discord again.
    void authReady().then(() => (isAuthenticated() ? setSignedIn(true) : goToDiscord('login')));
  }, []);

  return (
    <RenderErrorBoundary name="discord-signin">
      <AuthLayout subtitle="Discord">
        <div className="relative z-[1] w-full max-w-[360px] text-left">
          {signedIn ? (
            <>
              <p role="status" className="text-text-primary">{DISCORD_COPY.alreadySignedIn}</p>
              <Link to="/cards" className="mt-3 inline-flex min-h-11 items-center text-accent-aqua underline underline-offset-2">
                {DISCORD_COPY.goHome}
              </Link>
            </>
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
  const { data } = useIdentities();
  const identities = data?.identities ?? [];
  const { ask, reauthDialog } = useReauthPrompt({ hasPassword: data?.hasPassword !== false, linked: identities.map((i) => i.provider) });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alreadyLinked = identities.some((i) => i.provider === 'discord');
  const started = useRef(false);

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
    if (!data || alreadyLinked || started.current) return;
    started.current = true;
    void link();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per page visit
  }, [data, alreadyLinked]);

  return (
    <RenderErrorBoundary name="discord-link">
      <AuthLayout subtitle="Discord">
        <div className="relative z-[1] w-full max-w-[360px] text-left">
          {alreadyLinked ? (
            <>
              <p role="status" className="text-text-primary">{DISCORD_COPY.alreadyLinked}</p>
              <Link to="/account" className="mt-3 inline-flex min-h-11 items-center text-accent-aqua underline underline-offset-2">
                {DISCORD_COPY.goHome}
              </Link>
            </>
          ) : (
            <>
              {error && <p role="alert" className="mb-3 text-[var(--color-text-danger)] text-[length:var(--font-size-14)]">{error}</p>}
              <Button variant="primary" fullWidth isLoading={busy} onClick={() => void link()}>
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
