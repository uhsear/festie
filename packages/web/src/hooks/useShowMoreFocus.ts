import { useEffect, useRef } from 'react';

/**
 * For a "Show more" or "Load more" button, which goes away with the last rows. Call the returned function in the press,
 * with the button and the last row on screen: once new rows stand after it, the first of them takes the focus. When the
 * button goes away without a new row, that last row takes it. Focus that the person moved meanwhile stays.
 */
export function useShowMoreFocus() {
  const pressed = useRef<{ button: Element; lastRow: Element } | null>(null);

  // On every render, because the rows can arrive long after the press.
  useEffect(() => {
    if (!pressed.current) return;
    const { button, lastRow } = pressed.current;
    const next = lastRow.nextElementSibling;
    const arrived = !!next && !next.contains(button);
    if (!arrived && button.isConnected) return;
    pressed.current = null;
    const active = document.activeElement;
    if (active !== button && active !== document.body) return;
    const row = (arrived ? next : lastRow) as HTMLElement;
    row.tabIndex = -1;
    row.focus();
  });

  return (button: Element, lastRow: Element | null | undefined) => {
    if (lastRow) pressed.current = { button, lastRow };
  };
}
