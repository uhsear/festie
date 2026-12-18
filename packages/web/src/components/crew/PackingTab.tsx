import React, { useEffect, useState } from 'react';
import {
  useCrewStore,
  isPending,
  writeOutcomeMessage,
  packingClaim,
  packingClaimLine,
  memberDisplayName,
  PACKING_TEMPLATES,
} from '@festie/shared';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useToast } from '../../lib/toastContext';
import { useHaptics } from '../../hooks/useHaptics';
import Button from '../ui/Button';
import Input from '../ui/Input';
import EmptyState from '../ui/EmptyState';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import { loadErrorMessage } from './loadErrorMessage';
import IconButton from '../ui/IconButton';
import Avatar from '../ui/Avatar';
import SyncMarker from './SyncMarker';
import StaleNote from './StaleNote';
import { useUndoableRemove } from './useUndoableRemove';
import { useRevealForm } from '../../hooks/useRevealForm';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';

const PACKING_LOAD_FAILED = 'Something went wrong loading the packing list.';

interface Props {
  crewId: string;
  currentUserId: string;
  isOwner: boolean;
  /** Archived festival: no add, rename, claim or remove controls. */
  readOnly?: boolean;
}

/**
 * Crew packing board (M2 logistics) — a shared "who's bringing what" checklist.
 * Offline-native: reads/writes go through the crewStore, so an item created with
 * no signal renders optimistically and reconciles when the queued POST replays
 * (same pattern as polls). Claiming an item flips `claimed` + sets `brought_by`
 * to the current user; only that member or the crew owner can release it. The
 * claimer can tick "Packed", and anyone can rename an item.
 */
export default function PackingTab({ crewId, currentUserId, isOwner, readOnly = false }: Props) {
  const { toast, toastError } = useToast();
  const { select, warning } = useHaptics();

  const items = useCrewStore((s) => s.packingItems);
  const loadPacking = useCrewStore((s) => s.loadPacking);
  const createPackingItem = useCrewStore((s) => s.createPackingItem);
  const updatePackingItem = useCrewStore((s) => s.updatePackingItem);
  const deletePackingItem = useCrewStore((s) => s.deletePackingItem);
  const addPackingItems = useCrewStore((s) => s.addPackingItems);
  // Select separately: one selector returning `?? []` would make a new array each render.
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const members = crewMembers.length ? crewMembers : (activeCrew?.members ?? []);

  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  // Local load state around crewStore's loadPacking: the store's crewLoading/error
  // aren't scoped per sub-resource (crewLoading never toggles for loadPacking, and
  // error is shared across every crew tab), so real isLoading/isError needs to be
  // tracked here rather than pulled from the store.
  const offlineMode = useUIStore((s) => s.offlineMode);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Bumped by Retry so the load effect (and its cancelled flag) handles the retry too.
  const [reloadKey, setReloadKey] = useState(0);
  const { hiddenIds, remove } = useUndoableRemove(
    (itemId) => deletePackingItem(crewId, itemId),
    "Couldn't remove item. Try again.",
  );
  const visibleItems = items.filter((it) => !hiddenIds.has(it.id));
  // The add form returns focus to the Add button (id add-packing-new); a rename form to its Rename button.
  const formRef = useRevealForm<HTMLFormElement>(showForm ? 'new' : null, 'add-packing-');
  const renameFormRef = useRevealForm<HTMLFormElement>(editingId, 'rename-packing-');
  const [templateBusy, setTemplateBusy] = useState(false);

  useEffect(() => {
    if (!crewId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    loadPacking(crewId)
      .catch((err) => {
        if (!cancelled) setLoadError(loadErrorMessage(err, PACKING_LOAD_FAILED));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [crewId, loadPacking, reloadKey]);

  function reset() {
    setLabel('');
    setShowForm(false);
  }

  // The store puts the row in the list before the POST, so the form closes at once. A failed add hands the label back.
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const l = label.trim();
    if (!l) return;
    reset();
    createPackingItem(crewId, { label: l })
      .then((item) => {
        const queued = isPending(item);
        toast(writeOutcomeMessage(queued ? 'queued' : 'sent', 'Item added'), queued ? 'info' : 'success');
      })
      .catch((err) => {
        setLabel(l);
        setShowForm(true);
        toastError(err, "Couldn't add item. Try again.");
      });
  }

  async function patchItem(itemId: string, request: Parameters<typeof updatePackingItem>[2]) {
    select();
    setBusyId(itemId);
    try {
      await updatePackingItem(crewId, itemId, request);
      // A claim change swaps the pressed button for another; keep keyboard focus on the new primary action.
      if ('claimed' in request) requestAnimationFrame(() => document.getElementById(`packing-primary-${itemId}`)?.focus());
      return true;
    } catch (err) {
      warning();
      toastError(err, "Couldn't update item. Try again.");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(itemId: string, current: string) {
    setEditingId(itemId);
    setEditLabel(current);
  }

  async function saveEdit(itemId: string, current: string) {
    const next = editLabel.trim();
    if (!next) return;
    if (next === current) {
      setEditingId(null);
      return;
    }
    if (await patchItem(itemId, { label: next })) setEditingId(null);
  }

  async function addTemplate(labels: readonly string[]) {
    if (templateBusy) return;
    setTemplateBusy(true);
    try {
      const outcome = await addPackingItems(crewId, [...labels]);
      toast(writeOutcomeMessage(outcome, `Added ${labels.length} items`), outcome === 'queued' ? 'info' : 'success');
    } catch (err) {
      toastError(err, "Couldn't add items. Try again.");
    } finally {
      setTemplateBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {readOnly ? (
        <p className="text-sm text-text-secondary">{crewFormCopy.readOnly}</p>
      ) : !showForm ? (
        <Button id="add-packing-new" variant="primary" onClick={() => setShowForm(true)} className="w-full min-h-11">
          <Plus className="w-4 h-4" aria-hidden="true" /> Add packing item
        </Button>
      ) : (
        <form ref={formRef} onSubmit={submit} className="p-3 rounded-xl bg-bg-card border border-border space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-text-primary">New item</h3>
            <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={reset} />
          </div>
          <Input
            label="Item"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Tent, cooler, sunscreen…"
            maxLength={200}
            required
          />
          <Button
            type="submit"
            variant="primary"
            className="w-full min-h-11"
            disabled={!label.trim()}
            aria-describedby={label.trim() ? undefined : 'packing-submit-hint'}
          >
            Add
          </Button>
          {!label.trim() && (
            <p id="packing-submit-hint" className="text-xs text-text-muted">
              {crewFormCopy.packing.needsFields}
            </p>
          )}
        </form>
      )}

      {loading && visibleItems.length === 0 ? (
        <SkeletonGroup className="space-y-2">
          <Skeleton variant="card" />
          <Skeleton variant="card" />
        </SkeletonGroup>
      ) : loadError && visibleItems.length === 0 ? (
        <EmptyState
          illustration={offlineMode ? 'offline' : 'loadError'}
          title={offlineMode ? "You're offline" : "Couldn't load packing list"}
          description={offlineMode ? 'Packing list loads once you\'re back online.' : loadError}
          cta={{
            label: RETRY_LABEL,
            onClick: () => setReloadKey((k) => k + 1),
          }}
        />
      ) : visibleItems.length === 0 ? (
        <>
          <EmptyState
            illustration="emptyList"
            compact
            title="Nothing on the list yet"
            description="Add what your crew needs to bring, like a tent, a cooler or sunscreen."
          />
          {!readOnly && (
          <div className="space-y-2 text-center">
            <p className="text-sm text-text-secondary">Start from a list:</p>
            <div className="flex flex-wrap justify-center gap-2">
              {PACKING_TEMPLATES.map((t) => (
                <Button
                  key={t.id}
                  variant="secondary"
                  onClick={() => addTemplate(t.items)}
                  disabled={templateBusy}
                  isLoading={templateBusy}
                  className="min-h-11"
                >
                  {t.label}
                </Button>
              ))}
            </div>
          </div>
          )}
        </>
      ) : (
        <>
        <StaleNote show={!!loadError} onRetry={() => setReloadKey((k) => k + 1)} />
        <ul className="space-y-2">
          {visibleItems.map((item) => {
            const claim = packingClaim(item, currentUserId, isOwner);
            // A create still in flight has no server id yet, so it cannot be changed until the answer lands.
            const inFlight = isInFlight(item);
            const busy = busyId === item.id || inFlight;
            // A queued create has no server id yet, so it cannot be removed.
            const canRemove = !readOnly && !isPending(item) && !inFlight && (item.created_by === currentUserId || isOwner);
            const claimerId = claim.state === 'mine' ? currentUserId : claim.state === 'theirs' ? claim.userId : null;
            const packed = claim.state !== 'open' && claim.packed;
            return (
              <li key={rowKey(item)} className="flex items-center gap-2 p-2.5 rounded-xl bg-bg-card border border-border">
                <div className="min-w-0 flex-1 space-y-1">
                  {readOnly ? (
                    <p className="flex items-center gap-1.5 text-sm text-text-primary">
                      {packed ? <Check className="w-4 h-4 flex-shrink-0 text-accent-aqua" aria-hidden="true" /> : null}
                      <span className="break-words">{item.label}</span>
                      {packed ? <span className="sr-only">(packed)</span> : null}
                    </p>
                  ) : editingId === item.id ? (
                    <form
                      ref={renameFormRef}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveEdit(item.id, item.label);
                      }}
                      className="space-y-2"
                    >
                      <Input
                        aria-label="Item name"
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        maxLength={200}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                      />
                      <div className="flex gap-2">
                        <Button type="submit" variant="primary" disabled={!editLabel.trim() || busy} className="min-h-11">
                          Save
                        </Button>
                        <Button type="button" variant="secondary" onClick={() => setEditingId(null)} className="min-h-11">
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <button
                      id={`rename-packing-${item.id}`}
                      type="button"
                      onClick={() => startEdit(item.id, item.label)}
                      disabled={inFlight}
                      aria-label={`Rename ${item.label}${packed ? ' (packed)' : ''}`}
                      className="flex items-center gap-1.5 max-w-full text-left text-sm text-text-primary min-h-11"
                    >
                      {packed ? <Check className="w-4 h-4 flex-shrink-0 text-accent-aqua" aria-hidden="true" /> : null}
                      <span className="break-words">{item.label}</span>
                      <Pencil className="w-3.5 h-3.5 flex-shrink-0 text-text-muted" aria-hidden="true" />
                    </button>
                  )}
                  {claimerId ? (
                    <div className="flex items-center gap-2">
                      <Avatar size="xs" name={memberDisplayName(members, claimerId)} />
                      <p className="text-xs text-accent-aqua">{packingClaimLine(item, members, currentUserId)}</p>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {readOnly ? null : claim.state === 'open' ? (
                      <Button
                        id={`packing-primary-${item.id}`}
                        variant="secondary"
                        onClick={() => patchItem(item.id, { claimed: true })}
                        aria-label={`I'll bring it: ${item.label}`}
                        disabled={busy}
                        className="min-h-11"
                      >
                        I'll bring it
                      </Button>
                    ) : null}
                    {!readOnly && claim.state === 'mine' ? (
                      <>
                        <Button
                          id={`packing-primary-${item.id}`}
                          variant="secondary"
                          aria-pressed={claim.packed}
                          aria-label={`Packed: ${item.label}`}
                          onClick={() => patchItem(item.id, { packed: !claim.packed })}
                          disabled={busy}
                          className="min-h-11"
                        >
                          <Check className="w-4 h-4" aria-hidden="true" /> Packed
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => patchItem(item.id, { claimed: false })}
                          aria-label={`Not bringing it: ${item.label}`}
                          disabled={busy}
                          className="min-h-11"
                        >
                          Not bringing it
                        </Button>
                      </>
                    ) : null}
                    {!readOnly && claim.state === 'theirs' && claim.canRelease ? (
                      <Button
                        id={`packing-primary-${item.id}`}
                        variant="ghost"
                        onClick={() => patchItem(item.id, { claimed: false })}
                        aria-label={`Remove claim: ${item.label}`}
                        disabled={busy}
                        className="min-h-11"
                      >
                        Remove claim
                      </Button>
                    ) : null}
                  </div>
                  <SyncMarker item={item} />
                </div>
                {canRemove ? (
                  <IconButton
                    label={`Remove ${item.label}`}
                    variant="danger"
                    icon={<Trash2 className="w-4 h-4" />}
                    onClick={() => remove(item.id, `"${item.label}"`)}
                    disabled={busy}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        </>
      )}
    </div>
  );
}
