import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { useKeyboardTrap } from '../../hooks/useKeyboardTrap';

interface UserMenuPanelProps {
  /** False while the panel plays its exit: it is inert and lets taps through. */
  open: boolean;
  /** Label for the dialog (used by screen readers). */
  ariaLabel: string;
  /** Called when the user clicks the backdrop or presses Escape. */
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Overlay + panel for the user-menu dropdown only. Provides backdrop
 * dismiss, ARIA `dialog` role, and keyboard focus trapping. The change
 * email and password modals use the shared ui/Dialog shell instead.
 */
export default function UserMenuPanel({ open, ariaLabel, onClose, children }: UserMenuPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  // The panel takes focus: the first button sits below the profile card, and focus there scrolled a short panel past its top.
  useKeyboardTrap(panelRef, open, onClose, 'container');

  // Portal to <body>: the trigger lives inside the blurred header, whose
  // backdrop-filter creates a containing block / stacking context — a fixed
  // child gets positioned relative to the header and z-trapped beneath later
  // page content no matter how high its z-index. Rendering at the body level
  // restores true viewport positioning and stacking.
  return createPortal(
    <>
      {/* Backdrop is a plain sibling: a role=button parent would flatten the dialog's children for screen readers. Escape and the trap cover keyboard dismissal. */}
      <div className={`fixed inset-0 z-[var(--z-overlay)]${open ? '' : ' pointer-events-none'}`} aria-hidden="true" onClick={onClose} />
      <div
        // right/padding previously pointed at var(--space-9)/var(--space-7),
        // which have never existed in the scale — the invalid `right` made the
        // panel fall to the LEFT edge. Use real utilities (right 24px or the
        // notch, p-6 = 24px) and the neutral surface (old value was blue-tinted).
        className="user-menu-panel menu-pop origin-top-right fixed top-[max(68px,calc(env(safe-area-inset-top)+60px))] right-[max(1.5rem,env(safe-area-inset-right))] outline-none z-[var(--z-modal)] w-[min(360px,calc(100vw-48px))] max-h-[min(calc(100dvh-92px-env(safe-area-inset-bottom)),760px)] overflow-y-auto rounded-DEFAULT border border-border-light bg-[var(--menu-panel-bg)] p-6 shadow-[0_18px_48px_rgba(0,0,0,.55),inset_0_1px_0_var(--color-overlay-2)] backdrop-saturate-[180%] backdrop-blur-[24px] pb-6 overscroll-contain"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        data-state={open ? 'open' : 'closed'}
        inert={!open}
        aria-hidden={!open || undefined}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
