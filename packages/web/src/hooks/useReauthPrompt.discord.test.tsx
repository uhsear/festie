import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReauthBody } from '@festie/shared/services/admin';
import type { ProviderName } from '@festie/shared/types';

const mockPopup = vi.fn();
vi.mock('../lib/discord', () => ({ discordReauthPopup: (signal?: AbortSignal) => mockPopup(signal) }));
let discordReturned = false;
vi.mock('../components/auth/ProviderButtons', () => ({
  default: ({ only, onDiscord }: { only?: string[]; onDiscord?: () => Promise<void> }) => (
    <button
      data-only={only?.join(',')}
      onClick={() => {
        void onDiscord?.().then(() => (discordReturned = true));
      }}
    >
      confirm-discord
    </button>
  ),
}));

import { useReauthPrompt } from './useReauthPrompt';

beforeEach(() => {
  discordReturned = false;
});

let ask: () => Promise<string | ReauthBody | null>;
function Harness({ hasPassword, linked }: { hasPassword: boolean; linked: ProviderName[] }) {
  const prompt = useReauthPrompt({ hasPassword, linked });
  ask = prompt.ask;
  return <>{prompt.reauthDialog}</>;
}

describe('useReauthPrompt with Discord', () => {
  it('offers Discord next to the password field when Discord is linked, and resolves with the popup code', async () => {
    mockPopup.mockResolvedValue({ provider: 'discord', code: 'c'.repeat(43) });
    render(<Harness hasPassword linked={['discord']} />);
    let result: Promise<string | ReauthBody | null>;
    act(() => {
      result = ask();
    });
    expect(await screen.findByPlaceholderText('Password')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'confirm-discord' });
    expect(button).toHaveAttribute('data-only', 'discord');
    await userEvent.click(button);
    await expect(result!).resolves.toEqual({ provider: 'discord', code: 'c'.repeat(43) });
  });

  it('does not offer Discord to a password user without a Discord link', async () => {
    render(<Harness hasPassword linked={['google']} />);
    act(() => {
      void ask();
    });
    await screen.findByPlaceholderText('Password');
    expect(screen.queryByRole('button', { name: 'confirm-discord' })).not.toBeInTheDocument();
  });

  it('keeps the prompt open when the user closes the Discord popup', async () => {
    mockPopup.mockResolvedValue(null);
    render(<Harness hasPassword={false} linked={['discord']} />);
    let settled = false;
    act(() => {
      void ask().then(() => (settled = true));
    });
    await userEvent.click(await screen.findByRole('button', { name: 'confirm-discord' }));
    expect(settled).toBe(false);
    expect(screen.getByText(/Sign in with Discord again/)).toBeInTheDocument();
  });

  it('resolves a provider-only Discord user with the popup code', async () => {
    mockPopup.mockResolvedValue({ provider: 'discord', code: 'd'.repeat(43) });
    render(<Harness hasPassword={false} linked={['discord']} />);
    let result: Promise<string | ReauthBody | null>;
    act(() => {
      result = ask();
    });
    await userEvent.click(await screen.findByRole('button', { name: 'confirm-discord' }));
    await expect(result!).resolves.toEqual({ provider: 'discord', code: 'd'.repeat(43) });
  });

  it('aborts the waiting Discord popup when the user cancels the prompt', async () => {
    let signal: AbortSignal | undefined;
    mockPopup.mockImplementation((s?: AbortSignal) => {
      signal = s;
      return new Promise(() => {});
    });
    render(<Harness hasPassword={false} linked={['discord']} />);
    let result: Promise<string | ReauthBody | null>;
    act(() => {
      result = ask();
    });
    await userEvent.click(await screen.findByRole('button', { name: 'confirm-discord' }));
    expect(signal?.aborted).toBe(false);
    await userEvent.keyboard('{Escape}');
    await expect(result!).resolves.toBeNull();
    expect(signal?.aborted).toBe(true);
  });

  it('frees the Discord button while the popup is still open, and still resolves on the code', async () => {
    let finish!: (body: ReauthBody) => void;
    mockPopup.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<Harness hasPassword={false} linked={['discord']} />);
    let result: Promise<string | ReauthBody | null>;
    act(() => {
      result = ask();
    });
    await userEvent.click(await screen.findByRole('button', { name: 'confirm-discord' }));
    await waitFor(() => expect(discordReturned).toBe(true));
    await act(async () => finish({ provider: 'discord', code: 'e'.repeat(43) }));
    await expect(result!).resolves.toEqual({ provider: 'discord', code: 'e'.repeat(43) });
  });

  it('aborts the waiting Discord popup when the prompt unmounts', async () => {
    let signal: AbortSignal | undefined;
    mockPopup.mockImplementation((s?: AbortSignal) => {
      signal = s;
      return new Promise(() => {});
    });
    const { unmount } = render(<Harness hasPassword={false} linked={['discord']} />);
    act(() => {
      void ask();
    });
    await userEvent.click(await screen.findByRole('button', { name: 'confirm-discord' }));
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
