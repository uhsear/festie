import { create, StateCreator } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { getStorage } from '../platform/storage';
import { hasLeftFestival, useFestivalDataStore } from './festivalDataStore';
import { useWeatherStore } from './weatherStore';
import { useCrewStore } from './crewStore';
import { useAuthStore } from './authStore';
import type { FestivalSet } from '../types';

// ── F5: "Download this festival for offline" keystone ──────────────────────
//
// This store is the EXPLICIT, user-driven download that makes every DURING-
// festival offline feature actually work. It does NOT re-implement any fetch:
// it ORCHESTRATES the existing loaders (selectFestival / loadProfiles /
// selectCrew + the crew sub-resource loaders) so each populates its OWN
// persisted store (festivalDataStore + crewStore zustand-persist). It then
// loads weather into weatherStore (zustand-persist, so it works offline on web
// and mobile) and prefetches artist art so the web service worker caches the
// PUBLIC assets (see vite.config.ts runtimeCaching).
//
// Division of labor (the security guardrail, mirrored in vite.config.ts):
//   - SW caches ONLY public GETs (festivals, weather, images) — URL-keyed, so
//     a per-user endpoint would leak across accounts on a shared device.
//   - Per-user data (profiles, crew) stays in zustand-persist, scoped by the
//     existing `_cachedFestivalId` / `_cachedCrewId` staleness guards.
//
// One section failing marks ONLY that section `error`; the rest still succeed,
// so a flaky weather endpoint never blocks the schedule/picks/crew download.

export type ReadinessStatus = 'idle' | 'syncing' | 'ready' | 'error';

export interface SectionReadiness {
  status: ReadinessStatus;
  /** epoch-ms of the last successful sync of this section (null until ready). */
  syncedAt: number | null;
}

/** The five downloadable sections of a festival. */
type ReadinessSection = 'schedule' | 'picks' | 'crew' | 'weather' | 'art';

export interface FestivalReadiness {
  schedule: SectionReadiness;
  picks: SectionReadiness;
  crew: SectionReadiness;
  weather: SectionReadiness;
  art: SectionReadiness;
}

const SECTIONS: ReadinessSection[] = ['schedule', 'picks', 'crew', 'weather', 'art'];

function emptySection(): SectionReadiness {
  return { status: 'idle', syncedAt: null };
}

function emptyReadiness(): FestivalReadiness {
  return {
    schedule: emptySection(),
    picks: emptySection(),
    crew: emptySection(),
    weather: emptySection(),
    art: emptySection(),
  };
}

// Cap how many artist images we prefetch so a huge lineup can't issue thousands
// of image requests (and the SW art cache is bounded to ~300 entries anyway).
const MAX_ART_PREFETCH = 120;

/**
 * Loaders the orchestrator drives. Defaulted to the real store actions; the
 * `deps` override exists so tests can mock every loader without a live network.
 */
export interface DownloadDeps {
  selectFestival: (festivalId: string) => Promise<void>;
  loadProfiles: (festivalId: string) => Promise<void>;
  selectCrew: (crewId: string) => Promise<void>;
  loadMeetingPoints: (crewId: string) => Promise<void>;
  loadPolls: (crewId: string) => Promise<void>;
  loadExpenses: (crewId: string) => Promise<void>;
  loadActivity: (crewId: string) => Promise<void>;
  /** Load weather for the festival into weatherStore. */
  fetchWeather: (festivalId: string) => Promise<void>;
  /** Read the loaded sets so art prefetch can collect artist image URLs. */
  getSets: () => FestivalSet[];
  /** Prefetch one image URL into the (web) SW CacheFirst art cache. */
  prefetchImage: (url: string) => Promise<void>;
}

function defaultDeps(): DownloadDeps {
  // Who was signed in, and how old the profiles were, when the schedule step began.
  let scheduleStart: { userId: string | undefined; profilesCachedAt: number | null } | null = null;
  return {
    selectFestival: (festivalId) => {
      const { selectFestival, _profilesCachedAt } = useFestivalDataStore.getState();
      scheduleStart = { userId: useAuthStore.getState().user?.id, profilesCachedAt: _profilesCachedAt };
      return selectFestival(festivalId);
    },
    // Profiles need a session (401 for guests), and a guest's picks already live on the device, so there is
    // nothing to fetch. Calling it anyway fails the load and replaces the Picks screen with an error.
    loadProfiles: async (festivalId) => {
      const userId = useAuthStore.getState().user?.id;
      if (!userId) return;
      const { loadProfiles, _cachedFestivalId, _profilesCachedAt } = useFestivalDataStore.getState();
      // A new stamp means the schedule step already read this user's profiles. A failed read leaves the old
      // stamp, and a guest's schedule step stamps without reading any.
      const alreadyRead =
        scheduleStart?.userId === userId &&
        _cachedFestivalId === festivalId &&
        _profilesCachedAt !== scheduleStart.profilesCachedAt;
      if (!alreadyRead) await loadProfiles(festivalId);
    },
    selectCrew: (crewId) => useCrewStore.getState().selectCrew(crewId),
    loadMeetingPoints: (crewId) => useCrewStore.getState().loadMeetingPoints(crewId),
    loadPolls: (crewId) => useCrewStore.getState().loadPolls(crewId),
    loadExpenses: (crewId) => useCrewStore.getState().loadExpenses(crewId),
    loadActivity: (crewId) => useCrewStore.getState().loadActivity(crewId),
    // The body is kept in weatherStore (zustand-persist), so weather works
    // offline on mobile as well as on web. The weather route needs a session (401 for guests), so a guest
    // skips it, like profiles: otherwise the step errors forever and the checklist can never finish.
    fetchWeather: async (festivalId) => {
      if (!useAuthStore.getState().user) return;
      await useWeatherStore.getState().loadWeather(festivalId);
    },
    getSets: () => useFestivalDataStore.getState().sets,
    prefetchImage: async (url) => {
      // Best-effort image warm: a GET routes the response into the SW CacheFirst
      // art cache. `no-store` is NOT used — we WANT the SW to cache it.
      if (typeof fetch !== 'function') return;
      await fetch(url, { mode: 'no-cors' });
    },
  };
}

/** Collect unique artist photo URLs from the loaded sets, bounded. */
export function collectArtUrls(sets: FestivalSet[], limit = MAX_ART_PREFETCH): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const s of sets) {
    for (const a of s.artists ?? []) {
      const url = a.photo;
      if (url && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
        if (urls.length >= limit) return urls;
      }
    }
  }
  return urls;
}

interface OfflineReadinessState {
  /** Per-festival readiness, keyed by festivalId. */
  byFestival: Record<string, FestivalReadiness>;
  /** The festivalId currently downloading, or null when idle. */
  downloadingFestivalId: string | null;
}

interface OfflineReadinessActions {
  /**
   * Orchestrate a full offline download for `festivalId` (and `crewId` if the
   * user has an active crew). Drives the existing loaders so each populates its
   * persisted store; fetches weather + prefetches art for the SW cache. Each
   * section runs independently — one failure marks only that section `error`.
   * Resolves when every section has settled (it never throws). If the user opens
   * another festival or crew meanwhile, the unfinished sections go back to their
   * state from before the download.
   */
  downloadForOffline: (festivalId: string, crewId?: string, deps?: Partial<DownloadDeps>) => Promise<void>;
  /** Read a festival's readiness (returns an all-idle snapshot when absent). */
  getReadiness: (festivalId: string) => FestivalReadiness;
  /** Clear a festival's readiness (e.g. on logout / account switch). */
  clearReadiness: (festivalId: string) => void;
}

type OfflineReadinessStore = OfflineReadinessState & OfflineReadinessActions;

const store: StateCreator<OfflineReadinessStore> = (set, get) => {
  // Patch a single section of a festival's readiness, preserving the others.
  function patchSection(festivalId: string, section: ReadinessSection, next: SectionReadiness): void {
    set((state) => {
      const current = state.byFestival[festivalId] ?? emptyReadiness();
      return {
        byFestival: {
          ...state.byFestival,
          [festivalId]: { ...current, [section]: next },
        },
      };
    });
  }

  // Run one section's loader inside its own try/catch so a single failure marks
  // ONLY that section `error` and never rejects the overall download. Once
  // `hasLeft` is true the loader's answer was dropped, so the section stays
  // "syncing" and the end of the download restores it.
  async function runSection(
    festivalId: string,
    section: ReadinessSection,
    fn: () => Promise<void>,
    hasLeft = () => hasLeftFestival(festivalId),
  ): Promise<void> {
    // A section with a syncedAt was ready before this run (only success sets it).
    const prev = get().byFestival[festivalId]?.[section];
    const syncedBefore = prev?.syncedAt ?? null;
    patchSection(festivalId, section, { status: 'syncing', syncedAt: syncedBefore });
    try {
      await fn();
      if (hasLeft()) return;
      patchSection(festivalId, section, { status: 'ready', syncedAt: Date.now() });
    } catch {
      if (hasLeft()) return;
      // A failed refresh must not overwrite good persisted data: a section that
      // was synced before stays ready with its old timestamp.
      patchSection(festivalId, section, { status: syncedBefore === null ? 'error' : 'ready', syncedAt: syncedBefore });
    }
  }

  return {
    byFestival: {},
    downloadingFestivalId: null,

    downloadForOffline: async (festivalId, crewId, depsOverride) => {
      const d: DownloadDeps = { ...defaultDeps(), ...depsOverride };
      const before = settleStored(get().byFestival[festivalId] ?? null);
      // activeCrew is null while another crew opens, so compare it with the crew that was open at the start.
      const crewAtStart = useCrewStore.getState().activeCrew?.id;
      const hasLeftCrew = () => {
        const openCrew = useCrewStore.getState().activeCrew?.id;
        return hasLeftFestival(festivalId) || (openCrew !== crewAtStart && openCrew !== crewId);
      };
      // Seed an all-syncing snapshot up front so the UI shows progress for every
      // section immediately.
      set((state) => {
        const seeded: FestivalReadiness = { ...before };
        for (const sec of SECTIONS) {
          // Crew stays idle when there's no crew to download.
          if (sec === 'crew' && !crewId) continue;
          seeded[sec] = { status: 'syncing', syncedAt: before[sec].syncedAt };
        }
        return { byFestival: { ...state.byFestival, [festivalId]: seeded }, downloadingFestivalId: festivalId };
      });

      try {
        // 1) Schedule MUST run (and complete) first: it populates `sets`, which
        //    art prefetch reads. The rest run in parallel after.
        await runSection(festivalId, 'schedule', () => d.selectFestival(festivalId));
        if (hasLeftFestival(festivalId)) return;

        await Promise.all([
          runSection(festivalId, 'picks', () => d.loadProfiles(festivalId)),
          runSection(festivalId, 'weather', () => d.fetchWeather(festivalId)),
          runSection(festivalId, 'art', async () => {
            const urls = collectArtUrls(d.getSets());
            // Best-effort: a single failed image must not fail the section.
            await Promise.allSettled(urls.map((u) => d.prefetchImage(u)));
          }),
          crewId && !hasLeftCrew()
            ? runSection(
                festivalId,
                'crew',
                async () => {
                  await d.selectCrew(crewId);
                  if (hasLeftCrew()) return;
                  // Sub-resources are best-effort: a crew with no polls/expenses
                  // still counts as "crew downloaded" once selectCrew succeeds.
                  await Promise.allSettled([
                    d.loadMeetingPoints(crewId),
                    d.loadPolls(crewId),
                    d.loadExpenses(crewId),
                    d.loadActivity(crewId),
                  ]);
                },
                hasLeftCrew,
              )
            : Promise.resolve(),
        ]);
      } finally {
        set((state) => {
          const current = state.byFestival[festivalId];
          if (!current) return { downloadingFestivalId: null };
          const settled = { ...current };
          for (const sec of SECTIONS) {
            if (settled[sec].status === 'syncing') settled[sec] = before[sec];
          }
          return { byFestival: { ...state.byFestival, [festivalId]: settled }, downloadingFestivalId: null };
        });
      }
    },

    getReadiness: (festivalId) => get().byFestival[festivalId] ?? emptyReadiness(),

    clearReadiness: (festivalId) => {
      set((state) => {
        if (!(festivalId in state.byFestival)) return {};
        const next = { ...state.byFestival };
        delete next[festivalId];
        return { byFestival: next };
      });
    },
  };
};

/** No download survives a reload, so a section stored as syncing is ready if it was saved before, otherwise idle. */
function settleStored(stored: Partial<FestivalReadiness> | null): FestivalReadiness {
  const settled = { ...emptyReadiness(), ...stored };
  for (const sec of SECTIONS) {
    const { status, syncedAt } = settled[sec];
    if (status === 'syncing') settled[sec] = { status: syncedAt == null ? 'idle' : 'ready', syncedAt };
  }
  return settled;
}

export const useOfflineReadinessStore = create<OfflineReadinessStore>()(
  persist(store, {
    name: 'festie-offline-readiness',
    storage: createJSONStorage(() => getStorage()),
    // Persist only the readiness map so the checklist survives a cold start and
    // can render "Ready · synced N ago" with N advancing from the device clock.
    // `downloadingFestivalId` is transient (a download never survives a reload).
    partialize: (state) => ({ byFestival: state.byFestival }),
    merge: (persisted, current) => {
      const saved = (persisted as Partial<OfflineReadinessState> | undefined)?.byFestival;
      if (!saved) return current;
      return {
        ...current,
        byFestival: Object.fromEntries(Object.entries(saved).map(([id, r]) => [id, settleStored(r)])),
      };
    },
  }),
);

/**
 * A guest download skips weather and picks (both need a session) yet records them as ready. When that guest
 * signs in nothing was cached for the account, so reset those two and let the checklist ask for a new download.
 * authStore calls this: a subscription here would break the authStore -> resetStores -> this store import cycle.
 */
export function resetGuestSections(): void {
  const { byFestival } = useOfflineReadinessStore.getState();
  const next = Object.fromEntries(
    Object.entries(byFestival).map(([id, r]) => [id, { ...r, picks: emptySection(), weather: emptySection() }]),
  );
  useOfflineReadinessStore.setState({ byFestival: next });
}
