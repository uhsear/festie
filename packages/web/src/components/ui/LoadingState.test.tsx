import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LoadingState from './LoadingState';

describe('LoadingState', () => {
  it('announces the label as a single status region', () => {
    render(<LoadingState label="Loading users…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading users…');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });
});
