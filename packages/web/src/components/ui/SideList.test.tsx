import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SideList from './SideList';

describe('SideList', () => {
  it('opens a view with buttons and marks the open one', async () => {
    const onSelect = vi.fn();
    render(<SideList label="Admin sections" items={[{ id: 'a', label: 'Users' }, { id: 'b', label: 'Crews' }]} current="a" onSelect={onSelect} />);
    expect(screen.getByRole('navigation', { name: 'Admin sections' })).toBeInTheDocument();
    const users = screen.getByRole('button', { name: 'Users' });
    expect(users).toHaveAttribute('aria-current', 'page');
    expect(users).toHaveClass('bg-bg-chosen', 'rounded');
    const crews = screen.getByRole('button', { name: 'Crews' });
    expect(crews).not.toHaveAttribute('aria-current');
    await userEvent.click(crews);
    expect(onSelect.mock.calls[0]![0]).toBe('b');
  });

  it('shows a second line only where an item has one, and says both lines', () => {
    render(
      <SideList
        label="More"
        items={[{ id: 'me', label: 'Account', second: 'Name, photo, password' }, { id: 'help', label: 'Help' }]}
        current="me"
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Account Name, photo, password' })).toBeInTheDocument();
    expect(screen.getByText('Name, photo, password')).toHaveClass('block', 'font-normal');
    expect(screen.getByRole('button', { name: 'Help' }).querySelector('.block')).toBeNull();
  });

  it('jumps in a page with links, and says a dangerous place in red', () => {
    render(
      <SideList
        label="Account sections"
        items={[
          { id: 'profile', label: 'Profile', href: '#profile' },
          { id: 'danger', label: 'Delete account', href: '#danger', danger: true },
        ]}
        current="profile"
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'location');
    const danger = screen.getByRole('link', { name: 'Delete account' });
    expect(danger).toHaveAttribute('href', '#danger');
    expect(danger).toHaveClass('text-text-danger');
  });
});
