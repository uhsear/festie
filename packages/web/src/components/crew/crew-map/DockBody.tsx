// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** The part of the dock that scrolls when the screen is short. The title above and the last row below stay. */
export default function DockBody({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const el = box.current!;
    const check = () => setScrolls(el.scrollHeight > el.clientHeight + 2);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={box}
      className="min-h-11 overflow-y-auto overscroll-contain px-2 py-1"
      // The room round the rows keeps their focus rings whole.
      style={{ margin: '-4px -8px', maskImage: scrolls ? 'linear-gradient(black calc(100% - 20px), transparent)' : undefined }}
    >
      <div className={scrolls ? 'pb-5' : undefined}>{children}</div>
    </div>
  );
}
