import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useFestivalStore, useFestivalDataStore, selectMyPicks } from '../stores/festivalStore';
import type { FestivalDataState, PickSyncEntry } from '../stores/festivalDataStore';
import { useCrewStore } from '../stores/crewStore';
import { useModerationStore } from '../stores/moderationStore';
import { Priority, Profile, SavePickRequest, SaveNoteRequest, SaveReminderRequest } from '../types';
import { useCurrentFestivalCrew } from './useActiveCrew';
import { useUnblockedProfiles } from './useCrew';

export type { PickSyncEntry } from '../stores/festivalDataStore';

/**
 * One set's pick write state (pending clock / Retry chip). Selects only this
 * set's entry, so a card re-renders only when its own pick's state changes.
 */
export function usePickSync(setId: string): { sync: PickSyncEntry | undefined; retry: () => Promise<void> } {
  const sync = useFestivalDataStore((s) => s.pickSync[setId]);
  const retryPick = useFestivalDataStore((s) => s.retryPick);
  const retry = useCallback(() => retryPick(setId), [retryPick, setId]);
  return { sync, retry };
}

/**
 * True with a profile, or once a festival is chosen: a guest's pick stays on the
 * device and a signed-in user's first pick joins the festival.
 */
export function useCanPick(): boolean {
  const hasProfile = useFestivalDataStore((s) => !!s.currentProfile);
  const hasFestival = useFestivalDataStore((s) => !!s.currentFestivalId);
  return hasProfile || hasFestival;
}

/** Someone else's pick of a set, with what an avatar needs. */
export interface OtherPick {
  profileId: string;
  priority: Priority;
  name?: string;
  avatarUrl?: string | null;
}

/** The server sends the photo on each profile; the slim offline copy has none. */
const profilePhoto = (p: Profile) => (p as { avatarUrl?: string | null }).avatarUrl;

/** User ids of the selected festival's open crew, or null without one. An empty crew stays an empty set. */
function useCrewUserIds(): Set<string> | null {
  const hasCrew = !!useCurrentFestivalCrew();
  const crewMembers = useCrewStore((state) => state.crewMembers);
  return useMemo(() => (hasCrew ? new Set(crewMembers.map((m) => m.userId)) : null), [hasCrew, crewMembers]);
}

interface UsePicksReturn {
  canPick: boolean;
  savePick: (festivalId: string, setId: string, priority: Priority | null) => Promise<void>;
  removePick: (festivalId: string, setId: string) => Promise<void>;
  saveNote: (festivalId: string, setId: string, note: string) => Promise<void>;
  saveReminder: (festivalId: string, setId: string, minutes: number | null) => Promise<void>;
  getMyPick: (setId: string) => Priority | null | undefined;
  getMyNote: (setId: string) => string | undefined;
  getMyReminder: (setId: string) => number | undefined;
  /** Picks of a set by the open crew, or by the mates of all your crews when none is open (the server sends no one else's). */
  getOtherPicks: (setId: string) => OtherPick[];
  /** How many other attendees picked a set, crew or not (anonymous; 0 when unknown). */
  getPickCount: (setId: string) => number;
}

/** This set's pick for the signed-in user (or guest). Re-renders only when this value changes. */
export function useMyPick(setId: string): Priority | null | undefined {
  return useFestivalStore((state) => {
    if (!state.currentProfile && !state.currentFestivalId) return undefined;
    return selectMyPicks(state)?.[setId] ?? null;
  });
}

export function useMyNote(setId: string): string | undefined {
  return useFestivalStore((state) => state.currentProfile?.notes?.[setId]);
}

export function useMyReminder(setId: string): number | undefined {
  return useFestivalStore((state) => state.currentProfile?.reminders?.[setId]);
}

/**
 * Crew mates' picks of one set, as `usePicks().getOtherPicks(setId)` returns them. A card reads this
 * itself, and re-renders only when this set's own answer changes, not on every crew mate's pick.
 */
export function useOtherPicks(setId: string): OtherPick[] {
  const currentProfileId = useFestivalStore((state) => state.currentProfile?.id);
  const blockedUserIds = useModerationStore((state) => state.blockedUserIds);
  const crewUserIds = useCrewUserIds();
  // Flat [profileId, priority, name, avatarUrl, ...], which useShallow can compare.
  const selectPicks = useMemo(() => {
    // Every mounted card runs this on every store write, so it scans the roster only when the roster changed.
    let scanned: FestivalDataState['allProfiles'] | null = null;
    let flat: Array<string | null | undefined> = [];
    return ({ allProfiles }: FestivalDataState) => {
      if (!currentProfileId || allProfiles === scanned) return flat;
      scanned = allProfiles;
      flat = allProfiles.flatMap((p) => {
        const priority = p.picks?.[setId];
        if (!priority || p.id === currentProfileId || blockedUserIds.includes(p.userId)) return [];
        if (crewUserIds && !crewUserIds.has(p.userId)) return [];
        return [p.id, priority, p.name, profilePhoto(p)];
      });
      return flat;
    };
  }, [currentProfileId, blockedUserIds, crewUserIds, setId]);
  const flat = useFestivalStore(useShallow(selectPicks));
  return useMemo(() => {
    const others: OtherPick[] = [];
    for (let i = 0; i < flat.length; i += 4) {
      others.push({
        profileId: flat[i]!,
        priority: flat[i + 1] as Priority,
        name: flat[i + 2] ?? undefined,
        avatarUrl: flat[i + 3],
      });
    }
    return others;
  }, [flat]);
}

/** Stable action references only. Never re-renders on data writes. */
export function usePickActions(): Pick<UsePicksReturn, 'canPick' | 'savePick' | 'removePick' | 'saveNote' | 'saveReminder'> {
  const canPick = useCanPick();
  const savePick = useFestivalStore((state) => state.savePick);
  const removePick = useFestivalStore((state) => state.removePick);
  const saveNote = useFestivalStore((state) => state.saveNote);
  const saveReminder = useFestivalStore((state) => state.saveReminder);
  return useMemo(
    () => ({
      canPick,
      savePick: (festivalId: string, setId: string, priority: Priority | null) =>
        savePick({ festivalId, setId, priority }),
      removePick: (festivalId: string, setId: string) => removePick(festivalId, setId),
      saveNote: async (festivalId: string, setId: string, note: string) => {
        await saveNote({ festivalId, setId, note });
      },
      saveReminder: (festivalId: string, setId: string, minutes: number | null) =>
        saveReminder({ festivalId, setId, minutes }),
    }),
    [canPick, savePick, removePick, saveNote, saveReminder],
  );
}

export function usePicks(): UsePicksReturn {
  const currentProfile = useFestivalStore((state) => state.currentProfile);
  // Select picks/notes/reminders sub-maps directly so the getMyPick/getMyNote/
  // getMyReminder callbacks only get new identity when THEIR slice changes —
  // not on every write to an unrelated slice (e.g. saving a note doesn't
  // invalidate getMyPick, preventing needless React.memo busts on grid columns).
  const canPick = useCanPick();
  const myPicks = useFestivalStore(selectMyPicks);
  const myNotes = useFestivalStore((state) => state.currentProfile?.notes ?? null);
  const myReminders = useFestivalStore((state) => state.currentProfile?.reminders ?? null);
  const allProfiles = useUnblockedProfiles();
  const pickCounts = useFestivalStore((state) => state.pickCounts);
  const savePick = useFestivalStore((state) => state.savePick);
  const removePick = useFestivalStore((state) => state.removePick);
  const saveNoteStore = useFestivalStore((state) => state.saveNote);
  const saveReminderStore = useFestivalStore((state) => state.saveReminder);

  const handleSavePick = useCallback(
    async (festivalId: string, setId: string, priority: Priority | null) => {
      // NOTE: SavePickRequest.updatedAt/etag are defined (optional) on the type
      // but festivalStore.savePick ignores them — not populating avoids
      // misleading optimistic-locking signals. Re-add if the store wires them.
      const request: SavePickRequest = {
        festivalId,
        setId,
        priority,
      };
      await savePick(request);
    },
    [savePick],
  );

  const handleRemovePick = useCallback(
    async (festivalId: string, setId: string) => {
      await removePick(festivalId, setId);
    },
    [removePick],
  );

  const handleSaveNote = useCallback(
    async (festivalId: string, setId: string, note: string) => {
      const request: SaveNoteRequest = { festivalId, setId, note };
      await saveNoteStore(request);
    },
    [saveNoteStore],
  );

  const handleSaveReminder = useCallback(
    async (festivalId: string, setId: string, minutes: number | null) => {
      const request: SaveReminderRequest = { festivalId, setId, minutes };
      await saveReminderStore(request);
    },
    [saveReminderStore],
  );

  // Defensive reads — `picks` / `notes` are typed as Record but API payloads
  // have occasionally arrived as null when a profile has never had picks/
  // notes written. Bare `currentProfile.picks[setId]` then throws
  // "Cannot read properties of null (reading ...)" inside the /picks render.
  //
  // Each callback depends only on its own sub-map so saving a note doesn't
  // produce a new getMyPick identity (and vice-versa), preventing unnecessary
  // React.memo cache-busts on grid columns that only consume getMyPick.
  const getMyPick = useCallback(
    (setId: string): Priority | null | undefined => {
      if (!canPick) return undefined;
      return myPicks?.[setId] ?? null;
    },
    [canPick, myPicks],
  );

  const getMyNote = useCallback(
    (setId: string): string | undefined => {
      if (!currentProfile) return undefined;
      const notes = myNotes || {};
      return notes[setId];
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentProfile?.id, myNotes],
  );

  const getMyReminder = useCallback(
    (setId: string): number | undefined => {
      if (!currentProfile) return undefined;
      const reminders = myReminders || {};
      return reminders[setId];
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentProfile?.id, myReminders],
  );

  // Depend on the id only (not the whole currentProfile object): toggling your
  // own pick flips the object identity but not your id, so this memo stays
  // stable across self-edits and only recomputes when the roster changes.
  const currentProfileId = currentProfile?.id;
  const crewUserIds = useCrewUserIds();
  const getOtherPicks = useCallback(
    (setId: string): OtherPick[] => {
      if (!currentProfileId) return [];
      return allProfiles
        .filter((p) => p.id !== currentProfileId && (p.picks || {})[setId] && (!crewUserIds || crewUserIds.has(p.userId)))
        .map((p) => ({
          profileId: p.id,
          priority: (p.picks || {})[setId] as Priority,
          name: p.name,
          avatarUrl: profilePhoto(p),
        }));
    },
    [currentProfileId, allProfiles, crewUserIds],
  );

  const getPickCount = useCallback((setId: string): number => pickCounts?.[setId] ?? 0, [pickCounts]);

  return {
    canPick,
    savePick: handleSavePick,
    removePick: handleRemovePick,
    saveNote: handleSaveNote,
    saveReminder: handleSaveReminder,
    getMyPick,
    getMyNote,
    getMyReminder,
    getOtherPicks,
    getPickCount,
  };
}
