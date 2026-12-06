import type { SyncedLyrics } from '../music/types';

interface CachedLyricsEntry {
  lyrics: SyncedLyrics;
  cachedAt: number;
}

const STORAGE_KEY = 'nocturne:lyrics_cache_v2';
const MAX_CACHE_ENTRIES = 200;

export const MIN_LYRICS_OFFSET_MS = -5000;
export const MAX_LYRICS_OFFSET_MS = 5000;

export function clampLyricsOffsetMs(offsetMs: number): number {
  if (!Number.isFinite(offsetMs)) return 0;
  return Math.max(
    MIN_LYRICS_OFFSET_MS,
    Math.min(MAX_LYRICS_OFFSET_MS, Math.round(offsetMs))
  );
}

function makeCacheKey(
  title: string,
  artist: string,
  album?: string,
  duration?: number
): string {
  const normTitle = title.trim().toLowerCase();
  const normArtist = artist.trim().toLowerCase();
  const normAlbum = (album ?? '').trim().toLowerCase();
  const durBucket =
    typeof duration === 'number' && Number.isFinite(duration) && duration > 0
      ? String(Math.round(duration / 4) * 4)
      : '';
  return `${normArtist}::${normTitle}::${normAlbum}::${durBucket}`;
}

async function readStore(): Promise<Record<string, CachedLyricsEntry>> {
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.storageGet) {
      const data = await window.electronAPI.storageGet<
        Record<string, CachedLyricsEntry>
      >(STORAGE_KEY);
      if (data && typeof data === 'object') {
        return data;
      }
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, CachedLyricsEntry>;
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage parse errors
  }

  return {};
}

async function writeStore(
  store: Record<string, CachedLyricsEntry>
): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.storageSet) {
      await window.electronAPI.storageSet(STORAGE_KEY, store);
      return;
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // Ignore quota errors
  }
}

export class LyricsCache {
  private memoryCache = new Map<string, CachedLyricsEntry>();
  private hydrated = false;

  private async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;
    const store = await readStore();
    for (const [key, entry] of Object.entries(store)) {
      if (entry?.lyrics?.lines?.length) {
        this.memoryCache.set(key, entry);
      }
    }
  }

  public async get(
    title: string,
    artist: string,
    album?: string,
    duration?: number
  ): Promise<SyncedLyrics | null> {
    await this.ensureHydrated();
    const key = makeCacheKey(title, artist, album, duration);
    const exact = this.memoryCache.get(key);
    if (exact) return exact.lyrics;

    if (album) {
      const withoutAlbum = makeCacheKey(title, artist, undefined, duration);
      const fallback = this.memoryCache.get(withoutAlbum);
      if (fallback) return fallback.lyrics;
    }

    // Allow manual local-lrc imports saved without duration to resolve cleanly
    if (duration) {
      const localKey = makeCacheKey(title, artist, album);
      const localMatch = this.memoryCache.get(localKey);
      if (localMatch?.lyrics.provider === 'local-lrc') {
        return localMatch.lyrics;
      }
    }

    return null;
  }

  public async set(
    title: string,
    artist: string,
    lyrics: SyncedLyrics,
    album?: string,
    duration?: number
  ): Promise<void> {
    await this.ensureHydrated();
    const key = makeCacheKey(title, artist, album, duration);
    this.memoryCache.set(key, {
      lyrics,
      cachedAt: Date.now(),
    });

    if (this.memoryCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey) {
        this.memoryCache.delete(oldestKey);
      }
    }

    const serialized: Record<string, CachedLyricsEntry> = {};
    for (const [k, v] of this.memoryCache.entries()) {
      serialized[k] = v;
    }
    await writeStore(serialized);
  }

  public async clear(): Promise<void> {
    this.memoryCache.clear();
    this.hydrated = true;
    await writeStore({});
  }
}

export const lyricsCache = new LyricsCache();

export async function getCachedLyrics(
  title: string,
  artist: string,
  album?: string,
  duration?: number
): Promise<SyncedLyrics | null> {
  return lyricsCache.get(title, artist, album, duration);
}

export async function setCachedLyrics(
  title: string,
  artist: string,
  lyrics: SyncedLyrics,
  album?: string,
  duration?: number
): Promise<void> {
  return lyricsCache.set(title, artist, lyrics, album, duration);
}

export async function clearLyricsCache(): Promise<void> {
  return lyricsCache.clear();
}

export async function getTrackLyricsOffset(trackId: string): Promise<number> {
  const key = `lyrics-offset:${trackId}`;
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.storageGet) {
      const val = await window.electronAPI.storageGet<number>(key);
      if (typeof val === 'number' && Number.isFinite(val)) {
        return clampLyricsOffsetMs(val);
      }
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) return clampLyricsOffsetMs(parsed);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return 0;
}

export async function setTrackLyricsOffset(
  trackId: string,
  offsetMs: number
): Promise<void> {
  const clamped = clampLyricsOffsetMs(offsetMs);
  const key = `lyrics-offset:${trackId}`;
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.storageSet) {
      await window.electronAPI.storageSet(key, clamped);
      return;
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(clamped));
    }
  } catch {
    // Ignore storage errors
  }
}
