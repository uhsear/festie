import React, { useState, useEffect, useRef } from 'react';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { crewCopy } from '@festie/shared/utils/crewManage';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { Plus, X } from 'lucide-react';
import FestieIcon from '../ui/FestieIcon';
import { inputBase } from '../../lib/styles';

// Server caps: totem_name ≤ 40, totem_emoji ≤ 16 (see CreateCrewRequest /
// UpdateCrewRequest docs). Enforced client-side as a UX nicety; the backend Zod
// schema is the authoritative boundary.
const TOTEM_NAME_MAX = 40;
const TOTEM_EMOJI_MAX = 16;

interface Props {
  crewId: string;
  totemName: string | null;
  totemEmoji: string | null;
  isOwner: boolean;
  /** Called after a successful save so the parent can refresh active crew state. */
  onSaved?: () => void | Promise<void>;
}

/**
 * Crew totem (rally marker) card — the flag/sign the crew holds up to find each
 * other. Shows the emoji + name prominently so it reads at a glance; owners get
 * inline editing (emoji is a plain text field with a helper, NOT an emoji
 * picker). Mirrors HomeBaseCard's owner-editable card pattern. Persists via the
 * shared crewStore.updateCrew (camelCase totemName/totemEmoji in; snake_case
 * back).
 */
export default function CrewTotemCard({ crewId, totemName, totemEmoji, isOwner, onSaved }: Props) {
  const updateCrew = useCrewStore((s) => s.updateCrew);
  const { toast, toastError } = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(totemName ?? '');
  const [emoji, setEmoji] = useState(totemEmoji ?? '');
  const nameRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // Move focus into the form on open and back to the card on close, so a keyboard user keeps their place.
  useEffect(() => {
    if (editing) nameRef.current?.focus();
    else if (wasEditing.current) cardRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  // Keep the form in sync if the parent-supplied values change (e.g. another
  // tab/user edits the totem and the crew reloads).
  useEffect(() => {
    setName(totemName ?? '');
    setEmoji(totemEmoji ?? '');
  }, [totemName, totemEmoji]);

  const hasTotem = !!(totemName || totemEmoji);

  if (!hasTotem && !isOwner) {
    // Nothing to show and the user can't edit — hide entirely.
    return null;
  }

  const save = async () => {
    setBusy(true);
    try {
      await updateCrew(crewId, {
        totemName: name.trim(),
        totemEmoji: emoji.trim(),
      });
      toast('Crew totem updated', 'success');
      setEditing(false);
      await onSaved?.();
    } catch (e) {
      toastError(e, "Couldn't update totem. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="p-3 rounded-xl bg-bg-card border border-accent-aqua/40 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-text-primary flex items-center gap-2">
            <FestieIcon name="crew" className="w-4 h-4 text-accent-aqua" />
            Crew totem
          </h3>
          <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={() => setEditing(false)} />
        </div>
        <label className="block space-y-1 text-xs text-text-muted">
          Totem name
          <input
            ref={nameRef}
            className={inputBase}
            placeholder="Giant inflatable flamingo"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={TOTEM_NAME_MAX}
          />
        </label>
        <div className="space-y-1">
          <label className="block space-y-1 text-xs text-text-muted">
            Totem emoji
            <input
              className={inputBase}
              placeholder="Emoji"
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              maxLength={TOTEM_EMOJI_MAX}
            />
          </label>
          <p className="text-xs text-text-muted">
            Type an emoji (or a couple) — paste from your keyboard's emoji panel.
          </p>
        </div>
        <Button
          type="submit"
          variant="primary"
          isLoading={busy}
          disabled={busy || (!name.trim() && !emoji.trim())}
          className="w-full min-h-11"
        >
          Save totem
        </Button>
      </form>
    );
  }

  if (!hasTotem) {
    return (
      <div>
        <Button
          ref={cardRef}
          type="button"
          variant="secondary"
          onClick={() => setEditing(true)}
          data-testid="crew-totem-card"
          className="w-full"
        >
          <Plus className="w-4 h-4 text-accent-aqua" aria-hidden="true" />
          {crewCopy.addTotem}
        </Button>
        <p className="text-xs text-text-muted mt-1 px-2 text-center">{crewCopy.totemExplainer}</p>
      </div>
    );
  }

  const body = (
    <div className="flex items-center gap-3">
      <span className="text-2xl leading-none flex-shrink-0" aria-hidden="true">
        {totemEmoji || <FestieIcon name="crew" className="w-6 h-6" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="type-caption text-text-muted leading-none">
          Find your crew
        </p>
        <p className="text-sm font-bold text-text-primary truncate mt-0.5">{totemName || 'Our totem'}</p>
      </div>
    </div>
  );
  const frame = 'w-full py-2 px-3 min-h-11 rounded-xl bg-bg-card border border-accent-aqua/40 text-left';

  // Static info is not a control: a disabled button would read as "dimmed, button".
  if (!isOwner) {
    return (
      <div data-testid="crew-totem-card" className={frame}>
        {body}
      </div>
    );
  }

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={() => setEditing(true)}
      data-testid="crew-totem-card"
      className={`${frame} transition-colors cursor-pointer`}
    >
      {body}
    </button>
  );
}
