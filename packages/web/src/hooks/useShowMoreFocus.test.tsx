import { useRef, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useShowMoreFocus } from './useShowMoreFocus';

let answer: (rows: string[], more: boolean) => void;

/** A list whose next page arrives when the test says so. */
function List() {
  const [rows, setRows] = useState(['one', 'two']);
  const [more, setMore] = useState(true);
  const list = useRef<HTMLUListElement>(null);
  const focusNewRows = useShowMoreFocus();
  answer = (next, hasMore) => {
    setRows((old) => [...old, ...next]);
    setMore(hasMore);
  };
  return (
    <>
      <ul ref={list}>
        {rows.map((row) => (
          <li key={row}>{row}</li>
        ))}
      </ul>
      {more && <button onClick={(e) => focusNewRows(e.currentTarget, list.current?.lastElementChild)}>Load more</button>}
      <button>Other</button>
    </>
  );
}

const press = () => {
  const button = screen.getByRole('button', { name: 'Load more' });
  button.focus();
  fireEvent.click(button);
  return button;
};

describe('useShowMoreFocus', () => {
  it.each([true, false])('gives the focus to the first new row, button still there: %s', (more) => {
    render(<List />);
    const button = press();
    expect(button).toHaveFocus();
    act(() => answer(['three', 'four'], more));
    expect(screen.getByText('three')).toHaveFocus();
  });

  it('gives the focus to the last row when the button goes away without a new row', () => {
    render(<List />);
    press();
    act(() => answer([], false));
    expect(screen.getByText('two')).toHaveFocus();
  });

  it('leaves the focus where the person moved it while the rows loaded', () => {
    render(<List />);
    press();
    screen.getByRole('button', { name: 'Other' }).focus();
    act(() => answer(['three'], false));
    expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
  });
});
