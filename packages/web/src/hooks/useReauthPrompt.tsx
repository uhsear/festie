import React, { useCallback, useEffect, useRef, useState } from 'react';
import { REAUTH_COPY, type ReauthBody } from '@festie/shared/services/reauth';
import { PROVIDER_COPY } from '@festie/shared/constants';
import type { ProviderName } from '@festie/shared/types';
import PromptDialog from '../components/ui/PromptDialog';
import Dialog from '../components/ui/Dialog';
import { trackReauthPrompt } from '../components/ui/ConfirmDialog';
import ProviderButtons from '../components/auth/ProviderButtons';
import { discordReauthPopup } from '../lib/discord';

type Answer = string | ReauthBody | null;


interface ReauthPromptOptions {
  /** False for a provider-only account: the dialog asks for a Google or Apple sign-in instead. */
  hasPassword?: boolean;
  /** Providers the user linked; names them in the dialog text. */
  linked?: ProviderName[];
}

/**
 * Re-auth prompt for `withReauth`. `ask()` resolves with the typed password, a
 * provider token body for a provider-only account, or `null` when the user cancels.
 * Render `reauthDialog` once. `askPassword` is the same function under its older name.
 */
export function useReauthPrompt({ hasPassword = true, linked }: ReauthPromptOptions = {}) {
  const [open, setOpen] = useState(false);
  const resolver = useRef<((value: Answer) => void) | null>(null);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (!open) return;
    trackReauthPrompt(1);
    return () => trackReauthPrompt(-1);
  }, [open]);

  // Aborts the open Discord popup wait when the prompt settles or is cancelled.
  const discordAbort = useRef<AbortController | null>(null);

  // A prompt that unmounts mid-wait must not keep listening: a late code would redeem into an orphaned withReauth.
  useEffect(() => () => discordAbort.current?.abort(), []);

  const settle = useCallback((value: Answer) => {
    discordAbort.current?.abort();
    discordAbort.current = null;
    resolver.current?.(value);
    resolver.current = null;
    setOpen(false);
  }, []);

  const ask = useCallback(
    (message?: string) =>
      new Promise<Answer>((resolve) => {
        resolver.current?.(null);
        resolver.current = resolve;
        setError(message);
        setOpen(true);
      }),
    [],
  );

  const onOpenChange = (next: boolean) => {
    if (!next) settle(null);
  };

  const label = (linked?.length ? linked : (['google', 'apple'] as const))
    .map((p) => PROVIDER_COPY.providerLabel[p])
    .join(' or ');

  // Discord confirms in a popup that returns a one-time code; `withReauth` redeems it.
  const confirmWithDiscord = async () => {
    discordAbort.current?.abort();
    const controller = new AbortController();
    discordAbort.current = controller;
    const wait = discordReauthPopup(controller.signal);
    // Only a blocked popup rejects, and it does so at once. Past that the button frees, so a popup closed on
    // discord.com does not leave it stuck until the wait expires; a second click replaces the first wait.
    await Promise.race([wait, Promise.resolve(null)]);
    void wait.then((body) => {
      if (body) settle(body);
    });
  };
  const discordLinked = linked?.includes('discord') === true;

  const reauthDialog = hasPassword ? (
    <PromptDialog
      open={open}
      onOpenChange={onOpenChange}
      title={REAUTH_COPY.title}
      description={REAUTH_COPY.body}
      placeholder={REAUTH_COPY.label}
      confirmLabel={REAUTH_COPY.button}
      inputType="password"
      error={error}
      onConfirm={(value) => settle(value)}
      footer={discordLinked ? <ProviderButtons mode="reauth" only={['discord']} onDiscord={confirmWithDiscord} /> : undefined}
    />
  ) : (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={REAUTH_COPY.title}
      description={PROVIDER_COPY.reauthProviderBody(label)}
    >
      <ProviderButtons
        mode="reauth"
        only={linked}
        onDiscord={confirmWithDiscord}
        onCredential={(provider, { idToken, nonce, authorizationCode }) => {
          // Discord has no ID token: its button calls onDiscord instead.
          if (provider === 'discord') return;
          settle({
            provider,
            idToken,
            ...(nonce ? { nonce } : {}),
            ...(authorizationCode ? { authorizationCode } : {}),
          });
        }}
      />
    </Dialog>
  );

  return { ask, askPassword: ask, reauthDialog };
}
