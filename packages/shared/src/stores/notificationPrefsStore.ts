import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { getStorage } from '../platform/storage';
import { api } from '../services/api';
import { mapErrorToUserMessage } from '../services/errors';
import { isValidTimeZone } from '../utils/festivalTime';

/**
 * Per-user notification preferences, backed by GET/PUT /notifications/prefs.
 * (Named NotificationPreferences to avoid clashing with the legacy
 * domain.ts `NotificationPrefs` shape, which does not match this endpoint.)
 * The backend stores booleans as 0/1, so reads are normalized to booleans.
 * DND times are 'HH:MM' (24h) strings or null.
 */
interface NotificationPreferences {
  crewUpdates: boolean;
  setReminders: boolean;
  scheduleChanges: boolean;
  /** M3 re-engagement: new lineup published for a festival you attended before. */
  lineupDrops: boolean;
  /** M3 re-engagement: a prior crew was reformed for a new festival (you were invited). */
  crewReformed: boolean;
  /** M3 re-engagement: your festival wrap-up recap is ready. */
  wrapReady: boolean;
  /** Crew push types. No sender exists yet for these four. */
  crewMeetingPoints: boolean;
  crewPolls: boolean;
  crewMoney: boolean;
  crewRides: boolean;
  /** "Looking for you" nudges from a crewmate. */
  crewNudges: boolean;
  /** Lead minutes for reminders on every Must-see pick; null = off. */
  mustSeeReminderMinutes: 5 | 10 | 15 | 30 | 60 | null;
  dndStart: string | null;
  dndEnd: string | null;
  /** IANA zone the quiet-hours window is read in; null = server clock. */
  dndTimeZone: string | null;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  crewUpdates: true,
  setReminders: true,
  scheduleChanges: true,
  lineupDrops: true,
  crewReformed: true,
  wrapReady: true,
  crewMeetingPoints: true,
  crewPolls: true,
  crewMoney: true,
  crewRides: true,
  crewNudges: true,
  mustSeeReminderMinutes: null,
  dndStart: null,
  dndEnd: null,
  dndTimeZone: null,
};

function toBool(v: unknown, dflt: boolean): boolean {
  if (v === undefined || v === null) return dflt;
  return v === true || v === 1 || v === '1';
}

const MUST_SEE_MINUTES = [5, 10, 15, 30, 60] as const;

function toMustSeeMinutes(v: unknown): NotificationPreferences['mustSeeReminderMinutes'] {
  return (MUST_SEE_MINUTES as readonly unknown[]).includes(v) ? (v as (typeof MUST_SEE_MINUTES)[number]) : null;
}

function normalize(raw: Record<string, unknown> | null | undefined): NotificationPreferences {
  const r = raw || {};
  return {
    crewUpdates: toBool(r.crewUpdates, true),
    setReminders: toBool(r.setReminders, true),
    scheduleChanges: toBool(r.scheduleChanges, true),
    lineupDrops: toBool(r.lineupDrops, true),
    crewReformed: toBool(r.crewReformed, true),
    wrapReady: toBool(r.wrapReady, true),
    crewMeetingPoints: toBool(r.crewMeetingPoints, true),
    crewPolls: toBool(r.crewPolls, true),
    crewMoney: toBool(r.crewMoney, true),
    crewRides: toBool(r.crewRides, true),
    crewNudges: toBool(r.crewNudges, true),
    mustSeeReminderMinutes: toMustSeeMinutes(r.mustSeeReminderMinutes),
    dndStart: (r.dndStart as string) ?? null,
    dndEnd: (r.dndEnd as string) ?? null,
    dndTimeZone: (r.dndTimeZone as string) ?? null,
  };
}

function deviceTimeZone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(tz) ? tz : null;
  } catch {
    return null;
  }
}

interface NotificationPrefsState {
  prefs: NotificationPreferences;
  loaded: boolean;
  isLoading: boolean;
  error: string | null;
  /** User id the prefs belong to; it outlives a session that ended without a sign-out. */
  ownerId?: string;
  loadPrefs: () => Promise<void>;
  updatePrefs: (patch: PrefsPatch) => Promise<void>;
  /** Re-pin quiet hours to the device zone when it changed since they were saved. */
  syncTimeZone: () => void;
}

type PrefsPatch = Partial<NotificationPreferences>;

// Counts sign-outs, so an answer to the account that left is dropped instead of saved for the next one.
let signOuts = 0;

// Saves still out, oldest first, over the last prefs the server confirmed.
// `confirmed` is only current while a save is out; otherwise the store's prefs are the confirmed ones.
let inFlight: PrefsPatch[] = [];
let confirmed = DEFAULT_NOTIFICATION_PREFS;
const withInFlight = (): NotificationPreferences => Object.assign({}, confirmed, ...inFlight);

export const useNotificationPrefsStore = create<NotificationPrefsState>()(
  persist(
    (set, get) => {
      /** Show the patch at once and send it; a failure puts the confirmed values back. */
      const save = async (patch: PrefsPatch) => {
        const entry = { ...patch };
        if (!inFlight.length) confirmed = get().prefs;
        inFlight.push(entry);
        set({ prefs: withInFlight() });
        const settle = (accepted: boolean) => {
          const at = inFlight.indexOf(entry);
          if (at < 0) return; // the account left
          if (accepted) {
            confirmed = { ...confirmed, ...entry };
            // An older save of the same key that is still out must not cover this value.
            const keys = Object.keys(entry) as (keyof NotificationPreferences)[];
            for (const older of inFlight.slice(0, at)) keys.forEach((k) => delete older[k]);
          }
          inFlight.splice(at, 1);
          set({ prefs: withInFlight() });
        };
        try {
          // Server accepts the patch and merges; keep the sent value rather
          // than re-deriving from the response (its shape isn't guaranteed full).
          await api.put('/notifications/prefs', patch);
        } catch (err) {
          settle(false);
          throw err;
        }
        settle(true);
      };

      return {
        prefs: DEFAULT_NOTIFICATION_PREFS,
        loaded: false,
        isLoading: false,
        error: null,

        loadPrefs: async () => {
          const session = signOuts;
          set({ isLoading: true, error: null });
          try {
            const raw = await api.get<Record<string, unknown>>('/notifications/prefs');
            if (session !== signOuts) return;
            confirmed = normalize(raw);
            set({ prefs: withInFlight(), loaded: true, isLoading: false });
            // Quiet hours follow the phone when the user travels; foreground returns call syncTimeZone too.
            get().syncTimeZone();
          } catch (err) {
            if (session === signOuts) {
              set({ error: mapErrorToUserMessage(err, "Couldn't load your notification settings. Try again."), isLoading: false });
            }
            throw err;
          }
        },

        syncTimeZone: () => {
          const { prefs, loaded } = get();
          const device = deviceTimeZone();
          if (!loaded || !prefs.dndStart || !device || device === prefs.dndTimeZone) return;
          // Not updatePrefs: a failed background sync must not show a save error the user never caused.
          // It reverts quietly; the next foreground return retries.
          save({ dndTimeZone: device }).catch(() => {});
        },

        updatePrefs: async (patch: PrefsPatch) => {
          set({ error: null });
          const session = signOuts;
          // Setting a quiet-hours window pins it to the zone the user is in right now.
          if (typeof patch.dndStart === 'string') patch = { ...patch, dndTimeZone: deviceTimeZone() };
          try {
            await save(patch);
          } catch (err) {
            if (session === signOuts) {
              set({ error: mapErrorToUserMessage(err, "Couldn't save your notification settings. Try again.") });
            }
            throw err;
          }
        },
      };
    },
    {
      name: 'festie-notification-prefs',
      storage: createJSONStorage(() => getStorage()),
      // The phone plans its reminders from these after a restart without signal, so a save that is
      // still out stays off the disk. `loaded` stays out too: it means the server answered in this session.
      partialize: (state) => ({ prefs: inFlight.length ? confirmed : state.prefs, ownerId: state.ownerId }),
      merge: (persisted, current) => {
        // Async storage can answer after the server did.
        if (current.loaded) return current;
        const saved = persisted as Partial<NotificationPrefsState> | undefined;
        // Or after another account signed in.
        if (current.ownerId && saved?.ownerId && saved.ownerId !== current.ownerId) return current;
        // A blob from an older build lacks the keys added since.
        confirmed = { ...DEFAULT_NOTIFICATION_PREFS, ...saved?.prefs };
        return { ...current, prefs: withInFlight(), ownerId: current.ownerId ?? saved?.ownerId };
      },
    },
  ),
);

// A set() before async storage answered saved the defaults over the blob, so save the restored prefs again.
useNotificationPrefsStore.persist.onFinishHydration(() => useNotificationPrefsStore.setState({}));

// Only resetAllStores and an account change put the default object itself back with every flag clear.
useNotificationPrefsStore.subscribe((s) => {
  if (s.prefs === DEFAULT_NOTIFICATION_PREFS && !s.loaded && !s.isLoading && !s.error) {
    signOuts += 1;
    inFlight = [];
  }
});

/** Tie the prefs to the signed-in user; another account's prefs return to the defaults first. */
export function claimNotificationPrefs(userId: string): void {
  const { ownerId } = useNotificationPrefsStore.getState();
  if (ownerId === userId) return;
  useNotificationPrefsStore.setState({
    ...(ownerId && { prefs: DEFAULT_NOTIFICATION_PREFS, loaded: false, isLoading: false, error: null }),
    ownerId: userId,
  });
}
