import { useState, useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useCrewStore } from '@festie/shared/stores';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import { Images, X, ExternalLink } from 'lucide-react';
import IconButton from '../ui/IconButton';
import { inputBase } from '../../lib/styles';

interface Props {
  crewId: string;
  currentUrl: string | null;
  /** Archived festival: the album link can be opened but not added, edited or removed. */
  readOnly?: boolean;
  /** Called after a successful save so the parent can refresh active crew
   *  state — `activeCrew` lives in Zustand (crewStore), not the query cache. */
  onSaved?: () => void | Promise<void>;
}

// M6 Crew Photo Wall — Phase 1, link-out only. Festie does not host photos yet
// (the R2 upload pipeline is deferred). This card stores a single shared-album
// URL (e.g. Google Photos / Apple shared album) that any crew member can paste;
// everyone can open it. Server: member-gated PUT /crews/:crewId/photo-album.
export default function CrewPhotosCard({ crewId, currentUrl, readOnly = false, onSaved }: Props) {
  const { toast, toastError } = useToast();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(currentUrl || '');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const updatePhotoAlbum = useCrewStore((s) => s.updatePhotoAlbum);
  const urlRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // Move focus into the form on open and back to the card on close, so a keyboard user keeps their place.
  useEffect(() => {
    if (editing) urlRef.current?.focus();
    else if (wasEditing.current) cardRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  // Keep the form in sync if the parent-supplied value changes (e.g. another
  // member/tab saves an album link via socket).
  useEffect(() => {
    setUrl(currentUrl || '');
  }, [currentUrl]);

  const save = useMutation({
    mutationFn: (payload: { photoAlbumUrl: string | null }) => updatePhotoAlbum(crewId, payload),
    onSuccess: async (_data, payload) => {
      toast(payload.photoAlbumUrl === null && currentUrl ? 'Crew album removed' : 'Crew photos updated', 'success');
      setConfirmOpen(false);
      setEditing(false);
      try {
        await onSaved?.();
      } catch {
        /* ignore */
      }
    },
    onError: (e) => toastError(e, "Couldn't update the photo album. Try again."),
  });

  const trimmed = url.trim();
  // Only accept https links (matches the backend schema) to keep the Open
  // button safe and avoid javascript:/data: schemes.
  const isValid = trimmed === '' || trimmed.startsWith('https://');

  const cancel = () => {
    setUrl(currentUrl || '');
    setEditing(false);
  };

  if (editing) {
    return (
      <>
        {/* noValidate: the https message below is the only rule, not the browser's url bubble. */}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ photoAlbumUrl: trimmed || null });
          }}
          className="p-3 rounded-xl bg-bg-card border border-accent-aqua/40 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-text-primary flex items-center gap-2">
              <Images className="w-4 h-4 text-accent-aqua" aria-hidden="true" />
              Crew photos
            </h3>
            <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={cancel} />
          </div>
          <p className="text-xs text-text-secondary">
            Paste a shared album link (Google Photos, Apple shared album, etc.) so the crew can view and add photos.
          </p>
          <label className="block text-xs text-text-muted">
            Shared album link
            <input
              ref={urlRef}
              className={`${inputBase} mt-1`}
              type="url"
              inputMode="url"
              placeholder="https://photos.app.goo.gl/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={2048}
            />
          </label>
          {!isValid && <p className="text-xs text-[var(--color-text-danger)]">Link must start with https://</p>}
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="primary"
              isLoading={save.isPending}
              disabled={!isValid}
              className="flex-1 min-h-11"
            >
              Save
            </Button>
            {currentUrl && (
              <Button
                type="button"
                variant="ghost"
                isLoading={save.isPending}
                onClick={() => setConfirmOpen(true)}
                className="min-h-11"
              >
                Remove
              </Button>
            )}
          </div>
        </form>
        {/* Outside the form: submit events bubble through portals. */}
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Remove the crew album?"
          description="Everyone in the crew loses this link. You can add it again later."
          confirmLabel="Remove"
          destructive
          busy={save.isPending}
          onConfirm={() => save.mutate({ photoAlbumUrl: null })}
        />
      </>
    );
  }

  if (!currentUrl) {
    if (readOnly) return null;
    return (
      <button
        ref={cardRef}
        type="button"
        onClick={() => setEditing(true)}
        className="w-full py-1.5 px-2 min-h-11 rounded-xl bg-bg-card border border-dashed border-border hover:border-border-light text-left transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <Images className="w-4 h-4 flex-shrink-0 text-text-muted" aria-hidden="true" />
          <span className="text-xs text-text-secondary">Add a shared photo album</span>
        </div>
      </button>
    );
  }

  return (
    <div className="w-full py-1.5 px-2 rounded-xl bg-bg-card border border-accent-aqua/40">
      <div className="flex items-center gap-2">
        <Images className="w-4 h-4 flex-shrink-0 text-accent-aqua" aria-hidden="true" />
        <span className="flex-1 min-w-0 text-xs font-semibold text-text-primary truncate">Crew photos</span>
        <a
          href={currentUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-xs font-semibold text-accent-aqua hover:underline min-h-11 px-1"
        >
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
          Open
        </a>
        {!readOnly && (
        <button
          ref={cardRef}
          type="button"
          onClick={() => setEditing(true)}
          className="text-xs text-text-secondary hover:text-text-primary min-h-11 px-1"
          aria-label="Edit crew photo album link"
        >
          Edit
        </button>
        )}
      </div>
    </div>
  );
}
