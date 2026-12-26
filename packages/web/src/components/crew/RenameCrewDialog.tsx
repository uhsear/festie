import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useCrewStore } from '@festie/shared/stores';
import { mapErrorToUserMessage } from '@festie/shared/services/errors';
import { crewCopy } from '@festie/shared/utils';
import IconButton from '../ui/IconButton';
import PromptDialog from '../ui/PromptDialog';
import { useToast } from '../../lib/toastContext';

interface RenameCrewDialogProps {
  crewId: string;
  crewName: string;
}

const FAILED = "Couldn't rename crew. Try again.";

/**
 * The owner's Rename button and its dialog. The open, busy and error state live here, so opening
 * the dialog re-renders only this component and not the whole crew page.
 */
export default function RenameCrewDialog({ crewId, crewName }: RenameCrewDialogProps) {
  const updateCrew = useCrewStore((s) => s.updateCrew);
  const { toast, toastError } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const submit = async (name: string) => {
    setError(undefined);
    setBusy(true);
    try {
      await updateCrew(crewId, { name });
      toast(crewCopy.renamed, 'success');
      setOpen(false);
    } catch (e) {
      setError(mapErrorToUserMessage(e, FAILED));
      toastError(e, FAILED);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <IconButton
        label="Rename crew"
        icon={<Pencil className="w-4 h-4" />}
        onClick={() => {
          setError(undefined);
          setOpen(true);
        }}
      />
      <PromptDialog
        open={open}
        onOpenChange={setOpen}
        title="Rename crew"
        description="Everyone in the crew sees the new name."
        defaultValue={crewName}
        confirmLabel="Save"
        maxLength={60}
        busy={busy}
        error={error}
        onInputChange={() => setError(undefined)}
        onConfirm={submit}
      />
    </>
  );
}
