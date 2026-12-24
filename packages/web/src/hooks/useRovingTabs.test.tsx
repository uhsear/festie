import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { useRovingTabs } from './useRovingTabs';

function Tabs({ selected }: { selected: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useRovingTabs(ref);
  return (
    <div ref={ref} role="tablist">
      {['a', 'b', 'c'].map((name) => (
        <button key={name} type="button" role="tab" aria-selected={selected === name}>
          {name}
        </button>
      ))}
    </div>
  );
}

describe('useRovingTabs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps only the selected tab in the Tab order, and writes only the tabs that change', async () => {
    const { rerender } = render(<Tabs selected="a" />);
    const order = () => screen.getAllByRole('tab').map((tab) => tab.getAttribute('tabindex'));
    expect(order()).toEqual(['0', '-1', '-1']);
    const write = vi.spyOn(Element.prototype, 'setAttribute');
    rerender(<Tabs selected="b" />);
    await waitFor(() => expect(order()).toEqual(['-1', '0', '-1']));
    const written = write.mock.calls.flatMap(([name], i) => (name === 'tabindex' ? [(write.mock.contexts[i] as Element).textContent] : []));
    expect(written).toEqual(['a', 'b']);
  });
});
