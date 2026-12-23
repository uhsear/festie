import React, { useEffect, useMemo, useState } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { Users } from 'lucide-react';
import { useCrewStore } from '@festie/shared/stores';
import { useFestivalDataStore } from '@festie/shared/stores';
import type { ReformCrewResponse } from '@festie/shared/types';
import { crewFestivalChoices } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { useToast } from '../../lib/toastContext';
import Select from '../ui/Select';

interface Props {
  /** The source crew being reformed. */
  crewId: string;
  /** The festival the source crew belongs to (excluded from the target list). */
  sourceFestivalId?: string;
  /** Crew name, for the dialog copy. */
  crewName: string;
}

/**
 * "Take this crew to another festival" — crews are festival-scoped, so this creates
 * a NEW crew in the chosen festival and brings the prior roster across (members
 * with a profile in the target are auto-added; the rest get the invite link).
 * Consent-safe: nobody is silently added to a festival they haven't joined.
 */
export default function ReformCrewButton({ crewId, sourceFestivalId, crewName }: Props) {
  const { toast, toastError } = useToast();
  const reformCrew = useCrewStore((s) => s.reformCrew);
  const festivals = useFestivalDataStore((s) => s.festivals);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState('');

  // Load the festival list lazily when the dialog opens.
  useEffect(() => {
    if (open && festivals.length === 0) loadFestivals().catch(() => {});
  }, [open, festivals.length, loadFestivals]);

  // Offer every festival except the source crew's own and past ones, in picker order.
  const options = useMemo(
    () => crewFestivalChoices(festivals.filter((f) => f.id !== sourceFestivalId), null),
    [festivals, sourceFestivalId],
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!target || busy) return;
    setBusy(true);
    try {
      const res: ReformCrewResponse = await reformCrew(crewId, target);
      const added = res.reform?.autoAdded?.length ?? 0;
      const invited = res.reform?.invited?.length ?? 0;
      const fest = options.find((f) => f.id === target)?.name ?? 'the festival';
      toast(`New crew for ${fest}: ${added} added, ${invited} to invite with the link.`, 'success');
      setOpen(false);
      setTarget('');
    } catch (err) {
      toastError(err, "Couldn't start the new crew. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="secondary" fullWidth className="min-h-11" onClick={() => setOpen(true)}>
        <Users className="w-4 h-4" aria-hidden="true" /> {COPY.crewReform.action}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={COPY.crewReform.sheetTitle}
        description={`Start “${crewName}” fresh for another festival. Members who’ve already joined that festival are added automatically; share the invite link with everyone else.`}
      >
        <form onSubmit={submit} className="space-y-3" {...(busy ? { 'aria-busy': true } : {})}>
          <Select
            data-autofocus
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            disabled={busy}
            aria-label="Target festival"
            className="min-h-11"
          >
            <option value="">Choose a festival…</option>
            {options.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
          {options.length === 0 && <p className="text-sm text-text-secondary">No other festivals available yet.</p>}
          <div className="flex gap-2">
            <RadixDialog.Close asChild>
              <Button variant="secondary" type="button" className="flex-1 min-h-11">
                Cancel
              </Button>
            </RadixDialog.Close>
            <Button
              type="submit"
              variant="primary"
              isLoading={busy}
              disabled={!target || busy}
              className="flex-1 min-h-11"
            >
              {COPY.crewReform.submit}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
