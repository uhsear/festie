import { useEffect, useState } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { crewCopy, memberAvatarUrl } from '@festie/shared/utils';
import type { CrewMember } from '@festie/shared/types';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Radio from '../ui/Radio';

interface HandOverDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  crewName: string;
  candidates: CrewMember[];
  /** What leaving forgives, when the owner has money on the books. */
  notice?: string;
  busy?: boolean;
  /** Why the hand over failed, shown inline so it is not lost behind the modal. */
  error?: string;
  onConfirm: (newOwnerId: string) => void;
}

/** Owner leave: pick the next owner, then hand over and leave in one step. */
export default function HandOverDialog({
  open,
  onOpenChange,
  crewName,
  candidates,
  notice = '',
  busy = false,
  error,
  onConfirm,
}: HandOverDialogProps) {
  const firstId = candidates[0]?.userId ?? null;
  const [selected, setSelected] = useState<string | null>(firstId);
  useEffect(() => {
    if (open) setSelected(firstId);
  }, [open, firstId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={crewCopy.handOverTitle(crewName)} description={notice ? `${crewCopy.handOverBody} ${notice}` : crewCopy.handOverBody}>
      <div role="radiogroup" aria-label="New owner" className="space-y-1">
        {candidates.map((m) => {
          const displayName = m.name || m.username || 'User';
          return (
            <Radio
              key={m.userId}
              className="items-center gap-2.5 px-2 rounded-md border border-border bg-bg-card"
              name="new-owner"
              value={m.userId}
              checked={selected === m.userId}
              onChange={() => setSelected(m.userId)}
              disabled={busy}
              label={
                <span className="flex items-center gap-2.5">
                  <Avatar name={displayName} image={memberAvatarUrl(m)} size="sm" />
                  <span className="font-semibold text-text-primary truncate">{displayName}</span>
                </span>
              }
            />
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-sm text-[var(--color-text-danger)] field-error-enter">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <RadixDialog.Close asChild>
          <Button variant="secondary" type="button" className="flex-1 min-h-11">
            Cancel
          </Button>
        </RadixDialog.Close>
        <Button
          type="button"
          variant="primary"
          isLoading={busy}
          disabled={!selected || busy}
          onClick={() => selected && onConfirm(selected)}
          className="flex-1 min-h-11"
        >
          {crewCopy.handOverConfirm}
        </Button>
      </div>
    </Dialog>
  );
}
