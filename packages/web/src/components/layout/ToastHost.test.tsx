import { act, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ToastProvider, useToast } from '../../lib/toastContext';
import ToastHost from './ToastHost';

function Raise() {
  const { toast } = useToast();
  return <button onClick={() => toast('Pick saved', 'success')}>raise</button>;
}

it('shows a toast raised before the stack has loaded, and announces it', async () => {
  render(
    <ToastProvider>
      <Raise />
      <ToastHost />
    </ToastProvider>,
  );
  expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  act(() => screen.getByText('raise').click());
  const stack = await screen.findByRole('region', { name: 'Notifications' });
  expect(stack).toHaveTextContent('Pick saved');
  // ToastProvider fills the live region one frame later, and the stack can load before that frame.
  await waitFor(() => expect(screen.getByTestId('toast-live-polite')).toHaveTextContent('Pick saved'));
});

it('keeps the stack out of the start-up bundle and fetches it after the first render', () => {
  const main = readFileSync('src/main.tsx', 'utf8');
  expect(main).not.toContain("layout/Toast'");
  expect(main.indexOf('prefetchToast()')).toBeGreaterThan(main.indexOf('root.render('));
});
