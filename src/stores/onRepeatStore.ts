import { create } from 'zustand';
import type { Track } from '@/services/music/types';
import { isOnRepeatEligible, rankOnRepeatTracks } from '@/services/history/onRepeatEngine';
import { useAnalyticsStore } from '@/stores/analyticsStore';

const ON_REPEAT_KEY = 'eclune:on-repeat-v1';
const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ALGORITHM_VERSION = 2;

interface PersistedOnRepeat {
  trackIds: string[];
  updatedAt: number;
  eligible: boolean;
  algorithmVersion: number;
}

export interface OnRepeatState {
  onRepeatTracks: Track[];
  eligible: boolean;
  updatedAt: number;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  evaluateAndRefresh: (force?: boolean) => Promise<void>;
  refreshOnRepeat: () => Promise<void>;
  reset: () => Promise<void>;
  saveAsPlaylist: (
    createPlaylist: (
      name: string,
      tracks?: Track[],
      meta?: { description?: string; cover?: string }
    ) => { id: string; name: string }
  ) => { id: string; name: string };
}

function readPersisted(): PersistedOnRepeat | null {
  try {
    const raw = localStorage.getItem(ON_REPEAT_KEY);
    return raw ? (JSON.parse(raw) as PersistedOnRepeat) : null;
  } catch {
    return null;
  }
}

function writePersisted(payload: PersistedOnRepeat): void {
  try {
    localStorage.setItem(ON_REPEAT_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

function removePersisted(): void {
  try {
    localStorage.removeItem(ON_REPEAT_KEY);
  } catch {
    // ignore
  }
}

export const useOnRepeatStore = create<OnRepeatState>((set, get) => ({
  onRepeatTracks: [],
  eligible: false,
  updatedAt: 0,
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    const persisted = readPersisted();
    const events = useAnalyticsStore.getState().events;
    const now = Date.now();
    const eligible = isOnRepeatEligible(events, now);

    if (!eligible) {
      set({ onRepeatTracks: [], eligible: false, updatedAt: 0, hydrated: true });
      if (persisted?.trackIds?.length) removePersisted();
      return;
    }

    const isStale =
      !persisted?.updatedAt ||
      persisted.algorithmVersion !== ALGORITHM_VERSION ||
      now - persisted.updatedAt >= REFRESH_INTERVAL_MS;
    let tracks: Track[] = [];
    let updatedAt = persisted?.updatedAt || 0;

    if (!isStale && persisted?.trackIds?.length) {
      const trackMap = new Map<string, Track>();
      for (const ev of events) {
        if (ev?.track?.id) trackMap.set(ev.track.id, ev.track);
      }
      tracks = persisted.trackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t && t.availability !== 'metadata'));
    }

    if (isStale || tracks.length === 0) {
      tracks = rankOnRepeatTracks(events, now);
      updatedAt = now;
      writePersisted({
        trackIds: tracks.map((t) => t.id),
        updatedAt,
        eligible: true,
        algorithmVersion: ALGORITHM_VERSION,
      });
    }

    set({ onRepeatTracks: tracks, eligible: true, updatedAt, hydrated: true });
  },

  evaluateAndRefresh: async (force = false) => {
    const events = useAnalyticsStore.getState().events;
    const now = Date.now();
    const eligible = isOnRepeatEligible(events, now);

    if (!eligible) {
      if (get().eligible || get().onRepeatTracks.length > 0) {
        set({ onRepeatTracks: [], eligible: false, updatedAt: 0 });
        removePersisted();
      }
      return;
    }

    const wasEligible = get().eligible;
    const isStale = !get().updatedAt || now - get().updatedAt >= REFRESH_INTERVAL_MS;

    if (force || !wasEligible || isStale || get().onRepeatTracks.length === 0) {
      const tracks = rankOnRepeatTracks(events, now);
      set({ onRepeatTracks: tracks, eligible: true, updatedAt: now });
      writePersisted({
        trackIds: tracks.map((t) => t.id),
        updatedAt: now,
        eligible: true,
        algorithmVersion: ALGORITHM_VERSION,
      });
    }
  },

  refreshOnRepeat: async () => {
    await get().evaluateAndRefresh(true);
  },

  reset: async () => {
    set({ onRepeatTracks: [], eligible: false, updatedAt: 0 });
    removePersisted();
  },

  saveAsPlaylist: (createPlaylist) => {
    const { onRepeatTracks, updatedAt } = get();
    const dateStr = new Date(updatedAt || Date.now()).toLocaleDateString();
    return createPlaylist('On Repeat (Saved)', onRepeatTracks, {
      description: `Saved from On Repeat on ${dateStr}. Made for You.`,
    });
  },
}));

if (typeof window !== 'undefined') {
  void useOnRepeatStore.getState().hydrate();
  (window as unknown as Record<string, unknown>).__onRepeatStore = useOnRepeatStore;
}
