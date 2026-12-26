import { create } from 'zustand';
import { lookupLyrics } from '../services/lyrics/providers';
import { lyricSyncEngine } from '../services/lyrics/sync';
import { rankOnRepeatTracks } from '../services/history/onRepeatEngine';
import { useAnalyticsStore } from './analyticsStore';
import { buildSmartMixQueue, getPlaylistRecommendations, summarizeMixContext } from '../services/music/recommendationService';
import type { RepeatMode, ResolvedStream, SyncedLyrics, Track } from '../services/music/types';
import { playbackEngine, type PlaybackStatus } from '../services/playback/engine';
import { consumePendingRestoreTime } from '../services/playback/sessionPersistence';
import { useLibraryStore } from './libraryStore';
import { useRecommendationStore } from './recommendationStore';

export interface PlayerState {
  currentTrack: Track | null;
  playbackSource: ResolvedStream | null;
  queue: Track[];
  queueIndex: number;
  status: PlaybackStatus;
  isPlaying: boolean;
  isPaused: boolean;
  isLoading: boolean;
  isBuffering: boolean;
  volume: number;
  currentTime: number;
  duration: number;
  seekPosition: number;
  shuffleActive: boolean;
  repeatMode: RepeatMode;
  lyrics: SyncedLyrics | null;
  currentLyricLine: number;
  currentLyricWord: number;
  lyricsOffsetMs: number;
  isInstrumental: boolean;
  lyricsLoading: boolean;
  error: string | null;

  play: (track?: Track) => Promise<void>;
  pause: () => void;
  toggle: () => Promise<void>;
  retry: () => Promise<void>;
  next: () => Promise<void>;
  prev: () => Promise<void>;
  seek: (time: number) => void;
  setVolume: (volume: number) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  setQueue: (tracks: Track[], startIndex?: number) => void;
  addToQueue: (track: Track | Track[]) => void;
  playNext: (track: Track | Track[]) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  playQueueIndex: (index: number) => Promise<void>;
  startSmartMix: (tracks: Track[], options?: { title?: string; seedTrackIds?: string[] }) => Promise<void>;
  dismissSmartMix: () => void;
  refreshSmartMix: () => Promise<void>;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  setLyrics: (lyrics: SyncedLyrics | null) => void;
  setLyricsOffset: (offsetMs: number) => void;
  loadLyricsForTrack: (track: Track) => Promise<void>;
}

let activeLyricsRequestId = 0;

async function loadSavedLyricsOffset(trackId: string): Promise<number> {
  const key = `lyrics-offset:${trackId}`;
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.storageGet) {
      const val = await window.electronAPI.storageGet<number>(key);
      if (typeof val === 'number' && Number.isFinite(val)) return val;
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return 0;
}

function saveLyricsOffset(trackId: string, offsetMs: number): void {
  const key = `lyrics-offset:${trackId}`;
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.storageSet) {
      void window.electronAPI.storageSet(key, offsetMs);
      return;
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(offsetMs));
    }
  } catch {
    // Ignore storage errors
  }
}

let syncTransportSender: ((msg: { type: string; [k: string]: unknown }) => void) | null = null;
let syncPlayInterceptor: ((track: Track) => boolean) | null = null;
let suppressSyncBroadcast = false;

export function registerSyncTransportSender(fn: (msg: { type: string; [k: string]: unknown }) => void) {
  syncTransportSender = fn;
}

export function registerSyncPlayInterceptor(fn: (track: Track) => boolean) {
  syncPlayInterceptor = fn;
}

export function withSuppressedSyncBroadcast(fn: () => void) {
  suppressSyncBroadcast = true;
  try {
    fn();
  } finally {
    suppressSyncBroadcast = false;
  }
}

export async function withSuppressedSyncBroadcastAsync<T>(fn: () => Promise<T>): Promise<T> {
  suppressSyncBroadcast = true;
  try {
    return await fn();
  } finally {
    suppressSyncBroadcast = false;
  }
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentTrack: playbackEngine.getCurrentTrack(),
  playbackSource: null,
  queue: playbackEngine.getQueue(),
  queueIndex: playbackEngine.getQueueIndex(),
  status: playbackEngine.getStatus(),
  isPlaying: playbackEngine.isPlaying(),
  isPaused: playbackEngine.isPaused(),
  isLoading: false,
  isBuffering: false,
  volume: playbackEngine.getVolume(),
  currentTime: playbackEngine.getCurrentTime(),
  duration: playbackEngine.getDuration(),
  seekPosition: 0,
  shuffleActive: playbackEngine.isShuffleEnabled(),
  repeatMode: playbackEngine.getRepeatMode(),
  lyrics: null,
  currentLyricLine: -1,
  currentLyricWord: -1,
  lyricsOffsetMs: 0,
  isInstrumental: false,
  lyricsLoading: false,
  error: null,

  play: async (track?: Track) => {
    set({ error: null });
    if (track && !suppressSyncBroadcast && syncPlayInterceptor?.(track)) {
      return;
    }
    await playbackEngine.play(track);
  },

  pause: () => {
    playbackEngine.pause();
    if (!suppressSyncBroadcast) {
      syncTransportSender?.({
        type: 'SYNC_PAUSE',
        positionMs: Math.round(get().currentTime * 1000),
        effectiveSessionTimeMs: Date.now(),
        revision: Date.now(),
      });
    }
  },

  toggle: async () => {
    set({ error: null });
    const state = get();
    const wasPlaying = state.isPlaying;
    const engineTrack = playbackEngine.getCurrentTrack();
    if (!state.isPlaying && state.currentTrack && engineTrack?.id !== state.currentTrack.id) {
      const targetTrack = state.currentTrack;
      const restoreSec = consumePendingRestoreTime();
      await get().play(targetTrack);
      if (restoreSec && restoreSec > 0) {
        playbackEngine.seekWhenReady(targetTrack.id, restoreSec);
      }
      if (!suppressSyncBroadcast) {
        syncTransportSender?.({
          type: 'SYNC_PLAY',
          track: {
            id: targetTrack.id,
            title: targetTrack.title,
            artist: targetTrack.artist,
            album: targetTrack.album?.title,
            cover: targetTrack.cover,
            duration: targetTrack.duration,
            provider: targetTrack.provider,
          },
          positionMs: Math.round((restoreSec || 0) * 1000),
          effectiveSessionTimeMs: Date.now(),
          revision: Date.now(),
        });
      }
      return;
    }
    await playbackEngine.toggle();
    if (!suppressSyncBroadcast && state.currentTrack) {
      if (wasPlaying) {
        syncTransportSender?.({
          type: 'SYNC_PAUSE',
          positionMs: Math.round(get().currentTime * 1000),
          effectiveSessionTimeMs: Date.now(),
          revision: Date.now(),
        });
      } else {
        const t = state.currentTrack;
        syncTransportSender?.({
          type: 'SYNC_PLAY',
          track: {
            id: t.id,
            title: t.title,
            artist: t.artist,
            album: t.album?.title,
            cover: t.cover,
            duration: t.duration,
            provider: t.provider,
          },
          positionMs: Math.round(get().currentTime * 1000),
          effectiveSessionTimeMs: Date.now(),
          revision: Date.now(),
        });
      }
    }
  },

  retry: async () => {
    set({ error: null });
    await playbackEngine.retry();
  },

  next: async () => {
    await playbackEngine.next();
  },

  prev: async () => {
    await playbackEngine.previous();
  },

  seek: (time: number) => {
    playbackEngine.seekTo(time);
    if (!suppressSyncBroadcast) {
      syncTransportSender?.({
        type: 'SYNC_SEEK',
        positionMs: Math.round(time * 1000),
        effectiveSessionTimeMs: Date.now(),
        revision: Date.now(),
      });
    }
    const syncState = lyricSyncEngine.seek(time);
    set({
      currentTime: time,
      seekPosition: time,
      currentLyricLine: syncState.lineIndex,
      currentLyricWord: syncState.wordIndex,
      isInstrumental: syncState.isInstrumental,
    });
  },

  setVolume: (volume: number) => {
    playbackEngine.setVolume(volume);
  },

  toggleShuffle: () => {
    playbackEngine.toggleShuffle();
  },

  toggleRepeat: () => {
    playbackEngine.cycleRepeatMode();
  },

  setQueue: (tracks: Track[], startIndex = 0) => {
    playbackEngine.setQueue(tracks, startIndex);
  },

  addToQueue: (track: Track | Track[]) => {
    playbackEngine.addToQueue(track);
  },

  playNext: (track: Track | Track[]) => {
    playbackEngine.insertNextInQueue(track);
  },

  reorderQueue: (fromIndex: number, toIndex: number) => {
    playbackEngine.reorderQueue(fromIndex, toIndex);
  },

  playQueueIndex: async (index: number) => {
    set({ error: null });
    await playbackEngine.playQueueIndex(index);
  },

  startSmartMix: async (tracks: Track[], options?: { title?: string; contextLabel?: string; seedTrackIds?: string[] }) => {
    const mixed = buildSmartMixQueue(tracks, 2);
    if (mixed.length === 0) return;

    const summary = summarizeMixContext(mixed, options?.title);
    set({ error: null });
    playbackEngine.setQueue(mixed, 0);
    useRecommendationStore.getState().activateSmartMix(mixed, {
      title: options?.title ?? summary.title,
      contextLabel: options?.contextLabel ?? summary.contextLabel,
      seedTrackIds: options?.seedTrackIds,
    });
    await playbackEngine.play(mixed[0]);
  },

  dismissSmartMix: () => {
    const activeMix = useRecommendationStore.getState().smartMix;
    useRecommendationStore.getState().dismissSmartMix();
    if (!activeMix) return;

    const mixIds = new Set(activeMix.tracks.map((t) => t.id));
    const { queue, queueIndex, isPlaying, currentTrack } = get();
    const queueIsSmartMix = queue.length > 0 && queue.some((t) => mixIds.has(t.id));
    if (!queueIsSmartMix) return;

    if (!isPlaying && (!currentTrack || mixIds.has(currentTrack.id))) {
      get().clearQueue();
      return;
    }

    if (queueIndex >= 0 && queueIndex < queue.length) {
      const kept = queue.slice(0, queueIndex + 1);
      playbackEngine.setQueue(kept, queueIndex);
    }
  },

  refreshSmartMix: async () => {
    const events = useAnalyticsStore.getState().events;
    const onRepeatSeeds = rankOnRepeatTracks(events, Date.now(), 10);
    const lib = useLibraryStore.getState();
    const fallbackSeeds = [...lib.recentlyPlayed, ...lib.favorites].filter(
      (t) => t.availability !== 'metadata'
    );

    const seedMap = new Map<string, Track>();
    for (const t of [...onRepeatSeeds, ...fallbackSeeds]) {
      if (!seedMap.has(t.id)) seedMap.set(t.id, t);
      if (seedMap.size >= 12) break;
    }
    const seeds = Array.from(seedMap.values());
    if (seeds.length === 0) return;

    const recs = await getPlaylistRecommendations(seeds, 20).catch(() => []);
    const pool = [...seeds, ...recs];
    await get().startSmartMix(pool, {
      title: 'Fresh Smart Mix',
      seedTrackIds: seeds.slice(0, 5).map((t) => t.id),
    });
  },

  removeFromQueue: (index: number) => {
    playbackEngine.removeFromQueue(index);
  },

  clearQueue: () => {
    useRecommendationStore.getState().dismissSmartMix();
    playbackEngine.clearQueue();
    lyricSyncEngine.setLyrics(null);
    set({
      lyrics: null,
      currentLyricLine: -1,
      currentLyricWord: -1,
      isInstrumental: false,
      currentTime: 0,
      duration: 0,
      seekPosition: 0,
    });
  },

  setLyrics: (lyrics: SyncedLyrics | null) => {
    ++activeLyricsRequestId;
    lyricSyncEngine.setLyrics(lyrics);
    const syncState = lyricSyncEngine.getCurrentState(get().currentTime);
    set({
      lyrics,
      lyricsLoading: false,
      currentLyricLine: syncState.lineIndex,
      currentLyricWord: syncState.wordIndex,
      isInstrumental: syncState.isInstrumental,
    });
  },

  setLyricsOffset: (offsetMs: number) => {
    const rounded = Math.round(offsetMs);
    lyricSyncEngine.setOffset(rounded / 1000);
    const trackId = get().currentTrack?.id;
    if (trackId) {
      saveLyricsOffset(trackId, rounded);
    }
    const syncState = lyricSyncEngine.getCurrentState(
      playbackEngine.getCurrentTime()
    );
    set({
      lyricsOffsetMs: rounded,
      currentLyricLine: syncState.lineIndex,
      currentLyricWord: syncState.wordIndex,
      isInstrumental: syncState.isInstrumental,
    });
  },

  loadLyricsForTrack: async (track: Track) => {
    const requestId = ++activeLyricsRequestId;
    lyricSyncEngine.setLyrics(null);
    lyricSyncEngine.setOffset(0);
    set({
      lyrics: null,
      currentLyricLine: -1,
      currentLyricWord: -1,
      lyricsOffsetMs: 0,
      isInstrumental: false,
      lyricsLoading: true,
    });

    const [savedOffsetMs, fetched] = await Promise.all([
      loadSavedLyricsOffset(track.id),
      lookupLyrics(track).catch(() => null),
    ]);

    if (requestId !== activeLyricsRequestId) return;

    lyricSyncEngine.setOffset(savedOffsetMs / 1000);
    lyricSyncEngine.setLyrics(fetched);
    const syncState = lyricSyncEngine.getCurrentState(
      playbackEngine.getCurrentTime()
    );
    set({
      lyrics: fetched,
      lyricsOffsetMs: savedOffsetMs,
      currentLyricLine: syncState.lineIndex,
      currentLyricWord: syncState.wordIndex,
      isInstrumental: syncState.isInstrumental,
      lyricsLoading: false,
    });
  },
}));

// Bind PlaybackEngine events to Zustand store once
playbackEngine.addEventListener('trackchange', (event) => {
  const { track, index } = (
    event as CustomEvent<{ track: Track | null; index: number }>
  ).detail;
  usePlayerStore.setState({
    currentTrack: track,
    queueIndex: index,
    currentTime: 0,
    seekPosition: 0,
    duration: track?.duration ?? 0,
    error: null,
  });
  if (track) {
    void usePlayerStore.getState().loadLyricsForTrack(track);
  } else {
    ++activeLyricsRequestId;
    lyricSyncEngine.setLyrics(null);
    usePlayerStore.setState({
      lyrics: null,
      currentLyricLine: -1,
      currentLyricWord: -1,
    });
  }
});

playbackEngine.addEventListener('play', () => {
  lyricSyncEngine.resume();
  usePlayerStore.setState({ isPlaying: true, isPaused: false, error: null });
});

playbackEngine.addEventListener('pause', () => {
  lyricSyncEngine.pause();
  usePlayerStore.setState({ isPlaying: false, isPaused: true });
});

playbackEngine.addEventListener('ended', () => {
  usePlayerStore.setState({ isPlaying: false });
});

playbackEngine.addEventListener('timeupdate', (event) => {
  const { currentTime, duration } = (
    event as CustomEvent<{ currentTime: number; duration: number }>
  ).detail;
  const syncState = lyricSyncEngine.getCurrentState(currentTime);
  usePlayerStore.setState({
    currentTime,
    duration,
    seekPosition: currentTime,
    currentLyricLine: syncState.lineIndex,
    currentLyricWord: syncState.wordIndex,
    isInstrumental: syncState.isInstrumental,
  });
});

playbackEngine.addEventListener('sourcechange', (event) => {
  const { source } = (event as CustomEvent<{ source: ResolvedStream | null }>).detail;
  usePlayerStore.setState({ playbackSource: source });
});

playbackEngine.addEventListener('durationchange', (event) => {
  const { duration } = (event as CustomEvent<{ duration: number }>).detail;
  usePlayerStore.setState({ duration });
});

playbackEngine.addEventListener('queuechange', (event) => {
  const { queue, index } = (
    event as CustomEvent<{ queue: Track[]; index: number }>
  ).detail;
  usePlayerStore.setState({ queue, queueIndex: index });
});

playbackEngine.addEventListener('volumechange', (event) => {
  const { volume, muted } = (
    event as CustomEvent<{ volume: number; muted: boolean }>
  ).detail;
  usePlayerStore.setState({ volume: muted ? 0 : volume });
});

playbackEngine.addEventListener('shufflechange', (event) => {
  const { shuffle } = (event as CustomEvent<{ shuffle: boolean }>).detail;
  usePlayerStore.setState({ shuffleActive: shuffle });
});

playbackEngine.addEventListener('repeatchange', (event) => {
  const { repeatMode } = (
    event as CustomEvent<{ repeatMode: RepeatMode }>
  ).detail;
  usePlayerStore.setState({ repeatMode });
});

playbackEngine.addEventListener('loading', (event) => {
  const { loading } = (event as CustomEvent<{ loading: boolean }>).detail;
  usePlayerStore.setState({ isLoading: loading });
});

playbackEngine.addEventListener('statuschange', (event) => {
  const { status } = (event as CustomEvent<{ status: PlaybackStatus }>).detail;
  usePlayerStore.setState({
    status,
    isBuffering: status === 'buffering',
    isPlaying: status === 'playing',
    isPaused: status === 'paused',
    ...(status === 'playing' ? { error: null } : {}),
  });
});

playbackEngine.addEventListener('error', (event) => {
  const { message } = (event as CustomEvent<{ message: string }>).detail;
  usePlayerStore.setState({
    error: message,
    isPlaying: false,
    isBuffering: false,
    isLoading: false,
  });
});
