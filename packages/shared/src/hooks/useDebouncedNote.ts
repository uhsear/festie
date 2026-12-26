import { useCallback, useEffect, useRef, useState } from 'react';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useUIStore } from '../stores/uiStore';
import { NOTE_TOO_LONG_CODE } from '../services/pickDeltas';

/**
 * 'joined': the note also changed on another device, and both texts are kept. 'tooLong': they do not fit in one
 * note, so this one is not saved.
 */
export type NoteSaveStatus = 'idle' | 'saving' | 'saved' | 'queued' | 'failed' | 'joined' | 'tooLong';

export interface UseDebouncedNoteArgs {
  festivalId: string | undefined;
  profileId: string | undefined;
  /** set.id */
  noteKey: string;
  initialValue: string;
  /** Default 500. */
  delayMs?: number;
  onSaved?: () => void;
  onError?: (err: unknown) => void;
}

interface UseDebouncedNoteReturn {
  value: string;
  setValue: (v: string) => void;
  retry: () => void;
  status: NoteSaveStatus;
}

interface PendingSave {
  timer: ReturnType<typeof setTimeout>;
  festivalId: string;
  noteKey: string;
}

/**
 * An editable note draft that saves through the store after `delayMs` of no
 * typing. A pending save is flushed, never dropped, when the component
 * unmounts (sheet closed right after typing), when the note key changes, and
 * on web `pagehide`.
 */
export function useDebouncedNote({
  festivalId,
  profileId,
  noteKey,
  initialValue,
  delayMs = 500,
  onSaved,
  onError,
}: UseDebouncedNoteArgs): UseDebouncedNoteReturn {
  const [value, setValueState] = useState(initialValue);
  const [status, setStatus] = useState<NoteSaveStatus>('idle');
  const valueRef = useRef(initialValue);
  const pendingRef = useRef<PendingSave | null>(null);
  // A new object per edit, null once the latest edit is saved. A failed save keeps it, so Try again still has the text.
  const unsavedEditRef = useRef<object | null>(null);
  // The text this field was last in step with the store on: what the person types over.
  const baseRef = useRef(initialValue);
  // Texts of this field that were refused as too long. The next save replaces them in the list of failed changes.
  const refusedRef = useRef<string[]>([]);
  const mountedRef = useRef(false);
  // Latest props for the timer and the unmount flush, which outlive the render that scheduled them.
  const argsRef = useRef({ festivalId, profileId, noteKey, delayMs, onSaved, onError });
  argsRef.current = { festivalId, profileId, noteKey, delayMs, onSaved, onError };

  const send = useCallback((note: string, key: string, fid: string) => {
    const { onSaved: saved, onError: failed } = argsRef.current;
    const sentEdit = unsavedEditRef.current;
    if (mountedRef.current) setStatus('saving');
    const storedNote = () => useFestivalDataStore.getState().currentProfile?.notes?.[key];
    // The store can hold a newer note of another device that this field never showed. Then the save names its own base.
    const stored = storedNote();
    const typedOverOther = stored !== undefined && stored !== baseRef.current;
    const bases = typedOverOther || refusedRef.current.length > 0 ? [baseRef.current, ...refusedRef.current] : undefined;
    // A late answer for the note this field showed before must not touch the one it shows now.
    const sameNote = () => argsRef.current.noteKey === key;
    useFestivalDataStore
      .getState()
      .saveNote({ festivalId: fid, setId: key, note, ...(bases && { bases }) })
      .then(
        (outcome) => {
          const latest = unsavedEditRef.current === sentEdit;
          if (latest) unsavedEditRef.current = null;
          if (sameNote()) {
            baseRef.current = note;
            refusedRef.current = [];
          }
          if (latest && sameNote() && outcome === 'joined') {
            baseRef.current = valueRef.current = storedNote() ?? note;
            setValueState(valueRef.current);
          }
          if (mountedRef.current && sameNote()) setStatus(outcome ?? (useUIStore.getState().offlineMode ? 'queued' : 'saved'));
          saved?.();
        },
        (err: unknown) => {
          const tooLong = (err as { code?: string } | null)?.code === NOTE_TOO_LONG_CODE;
          if (tooLong && sameNote()) refusedRef.current.push(note);
          if (mountedRef.current && sameNote()) setStatus(tooLong ? 'tooLong' : 'failed');
          failed?.(err);
        },
      );
  }, []);

  const flush = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingRef.current = null;
    send(valueRef.current, pending.noteKey, pending.festivalId);
  }, [send]);

  const setValue = useCallback(
    (v: string) => {
      valueRef.current = v;
      unsavedEditRef.current = {};
      setValueState(v);
      if (pendingRef.current) clearTimeout(pendingRef.current.timer);
      pendingRef.current = null;
      const { festivalId: fid, profileId: pid, noteKey: key, delayMs: delay } = argsRef.current;
      if (!fid || !pid) return;
      pendingRef.current = { festivalId: fid, noteKey: key, timer: setTimeout(flush, delay) };
    },
    [flush],
  );

  const retry = useCallback(() => {
    if (pendingRef.current) {
      flush();
      return;
    }
    const { festivalId: fid, profileId: pid, noteKey: key } = argsRef.current;
    if (fid && pid) send(valueRef.current, key, fid);
  }, [flush, send]);

  // Re-seed unconditionally only when the note or profile actually changes, not on
  // every new profile object: background refreshes (AppState foreground,
  // offline-readiness download) hand back a fresh profile reference with the same
  // id, and re-seeding on those clobbers whatever the user is mid-typing.
  const seedKey = `${profileId ?? ''}|${noteKey}`;
  useEffect(() => {
    flush(); // save text typed under the previous key before replacing it
    unsavedEditRef.current = null;
    refusedRef.current = [];
    baseRef.current = valueRef.current = initialValue;
    setValueState(initialValue);
    setStatus('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: reseed on key change only (see comment above)
  }, [seedKey]);

  // A field with no unsaved edit follows the store. Otherwise the next keystroke
  // would overwrite a newer note from another device with the old text.
  useEffect(() => {
    if (unsavedEditRef.current) return;
    baseRef.current = valueRef.current = initialValue;
    setValueState(initialValue);
  }, [initialValue]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flush();
    };
  }, [flush]);

  // React Native has `window` but no addEventListener.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [flush]);

  return { value, setValue, retry, status };
}
