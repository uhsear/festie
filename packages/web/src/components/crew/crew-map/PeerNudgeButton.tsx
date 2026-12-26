// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useId } from 'react';
import { BellRing } from 'lucide-react';
import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import { useNudge } from '@festie/shared/hooks';
import { DockRow } from '../../ui/DockParts';

interface PeerNudgeButtonProps {
  crewId: string;
  userId: string;
  name: string;
  /** A row of the map dock. Without it, the button of the pursue bar. */
  row?: boolean;
}

/** "Looking for you" on a friend's card and in the pursue bar. Sends one push and never a location. */
export default function PeerNudgeButton({ crewId, userId, name, row = false }: PeerNudgeButtonProps) {
  const { send, status, message } = useNudge(crewId, userId, name);
  const hintId = useId();
  const disabled = status === 'sending' || status === 'sent';
  const live = { role: status === 'error' ? 'alert' : 'status', 'aria-live': status === 'error' ? 'assertive' : 'polite' } as const;
  if (row) {
    return (
      <>
        <DockRow
          sign={<BellRing className="mx-1 h-5 w-5 shrink-0 text-accent-aqua" aria-hidden="true" />}
          name={FIND_FRIEND_COPY.nudge}
          second={message ?? FIND_FRIEND_COPY.nudgeHint(name)}
          onClick={() => void send()}
          // Not `disabled`, which takes the focus away. `send` stops a second push. The look is that of a disabled button.
          aria-disabled={disabled || undefined}
          style={disabled ? { color: 'var(--color-text-disabled)', backgroundColor: 'var(--color-bg-disabled)', cursor: 'not-allowed' } : undefined}
        />
        {/* The row shows the answer. A live region inside a button is not read, so it stands here as well. */}
        {message && (
          <span {...live} className="sr-only">
            {message}
          </span>
        )}
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => void send()}
        disabled={disabled}
        aria-disabled={disabled}
        aria-label={FIND_FRIEND_COPY.nudgeA11y(name)}
        aria-describedby={hintId}
        className="min-h-11 max-w-full shrink-0 rounded px-3 text-sm font-medium text-accent-aqua focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {FIND_FRIEND_COPY.nudge}
      </button>
      {/* Visible, not a tooltip: touch users never see a title. */}
      <p id={hintId} className="order-last min-w-0 basis-full break-words text-xs text-text-secondary">
        {FIND_FRIEND_COPY.nudgeHint(name)}
      </p>
      {message && (
        // The pursue bar wraps; order-last + basis-full put this line under the whole row.
        <p {...live} className="order-last min-w-0 basis-full break-words text-xs text-text-secondary">
          {message}
        </p>
      )}
    </>
  );
}
