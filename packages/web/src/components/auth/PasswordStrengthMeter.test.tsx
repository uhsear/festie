import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PasswordStrengthMeter from './PasswordStrengthMeter';

describe('PasswordStrengthMeter', () => {
  it('keeps an empty status live region mounted for an empty password', () => {
    render(<PasswordStrengthMeter password="" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('flags a short password', () => {
    render(<PasswordStrengthMeter password="abc" />);
    expect(screen.getByRole('status')).toHaveTextContent('Password strength: Too short');
  });

  it('does not call a common password good', () => {
    render(<PasswordStrengthMeter password="Password1" />);
    expect(screen.getByRole('status')).toHaveTextContent('Password strength: Too guessable');
  });

  it('uses the username and email to cap the score', () => {
    render(<PasswordStrengthMeter password="Maria1234!" username="maria" email="m@example.com" />);
    expect(screen.getByRole('status')).toHaveTextContent('Password strength: Too guessable');
  });

  it('fills every segment for a strong password', () => {
    render(<PasswordStrengthMeter password="Abcdefgh1!" />);
    expect(screen.getByRole('status')).toHaveTextContent('Password strength: Strong');
    expect(screen.getAllByTestId('strength-segment').filter((s) => s.dataset.filled === 'true')).toHaveLength(4);
  });
});
