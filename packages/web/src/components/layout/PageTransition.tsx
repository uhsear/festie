import React from 'react';
import { useRouterState } from '@tanstack/react-router';

interface PageTransitionProps {
  children: React.ReactNode;
}

/**
 * PageTransition: lightweight fade-in on route change.
 *
 * Previously used AnimatePresence with mode="wait" + 250 ms enter/exit +
 * an 8 px Y-translate. On mobile that combination made the first scroll
 * after a tab switch feel laggy — the new page was semi-transparent,
 * transforming, and code-split chunks were still loading. Removing
 * AnimatePresence wait-mode lets the new page mount immediately; the Y
 * translate is gone (transforms force compositor repaints); duration is
 * 160 ms opacity-only, and the content takes a tap from the first frame.
 * The fade is a CSS keyframe (.page-fade-in), so motion/react stays off first paint
 * and the global prefers-reduced-motion block in animations.css collapses it.
 */
export default function PageTransition({ children }: PageTransitionProps) {
  // Leaf match id, not pathname: the pathname changes when navigation starts, while the
  // outlet still holds the old match, so a pathname key remounts the old page in a new wrapper.
  // Never use resolvedLocation: it lags matches by one commit and double-mounts the new view.
  const key = useRouterState({ select: (s) => s.matches[s.matches.length - 1]?.id });

  return (
    <div key={key} className="page-fade-in h-full flex flex-col min-h-0">
      {children}
    </div>
  );
}
