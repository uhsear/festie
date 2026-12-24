import { useEffect } from 'react';

const closers = new Set<() => void>();

/** The router calls it when Back or Forward changes the page, and not when the page refuses it. */
export const closeForPageBack = () => closers.forEach((close) => close());

/** For an overlay the shell keeps mounted across pages: Back changes the page, so `close` must take it off the new one. */
export function usePageBackCloses(close: () => void) {
  useEffect(() => {
    closers.add(close);
    return () => {
      closers.delete(close);
    };
  }, [close]);
}
