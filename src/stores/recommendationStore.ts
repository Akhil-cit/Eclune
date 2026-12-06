import { create } from 'zustand';
import type { Track } from '@/services/music/types';

const STORAGE_KEY = 'nocturne-recommendation-prefs-v1';

export type SmartMixContextSource = 'song' | 'album' | 'artist' | 'playlist' | 'liked' | 'now-playing';

export interface SmartMixSession {
  active: boolean;
  title: string;
  contextLabel?: string;
  contextSource?: SmartMixContextSource;
  seedTrackIds: string[];
  tracks: Track[];
  createdAt: number;
}

interface PersistedPrefs {
  autoplayEnabled: boolean;
  smartShuffleEnabled: boolean;
  excludedTrackIds: string[];
  excludedPlaylistIds: string[];
  skippedTrackIds: string[];
  smartMix: SmartMixSession | null;
}

function stripEphemeralStream(track: Track): Track {
  const { streamUrl: _ignored, ...rest } = track;
  return rest;
}

function isSmartMixValid(mix: SmartMixSession | null | undefined): mix is SmartMixSession {
  return Boolean(mix && mix.active && Array.isArray(mix.tracks) && mix.tracks.length > 0);
}

function loadPrefs(): PersistedPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedPrefs>;
      const smartMix = isSmartMixValid(parsed.smartMix) ? parsed.smartMix : null;
      return {
        autoplayEnabled: parsed.autoplayEnabled ?? true,
        smartShuffleEnabled: parsed.smartShuffleEnabled ?? false,
        excludedTrackIds: Array.isArray(parsed.excludedTrackIds) ? parsed.excludedTrackIds : [],
        excludedPlaylistIds: Array.isArray(parsed.excludedPlaylistIds) ? parsed.excludedPlaylistIds : [],
        skippedTrackIds: Array.isArray(parsed.skippedTrackIds) ? parsed.skippedTrackIds : [],
        smartMix,
      };
    }
  } catch {
    // ignore
  }
  return {
    autoplayEnabled: true,
    smartShuffleEnabled: false,
    excludedTrackIds: [],
    excludedPlaylistIds: [],
    skippedTrackIds: [],
    smartMix: null,
  };
}

function persistPrefs(prefs: PersistedPrefs): void {
  try {
    const sanitized: PersistedPrefs = {
      ...prefs,
      smartMix: prefs.smartMix
        ? {
            ...prefs.smartMix,
            tracks: prefs.smartMix.tracks.slice(0, 100).map(stripEphemeralStream),
          }
        : null,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore
  }
}

export interface RecommendationStoreState {
  autoplayEnabled: boolean;
  smartShuffleEnabled: boolean;
  excludedTrackIds: string[];
  excludedPlaylistIds: string[];
  skippedTrackIds: string[];
  smartMix: SmartMixSession | null;

  setAutoplayEnabled: (enabled: boolean) => void;
  setSmartShuffleEnabled: (enabled: boolean) => void;
  excludeTrack: (trackId: string) => void;
  recordSkippedTrack: (trackId: string) => void;
  excludePlaylist: (playlistId: string) => void;
  activateSmartMix: (
    tracks: Track[],
    options?: {
      title?: string;
      contextLabel?: string;
      contextSource?: SmartMixContextSource;
      seedTrackIds?: string[];
    }
  ) => void;
  dismissSmartMix: () => void;
}

function persistCurrent(state: RecommendationStoreState): void {
  persistPrefs({
    autoplayEnabled: state.autoplayEnabled,
    smartShuffleEnabled: state.smartShuffleEnabled,
    excludedTrackIds: state.excludedTrackIds,
    excludedPlaylistIds: state.excludedPlaylistIds,
    skippedTrackIds: state.skippedTrackIds,
    smartMix: state.smartMix,
  });
}

const initial = loadPrefs();

export const useRecommendationStore = create<RecommendationStoreState>((set, get) => ({
  ...initial,

  setAutoplayEnabled: (autoplayEnabled) => {
    set({ autoplayEnabled });
    persistCurrent(get());
  },

  setSmartShuffleEnabled: (smartShuffleEnabled) => {
    set({ smartShuffleEnabled });
    persistCurrent(get());
  },

  excludeTrack: (trackId) => {
    const prev = get().excludedTrackIds;
    if (prev.includes(trackId)) return;
    const next = [...prev, trackId].slice(-200);
    set({ excludedTrackIds: next });
    persistCurrent(get());
  },

  recordSkippedTrack: (trackId) => {
    const prev = get().skippedTrackIds.filter((id) => id !== trackId);
    const next = [...prev, trackId].slice(-100);
    set({ skippedTrackIds: next });
    persistCurrent(get());
  },

  excludePlaylist: (playlistId) => {
    const prev = get().excludedPlaylistIds;
    if (prev.includes(playlistId)) return;
    const next = [...prev, playlistId].slice(-100);
    set({ excludedPlaylistIds: next });
    persistCurrent(get());
  },

  activateSmartMix: (tracks, options) => {
    if (!tracks.length) return;
    const mix: SmartMixSession = {
      active: true,
      title: options?.title?.trim() || 'Smart Mix',
      contextLabel: options?.contextLabel,
      contextSource: options?.contextSource,
      seedTrackIds: options?.seedTrackIds ?? tracks.slice(0, 5).map((t) => t.id),
      tracks: tracks.slice(0, 100),
      createdAt: Date.now(),
    };
    set({ smartMix: mix });
    persistCurrent(get());
  },

  dismissSmartMix: () => {
    if (!get().smartMix) return;
    set({ smartMix: null });
    persistCurrent(get());
  },
}));
