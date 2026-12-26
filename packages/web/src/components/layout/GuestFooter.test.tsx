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

  it('is one row of five links with nothing between them, each saying that it opens a new tab', () => {
    const { container } = render(<GuestFooter />);
    const links = [...container.querySelectorAll('footer > div > *')];
    expect(links.map((el) => `${el.tagName} ${el.textContent}`)).toEqual(
      ['Privacy', 'Terms', 'Support', 'DMCA', 'Security'].map((label) => `A ${label} (opens in a new tab)`),
    );
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(container.textContent).not.toMatch(/[·•|]/);
  });
});
