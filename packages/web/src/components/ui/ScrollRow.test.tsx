import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import ChoiceChip from './ChoiceChip';
import ScrollRow from './ScrollRow';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, search: _search, ...rest }: Record<string, unknown>) => (
    <a href={to as string} {...rest}>
      {children as React.ReactNode}
    </a>
  ),
}));

const DAYS = ['Fri', 'Sat', 'Sun'];
const chip = (kind: 'one' | 'many' | 'link', label: string, chosen: boolean) =>
  kind === 'link' ? (
    <ChoiceChip key={label} kind={kind} to="/picks" label={label} chosen={chosen} />
  ) : (
    <ChoiceChip key={label} kind={kind} label={label} chosen={chosen} onChange={() => {}} />
  );

/** A row 100 wide with three chips of 80, so the last one stands at 160 to 240. */
function setup(kind: 'one' | 'many' | 'link', chosen: string | null, selectedKey?: string) {
  const scrollBy = vi.fn();
  Element.prototype.scrollBy = scrollBy;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(240);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = DAYS.indexOf(this.textContent!);
    return at < 0 ? new DOMRect(0, 0, 100, 44) : new DOMRect(at * 80, 0, 80, 44);
  });
  render(
    <ScrollRow label="Days" selectedKey={selectedKey}>
      {DAYS.map((day) => chip(kind, day, day === chosen))}
    </ScrollRow>,
  );
  return scrollBy;
}

afterEach(() => vi.restoreAllMocks());

describe('ScrollRow', () => {
  it.each(['one', 'many', 'link'] as const)('brings the chosen chip of kind "%s" into view', (kind) => {
    // 240 is the end of the last chip, 100 the end of the row, and 32 keep it clear of the fade.
    expect(setup(kind, 'Sun', 'Sun')).toHaveBeenCalledWith({ left: 172 });
  });

  it('stays where it is while no chip is chosen, or when the caller names no choice', () => {
    expect(setup('many', null, 'none')).not.toHaveBeenCalled();
    expect(setup('many', 'Sun')).not.toHaveBeenCalled();
  });
});
