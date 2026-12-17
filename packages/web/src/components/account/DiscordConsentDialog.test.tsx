import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';

const setEnabled = vi.fn();
vi.mock('../../hooks/useDiscordSharing', () => ({ useDiscordSharing: () => ({ setEnabled, saving: false, query: {} }) }));
const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));

import DiscordConsentDialog from './DiscordConsentDialog';

describe('DiscordConsentDialog', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the consent copy', () => {
    render(<DiscordConsentDialog open onDone={vi.fn()} />);
    expect(screen.getByText('Let people in party favors compare your picks?')).toBeInTheDocument();
    expect(screen.getByText(DISCORD_COPY.consentBody)).toBeInTheDocument();
    expect(DISCORD_COPY.consentBody).toBe(DISCORD_COPY.shareRowHelp);
    expect(screen.getByRole('button', { name: 'Allow' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Don't allow" })).toBeInTheDocument();
  });

  it('tells the user how to withdraw, that posted comparisons are deleted, and who can see them', () => {
    render(<DiscordConsentDialog open onDone={vi.fn()} />);
    expect(DISCORD_COPY.consentBody).toContain('Everyone in the server can see a comparison.');
    expect(DISCORD_COPY.consentBody).toContain('You can turn this off any time in More, under Sign-in methods.');
    expect(DISCORD_COPY.consentBody).toContain('Our bot deletes a comparison 30 days after the festival ends. If it cannot reach one, we remove it by hand.');
    expect(DISCORD_COPY.consentBody).toContain("People you blocked in Festie can't run /clash with you, but they can still read comparisons others post.");
  });

  it('discloses the festie role', () => {
    render(<DiscordConsentDialog open onDone={vi.fn()} />);
    expect(screen.getByText('Linking gives you the festie role in party favors.')).toBeInTheDocument();
  });

  it('offers Allow and Don\'t allow as the same button, with the same size and look', () => {
    render(<DiscordConsentDialog open onDone={vi.fn()} />);
    const allow = screen.getByRole('button', { name: 'Allow' });
    const deny = screen.getByRole('button', { name: "Don't allow" });
    expect(allow.className).toBe(deny.className);
    expect(allow.tagName).toBe(deny.tagName);
  });

  it('Allow saves enabled=true, then finishes', async () => {
    setEnabled.mockResolvedValue({ enabled: true });
    const onDone = vi.fn();
    render(<DiscordConsentDialog open onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
    expect(setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it("Don't allow saves nothing", async () => {
    const onDone = vi.fn();
    render(<DiscordConsentDialog open onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: "Don't allow" }));
    expect(setEnabled).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('tells the user when the save fails and still finishes', async () => {
    setEnabled.mockRejectedValue(new Error('boom'));
    const onDone = vi.fn();
    render(<DiscordConsentDialog open onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(mockToast).toHaveBeenCalledWith(expect.any(String), 'error');
  });
});
