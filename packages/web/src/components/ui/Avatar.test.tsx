import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Avatar from './Avatar';

describe('Avatar', () => {
  it('falls back to initials when the image fails to load', () => {
    render(<Avatar name="Jane Doe" image="https://example.invalid/x.png" />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByText('JD')).toBeInTheDocument();
  });

  describe('Spotify artist photo', () => {
    const big = 'https://i.scdn.co/image/ab6761610000e5eb0123';
    const small = 'https://i.scdn.co/image/ab6761610000f1780123';

    it('renders the small variant, then falls back once to the original, then to initials', () => {
      render(<Avatar name="Jane Doe" image={big} />);
      fireEvent.error(screen.getByRole('img'));
      expect(screen.getByRole('img')).toHaveAttribute('src', big);
      fireEvent.error(screen.getByRole('img'));
      expect(screen.getByText('JD')).toBeInTheDocument();
    });

    it('requests the small variant first at the default size', () => {
      render(<Avatar name="Jane Doe" image={big} />);
      expect(screen.getByRole('img')).toHaveAttribute('src', small);
    });

    it('requests the 320 px variant at lg and the 160 px variant at md and below', () => {
      const medium = 'https://i.scdn.co/image/ab676161000051740123';
      const { rerender } = render(<Avatar name="Jane Doe" image={big} size="lg" />);
      expect(screen.getByRole('img')).toHaveAttribute('src', medium);
      rerender(<Avatar name="Jane Doe" image={big} size="md" />);
      expect(screen.getByRole('img')).toHaveAttribute('src', small);
    });

    it('leaves a user avatar URL unchanged', () => {
      render(<Avatar name="Jane Doe" image="/avatar.jpg" />);
      expect(screen.getByRole('img')).toHaveAttribute('src', '/avatar.jpg');
    });
  });

  describe('fallback (no image)', () => {
    it('renders initials from name', () => {
      render(<Avatar name="Jane Doe" />);
      expect(screen.getByText('JD')).toBeInTheDocument();
    });

    it('defaults to "User" when no name is provided', () => {
      render(<Avatar />);
      expect(screen.getByText('U')).toBeInTheDocument();
    });

    it('handles empty string name', () => {
      render(<Avatar name="" />);
      expect(screen.getByText('U')).toBeInTheDocument();
    });

    it('handles undefined name', () => {
      render(<Avatar name={undefined} />);
      expect(screen.getByText('U')).toBeInTheDocument();
    });

    it('applies a deterministic background color', () => {
      const { container } = render(<Avatar name="Alice" />);
      const initialsDiv = container.querySelector('div[style]');
      expect(initialsDiv).toBeInTheDocument();
      expect(initialsDiv?.getAttribute('style')).toContain('background-color');
    });

    it('renders single-word name initial', () => {
      render(<Avatar name="Madonna" />);
      expect(screen.getByText('M')).toBeInTheDocument();
    });
  });

  describe('image mode', () => {
    it('renders img when image prop is provided', () => {
      render(<Avatar name="Jane Doe" image="/avatar.jpg" />);
      const img = screen.getByRole('img');
      expect(img).toHaveAttribute('src', '/avatar.jpg');
      expect(img).toHaveAttribute('alt', 'Jane Doe');
    });

    it('sets width and height attributes for CLS prevention', () => {
      render(<Avatar name="Jane Doe" image="/avatar.jpg" size="md" />);
      const img = screen.getByRole('img');
      expect(img).toHaveAttribute('width', '40');
      expect(img).toHaveAttribute('height', '40');
    });

    it('applies lazy loading', () => {
      render(<Avatar name="Jane Doe" image="/avatar.jpg" />);
      const img = screen.getByRole('img');
      expect(img).toHaveAttribute('loading', 'lazy');
    });

    it('applies correct dimensions per size', () => {
      const { rerender } = render(<Avatar name="J" image="/a.jpg" size="xs" />);
      expect(screen.getByRole('img')).toHaveAttribute('width', '24');

      rerender(<Avatar name="J" image="/a.jpg" size="sm" />);
      expect(screen.getByRole('img')).toHaveAttribute('width', '32');

      rerender(<Avatar name="J" image="/a.jpg" size="lg" />);
      expect(screen.getByRole('img')).toHaveAttribute('width', '56');
    });
  });

  describe('online indicator', () => {
    it('does not show online dot by default', () => {
      const { container } = render(<Avatar name="Jane" />);
      const dots = container.querySelectorAll('.rounded-full.border-2');
      expect(dots.length).toBe(0);
    });

    it('shows online dot when showOnline is true and isOnline is true', () => {
      const { container } = render(<Avatar name="Jane" showOnline isOnline />);
      // R6: online dot is aqua, not green — accent rule: aqua = primary/positive.
      const dot = container.querySelector('.bg-accent-aqua');
      expect(dot).toBeInTheDocument();
    });

    it('shows offline dot when showOnline is true and isOnline is false', () => {
      const { container } = render(<Avatar name="Jane" showOnline isOnline={false} />);
      const dot = container.querySelector('[title="Offline"]');
      expect(dot).toBeInTheDocument();
    });
  });

  describe('sizes', () => {
    it('applies xs size class', () => {
      const { container } = render(<Avatar name="A" size="xs" />);
      const el = container.querySelector('.w-6');
      expect(el).toBeInTheDocument();
    });

    it('applies lg size class', () => {
      const { container } = render(<Avatar name="A" size="lg" />);
      const el = container.querySelector('.w-14');
      expect(el).toBeInTheDocument();
    });
  });

  it('drops initials at xxs, as mobile does', () => {
    render(<Avatar name="Jane Doe" size="xxs" />);
    expect(screen.getByRole('img')).toBeEmptyDOMElement();
  });

  it('draws the offline dot as a hollow ring, not a filled dot', () => {
    const { container } = render(<Avatar name="A" showOnline isOnline={false} />);
    const dot = container.querySelector('[title="Offline"]');
    expect(dot).toHaveClass('bg-bg-primary');
    expect(dot).not.toHaveClass('bg-accent-aqua');
  });

  it('applies custom className to wrapper', () => {
    const { container } = render(<Avatar name="A" className="my-class" />);
    expect(container.firstElementChild?.className).toContain('my-class');
  });
});

describe('Avatar image outline and presence dot', () => {
  it('outlines the photo with the image-outline token class', () => {
    render(<Avatar name="Jane Doe" image="https://example.invalid/x.png" />);
    expect(screen.getByRole('img')).toHaveClass('img-outline');
  });

  it('positions the presence dot absolutely, never relative', () => {
    const { container } = render(<Avatar name="Jane Doe" showOnline isOnline />);
    const dot = container.querySelector('.border-bg-primary');
    expect(dot).toHaveClass('absolute');
    expect(dot).not.toHaveClass('relative');
  });
});

describe('Avatar accessibility', () => {
  it('labels the initials fallback as an image named after the person', () => {
    render(<Avatar name="Jane Doe" />);
    expect(screen.getByRole('img', { name: 'Jane Doe' })).toBeInTheDocument();
  });

  it('hides a decorative avatar from assistive tech', () => {
    render(<Avatar name="Jane Doe" decorative />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('JD')).toHaveAttribute('aria-hidden', 'true');
  });

  it('gives a decorative photo empty alt text', () => {
    const { container } = render(<Avatar name="Jane Doe" image="/a.png" decorative />);
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('announces presence as text, not colour only', () => {
    const { rerender } = render(<Avatar name="Jane" showOnline isOnline />);
    expect(screen.getByText('Online')).toBeInTheDocument();
    rerender(<Avatar name="Jane" showOnline isOnline={false} />);
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });
});
