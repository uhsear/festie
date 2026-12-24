import React, { useEffect, useId, useMemo, useState } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { useCreateCrew } from '@festie/shared/hooks';
import { ARCHIVE_COPY } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/errors';
import { canCreateCrew, crewCapState, crewCopy, crewFestivalChoices, festivalLabel, isFestivalArchived } from '@festie/shared/utils';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { inputBase } from '../../lib/styles';
import { useToast } from '../../lib/toastContext';
import Select from '../ui/Select';

interface CreateCrewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** New-crew form. A crew belongs to one festival, so the festival is part of the form. */
export default function CreateCrewDialog({ open, onOpenChange }: CreateCrewDialogProps) {
  const festivals = useFestivalStore((s) => s.festivals);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const loadFestivals = useFestivalStore((s) => s.loadFestivals);
  const crews = useCrewStore((s) => s.crews);
  const createCrew = useCreateCrew();
  const { toastError } = useToast();
  const uid = useId();

  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setPicked(null);
    setError(null);
  }, [open]);

  useEffect(() => {
    if (open && festivals.length === 0) loadFestivals().catch(() => {});
  }, [open, festivals.length, loadFestivals]);

  const choices = useMemo(() => crewFestivalChoices(festivals, currentFestival?.id), [festivals, currentFestival?.id]);
  const chosen = choices.find((f) => f.id === picked) ?? choices[0];
  const cap = crewCapState(crews, chosen?.id);
  const trimmed = name.trim();
  const archived = isFestivalArchived(chosen);
  const canCreate = canCreateCrew(chosen, cap, trimmed);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen || !canCreate || busy) return;
    setBusy(true);
    setError(null);
    try {
      await createCrew(trimmed, chosen.id);
      onOpenChange(false);
    } catch (err) {
      const fallback = useCrewStore.getState().error || "Couldn't create crew. Try again.";
      setError(mapErrorToUserMessage(err, fallback));
      toastError(err, fallback);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New crew">
      <form onSubmit={submit} className="space-y-3" {...(busy ? { 'aria-busy': true } : {})}>
        <p className="text-sm text-text-secondary">
          {chosen ? crewCopy.createFor(festivalLabel(chosen, festivals)) : crewCopy.pickFestivalFirst}
        </p>
        {choices.length >= 2 && (
          <div className="space-y-1">
            <label htmlFor={`${uid}-festival`} className="text-xs font-semibold text-text-muted">
              Festival
            </label>
            <Select
              id={`${uid}-festival`}
              value={chosen?.id ?? ''}
              onChange={(e) => setPicked(e.target.value)}
              disabled={busy}
              className="min-h-11"
            >
              {choices.map((f) => (
                <option key={f.id} value={f.id}>
                  {festivalLabel(f, festivals)}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor={`${uid}-name`} className="text-xs font-semibold text-text-muted">
            Crew name
          </label>
          <input
            id={`${uid}-name`}
            data-autofocus
            type="text"
            value={name}
            maxLength={60}
            placeholder="e.g. Sunset Squad"
            // readOnly, not disabled: a disabled field drops keyboard focus to the page.
            readOnly={busy}
            onChange={(e) => setName(e.target.value)}
            className={`${inputBase} min-h-11`}
          />
          <p className="text-xs text-text-muted">{crewCopy.createHelper}</p>
        </div>
        {archived && (
          <p role="status" className="text-sm text-text-secondary">
            {ARCHIVE_COPY.readOnly}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-[var(--color-text-danger)]">
            {error}
          </p>
        )}
        {cap.text && (
          <p role="status" className="text-sm text-text-secondary">
            {cap.text}
          </p>
        )}
        <div className="flex gap-2">
          <RadixDialog.Close asChild>
            <Button variant="secondary" type="button" className="flex-1 min-h-11">
              Cancel
            </Button>
          </RadixDialog.Close>
          <Button type="submit" variant="primary" disabled={!canCreate} isLoading={busy} loadingLabel="Creating…" className="flex-1 min-h-11">
            Create crew
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
