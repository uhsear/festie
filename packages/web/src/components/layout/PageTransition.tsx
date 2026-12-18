import React from 'react';
import { useLocation } from '@tanstack/react-router';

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
 * 120 ms opacity-only so the content is interactive within two frames.
 * The fade is a CSS keyframe (.page-fade-in), so motion/react stays off first paint
 * and the global prefers-reduced-motion block in animations.css collapses it.
 */
export default function PageTransition({ children }: PageTransitionProps) {
  const location = useLocation();
  const key = location.pathname;

  return (
    <div key={key} className="page-fade-in h-full flex flex-col min-h-0">
      {children}
    </div>
  );
}
