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
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('Allow saves enabled=true, then finishes', async () => {
    setEnabled.mockResolvedValue({ enabled: true });
    const onDone = vi.fn();
    render(<DiscordConsentDialog open onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
    expect(setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('Not now saves nothing', async () => {
    const onDone = vi.fn();
    render(<DiscordConsentDialog open onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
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
