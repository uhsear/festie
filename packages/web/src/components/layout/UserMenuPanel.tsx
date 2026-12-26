import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { useKeyboardTrap } from '../../hooks/useKeyboardTrap';
import { cn } from '../../lib/utils';
import { surfaceMenu } from '../ui/surfaceMenu';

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
 * Overlay + panel for the user menu only: 8px under the header from sm up, at the bottom on a phone. Provides backdrop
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
      <div className={cn('fixed inset-0 z-[var(--z-overlay)] max-sm:bg-[var(--color-scrim)]', !open && 'pointer-events-none max-sm:opacity-0')} aria-hidden="true" onClick={onClose} />
      <div
        className={cn(
          surfaceMenu,
          // Pixel spacing on a phone, as in its rows: with a large browser font the room goes to the words.
          'max-sm:[--spacing:4px]',
          'user-menu-panel menu-pop z-[var(--z-modal)] p-5 outline-none origin-bottom pb-[max(1.25rem,env(safe-area-inset-bottom))]',
          'sm:top-[calc(env(safe-area-inset-top)+68px)] sm:right-[max(1rem,env(safe-area-inset-right))] sm:origin-top-right lg:top-20 lg:right-6',
        )}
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
