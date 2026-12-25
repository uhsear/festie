import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AuthLayout from './AuthLayout';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
}));

describe('AuthLayout', () => {
  afterEach(() => sessionStorage.clear());

  it('renders the sample lineup panel and the form column', () => {
    render(
      <AuthLayout>
        <form aria-label="sign in" />
      </AuthLayout>,
    );
    expect(screen.getByTestId('auth-lineup-panel').querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByRole('form', { name: 'sign in' })).toBeInTheDocument();
  });

  it('draws the times in the text face, because Clash has no tabular figures and the names would not line up', () => {
    render(<AuthLayout><span /></AuthLayout>);
    for (const time of ['9:30 PM', '10:45 PM', '11:50 PM']) {
      expect(screen.getByText(time)).toHaveClass('tabular-nums');
      expect(screen.getByText(time)).not.toHaveClass('font-display');
    }
    expect(screen.getByText('Aurora Lane')).toHaveClass('type-display-lg');
  });

  it('draws no sample act on a phone', () => {
    render(<AuthLayout><span /></AuthLayout>);
    const panel = screen.getByTestId('auth-lineup-panel');
    expect(panel).toHaveClass('hidden', 'lg:grid');
    expect(document.querySelectorAll('li')).toHaveLength(panel.querySelectorAll('li').length);
  });

  it('draws no sample lineup for a visitor with an invite', () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    render(<AuthLayout><span /></AuthLayout>);
    expect(screen.queryByTestId('auth-lineup-panel')).toBeNull();
  });
});
