import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Avatar from './Avatar';
import FaceStack from './FaceStack';

const people = ['Ana', 'Ben', 'Cem', 'Dee'].map((name) => ({ name }));

describe('FaceStack', () => {
  it('draws four people as three discs, the last one the number 2, and speaks all four names', () => {
    render(<FaceStack people={people} />);
    const stack = screen.getByRole('img');
    expect(stack).toHaveAccessibleName('Ana, Ben, Cem and Dee');
    expect(stack.children).toHaveLength(3);
    expect(stack.children[2]).toHaveTextContent('+2');
  });

  it('draws three people without a number, and nobody as nothing', () => {
    const { container, rerender } = render(<FaceStack people={people.slice(0, 3)} />);
    expect(screen.getByRole('img').children).toHaveLength(3);
    expect(container).not.toHaveTextContent('+');
    rerender(<FaceStack people={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Avatar with an old position', () => {
  it('is a dashed ring with the initials in place of the photo, and says so', () => {
    render(<Avatar name="Jane Doe" image="/a.png" size={32} old />);
    const face = screen.getByRole('img', { name: 'Jane Doe, last seen a while ago' });
    expect(face).toHaveAttribute('data-letters', 'JD');
    expect(face).toHaveClass('border-dashed', 'w-8');
    expect(face.style.backgroundColor).toBe('');
  });
});
