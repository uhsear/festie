import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient } from '../../test-utils';

const updatePhotoAlbum = vi.fn();
vi.mock('@festie/shared/stores', () => ({
  useCrewStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel({ updatePhotoAlbum })),
}));
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }),
}));

import CrewPhotosCard from './CrewPhotosCard';

const SAVED = 'https://photos.app.goo.gl/saved';

function renderCard() {
  return renderWithQueryClient(<CrewPhotosCard crewId="c1" currentUrl={SAVED} />);
}

describe('CrewPhotosCard', () => {
  beforeEach(() => {
    updatePhotoAlbum.mockReset();
    updatePhotoAlbum.mockResolvedValue(undefined);
  });

  it('Cancel throws away the half-typed link', () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Edit crew photo album link' }));
    fireEvent.change(screen.getByLabelText('Shared album link'), { target: { value: 'https://half' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit crew photo album link' }));
    expect(screen.getByLabelText('Shared album link')).toHaveValue(SAVED);
  });

  it('Save sends the trimmed URL through the crew store', async () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Edit crew photo album link' }));
    fireEvent.change(screen.getByLabelText('Shared album link'), { target: { value: '  https://new.example/a  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updatePhotoAlbum).toHaveBeenCalledWith('c1', { photoAlbumUrl: 'https://new.example/a' }),
    );
  });

  it('Remove calls the store only after the confirm', async () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Edit crew photo album link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('Remove the crew album?')).toBeInTheDocument();
    expect(updatePhotoAlbum).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole('button', { name: 'Remove' });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(updatePhotoAlbum).toHaveBeenCalledWith('c1', { photoAlbumUrl: null }));
  });

  it('saves when Enter is pressed in the link field', async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(screen.getByRole('button', { name: 'Edit crew photo album link' }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(updatePhotoAlbum).toHaveBeenCalledWith('c1', { photoAlbumUrl: SAVED }));
    expect(updatePhotoAlbum).toHaveBeenCalledTimes(1);
  });

  it('sends only the remove payload after Remove is confirmed', async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(screen.getByRole('button', { name: 'Edit crew photo album link' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    const buttons = screen.getAllByRole('button', { name: 'Remove' });
    await user.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(updatePhotoAlbum).toHaveBeenCalled());
    expect(updatePhotoAlbum.mock.calls).toEqual([['c1', { photoAlbumUrl: null }]]);
  });

  it('draws the empty card as a button and takes focus back when the editor closes', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<CrewPhotosCard crewId="c1" currentUrl={null} />);
    const name = { name: 'Add a shared photo album' };
    expect(screen.getByRole('button', name)).not.toHaveClass('border-dashed');
    await user.click(screen.getByRole('button', name));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', name)).toHaveFocus();
  });
});
