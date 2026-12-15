import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import GuestFooter from './GuestFooter';

describe('GuestFooter', () => {
  it('links to privacy, terms and support', () => {
    render(<GuestFooter />);
    expect(screen.getByRole('link', { name: /^Privacy/ })).toHaveAttribute('href', '/privacy.html');
    expect(screen.getByRole('link', { name: /^Terms/ })).toHaveAttribute('href', '/terms.html');
    expect(screen.queryByRole('link', { name: 'Help' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Support/ })).toHaveAttribute('href', '/support.html');
    expect(screen.getByRole('link', { name: /^DMCA/ })).toHaveAttribute('href', '/dmca.html');
    expect(screen.getByRole('link', { name: /^Security/ })).toHaveAttribute('href', '/security-whitepaper.html');
    expect(screen.getByRole('contentinfo', { name: 'Legal and help' })).toBeInTheDocument();
  });

  it('puts one separator between links, never two in a row', () => {
    const { container } = render(<GuestFooter />);
    const seps = container.querySelectorAll('footer > span > span[aria-hidden="true"]');
    expect(seps).toHaveLength(4);
    expect(container.querySelector('footer')?.firstElementChild?.querySelector('[aria-hidden="true"]')).toBeNull();
  });
});
