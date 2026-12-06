import { itunesProvider } from './itunesProvider';
import { jiosaavnProvider } from './jiosaavnProvider';
import { musicProviderManager } from './provider';
import {
  collapseArtistTracks,
  getCanonicalTrackFingerprint,
  normalizeArtistName,
} from './trackMatcher';
import type { OnlinePlaylist, Track } from './types';
import type { HomeLanguageFilter } from '@/stores/providerStore';

export interface SearchSuggestionProvider {
  suggest(query: string, library: Track[]): string[];
}

export const librarySuggestions: SearchSuggestionProvider = {
  suggest(query, library) {
    const key = query.normalize('NFKC').trim().toLocaleLowerCase();
    if (!key) return [];
    const matches = new Set<string>();
    for (const track of library) {
      if (!track) continue;
      for (const value of [track.title, track.artist, track.album?.title]) {
        if (typeof value !== 'string' || !value) continue;
        const normalized = value.normalize('NFKC').toLocaleLowerCase();
        if (normalized !== key && normalized.includes(key)) matches.add(value);
        if (matches.size >= 6) return [...matches];
      }
    }
    return [...matches];
  },
};

export interface PlaylistImporter {
  import(): Promise<{ name: string; tracks: Track[]; skipped: number } | null>;
}

export const localPlaylistImporter: PlaylistImporter = {
  async import() {
    const playlist = await window.electronAPI?.importLocalPlaylist();
    if (!playlist) return null;
    const tracks = await musicProviderManager.localProvider.addFilePaths(playlist.paths);
    musicProviderManager.clearSearchCache();
    return { name: playlist.name, tracks, skipped: playlist.skipped };
  },
};

// ─── Home Discovery Charts, Languages & Genres (30-min TTL Cache) ───────────

const DISCOVERY_CACHE_KEY = 'nocturne-home-discovery-v1';
const DISCOVERY_TTL_MS = 30 * 60 * 1000; // 30 minutes

export const HOME_LANGUAGE_PILLS: HomeLanguageFilter[] = [
  'All',
  'Tamil',
  'English',
  'Hindi',
  'Telugu',
  'Malayalam',
  'Punjabi',
  'K-Pop',
  'Spanish',
];

export interface DiscoveryShelf {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  kind: 'chart' | 'language' | 'genre';
}

export interface HomeDiscoverySnapshot {
  billboardTop50: Track[];
  top150Hits: Track[];
  languageShelves: DiscoveryShelf[];
  genreShelves: DiscoveryShelf[];
}

const LANGUAGE_CONFIGS: Array<{
  id: string;
  language: Exclude<HomeLanguageFilter, 'All'>;
  query: string;
  country?: string;
}> = [
  { id: 'lang:tamil', language: 'Tamil', query: 'Tamil Top Hits 2025' },
  { id: 'lang:english', language: 'English', query: 'Top English Pop Hits', country: 'us' },
  { id: 'lang:hindi', language: 'Hindi', query: 'Hindi Bollywood Hits' },
  { id: 'lang:telugu', language: 'Telugu', query: 'Telugu Top Hits' },
  { id: 'lang:malayalam', language: 'Malayalam', query: 'Malayalam Top Hits' },
  { id: 'lang:punjabi', language: 'Punjabi', query: 'Punjabi Top Hits' },
  { id: 'lang:kpop', language: 'K-Pop', query: 'K-Pop Hits BTS Blackpink', country: 'kr' },
  { id: 'lang:spanish', language: 'Spanish', query: 'Latin Spanish Pop Hits', country: 'es' },
];

const GENRE_CONFIGS: Array<{
  id: string;
  title: string;
  subtitle: string;
  query: string;
}> = [
  { id: 'genre:pop', title: 'Pop', subtitle: 'Chart-topping pop essentials', query: 'Pop Hits' },
  { id: 'genre:hiphop', title: 'Hip-Hop / Rap', subtitle: 'Heavy beats & top bars', query: 'Hip Hop Rap Hits' },
  { id: 'genre:melody', title: 'Melody & Romantic', subtitle: 'Soulful acoustic & film melodies', query: 'Tamil Romantic Melody Hits' },
  { id: 'genre:indie', title: 'Indie', subtitle: 'Alternative & independent cuts', query: 'Indie Chill Hits' },
  { id: 'genre:lofi', title: 'Lo-Fi / Chill', subtitle: 'Late-night study & ambient beats', query: 'Lo-Fi Chill Beats' },
  { id: 'genre:electronic', title: 'Electronic', subtitle: 'Synthwave, house & EDM', query: 'Electronic Dance Hits' },
  { id: 'genre:rock', title: 'Rock', subtitle: 'Classic & modern rock anthems', query: 'Rock Classics Hits' },
  { id: 'genre:classical', title: 'Classical / Instrumental', subtitle: 'Orchestral, Carnatic & instrumental', query: 'Instrumental Classical Music' },
];

interface CachedEntry {
  tracks: Track[];
  cachedAt: number;
}

const memoryCache = new Map<string, CachedEntry>();
const inFlightCache = new Map<string, Promise<Track[]>>();
let storageHydrated = false;

function hydrateDiscoveryStorage(): void {
  if (storageHydrated || typeof localStorage === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = localStorage.getItem(DISCOVERY_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedEntry>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && Array.isArray(entry.tracks) && now - entry.cachedAt < DISCOVERY_TTL_MS) {
        memoryCache.set(key, entry);
      }
    }
  } catch {
    // ignore corrupt cache
  }
}

function persistDiscoveryStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const now = Date.now();
    const out: Record<string, CachedEntry> = {};
    for (const [k, v] of memoryCache.entries()) {
      if (now - v.cachedAt < DISCOVERY_TTL_MS) {
        out[k] = v;
      }
    }
    localStorage.setItem(DISCOVERY_CACHE_KEY, JSON.stringify(out));
  } catch {
    // ignore quota errors
  }
}

function getCachedFeed(key: string): Track[] | null {
  hydrateDiscoveryStorage();
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= DISCOVERY_TTL_MS) {
    memoryCache.delete(key);
    return null;
  }
  return entry.tracks;
}

function setCachedFeed(key: string, tracks: Track[]): void {
  if (tracks.length === 0) return;
  memoryCache.set(key, { tracks, cachedAt: Date.now() });
  persistDiscoveryStorage();
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Cross-resolves chart entries from Apple/iTunes RSS against JioSaavn so chart
 * tracks inherit playable full-track streams while keeping Apple high-res artwork.
 */
async function crossResolveChartTracks(
  chartTracks: Track[],
  resolveLimit = 50
): Promise<Track[]> {
  const subset = chartTracks.slice(0, resolveLimit);
  const resolved = await mapWithConcurrency(subset, 5, async (chartTrack) => {
    try {
      const cleanTitle = chartTrack.title.replace(/\s*[([].*?[)\]]/g, '').trim();
      const primaryArtist = normalizeArtistName(chartTrack.artist);
      const query = `${cleanTitle} ${primaryArtist}`.trim();
      const saavnRes = await jiosaavnProvider.searchWithLimit(query, 5).catch(() => ({
        tracks: [] as Track[],
      }));
      const targetFp = getCanonicalTrackFingerprint(chartTrack);
      const matched =
        saavnRes.tracks.find((t) => getCanonicalTrackFingerprint(t) === targetFp) ??
        saavnRes.tracks.find(
          (t) =>
            normalizeArtistName(t.artist) === primaryArtist &&
            t.title.toLowerCase().includes(cleanTitle.toLowerCase().slice(0, 8))
        );

      if (matched) {
        return {
          ...matched,
          cover: chartTrack.cover || matched.cover,
          catalogUrl: chartTrack.catalogUrl,
          alternateSources: [
            ...(matched.alternateSources ?? []),
            {
              provider: 'itunes',
              trackId: chartTrack.id,
              availability: chartTrack.availability,
            },
          ],
        } satisfies Track;
      }
    } catch {
      // Keep chart metadata entry if JioSaavn lookup fails
    }
    return chartTrack;
  });

  return resolved;
}

async function runCachedFeed(key: string, loader: () => Promise<Track[]>): Promise<Track[]> {
  const cached = getCachedFeed(key);
  if (cached) return cached;

  const existing = inFlightCache.get(key);
  if (existing) return existing;

  const promise = loader()
    .then((tracks) => {
      setCachedFeed(key, tracks);
      return tracks;
    })
    .finally(() => {
      inFlightCache.delete(key);
    });

  inFlightCache.set(key, promise);
  return promise;
}

export async function getBillboardTop50(): Promise<Track[]> {
  return runCachedFeed('chart:billboard-top-50', async () => {
    const usTop50 = await itunesProvider.fetchTopSongsChart('us', 50);
    if (usTop50.length > 0) {
      return crossResolveChartTracks(usTop50, 50);
    }
    const fallback = await jiosaavnProvider.searchWithLimit('Billboard Hot 100 Top Hits', 50).catch(() => ({
      tracks: [] as Track[],
    }));
    return collapseArtistTracks(fallback.tracks, 3).canonical.slice(0, 50);
  });
}

export async function getTop150Hits(): Promise<Track[]> {
  return runCachedFeed('chart:top-150-hits', async () => {
    const [usChart, inChart, gbChart, saavnTrending, saavnGlobal] = await Promise.all([
      itunesProvider.fetchTopSongsChart('us', 50).catch(() => [] as Track[]),
      itunesProvider.fetchTopSongsChart('in', 50).catch(() => [] as Track[]),
      itunesProvider.fetchTopSongsChart('gb', 50).catch(() => [] as Track[]),
      jiosaavnProvider.searchWithLimit('Trending Today Top Hits', 40).catch(() => ({ tracks: [] as Track[] })),
      jiosaavnProvider.searchWithLimit('Global Top Hits 2025', 40).catch(() => ({ tracks: [] as Track[] })),
    ]);

    const resolvedApple = await crossResolveChartTracks(
      [...usChart, ...inChart, ...gbChart],
      100
    );
    const combined = [
      ...resolvedApple,
      ...saavnTrending.tracks,
      ...saavnGlobal.tracks,
    ];
    const { canonical } = collapseArtistTracks(combined, 3);
    return canonical.slice(0, 150);
  });
}

export async function getLanguageTrending(
  language: Exclude<HomeLanguageFilter, 'All'>
): Promise<Track[]> {
  const cfg = LANGUAGE_CONFIGS.find((c) => c.language === language);
  if (!cfg) return [];

  return runCachedFeed(cfg.id, async () => {
    const saavnRes = await jiosaavnProvider
      .searchWithLimit(cfg.query, 25)
      .catch(() => ({ tracks: [] as Track[] }));
    let tracks = saavnRes.tracks;

    if (cfg.country && tracks.length < 15) {
      const chart = await itunesProvider
        .fetchTopSongsChart(cfg.country, 25)
        .catch(() => [] as Track[]);
      const resolved = await crossResolveChartTracks(chart, 20);
      tracks = [...tracks, ...resolved];
    }

    return collapseArtistTracks(tracks, 3).canonical.slice(0, 30);
  });
}

export async function getGenreShelfTracks(genreId: string): Promise<Track[]> {
  const cfg = GENRE_CONFIGS.find((g) => g.id === genreId);
  if (!cfg) return [];

  return runCachedFeed(cfg.id, async () => {
    const res = await jiosaavnProvider
      .searchWithLimit(cfg.query, 25)
      .catch(() => ({ tracks: [] as Track[] }));
    return collapseArtistTracks(res.tracks, 3).canonical.slice(0, 30);
  });
}

export async function loadHomeDiscovery(
  activeLanguage: HomeLanguageFilter
): Promise<HomeDiscoverySnapshot> {
  const prioritizedLanguages =
    activeLanguage === 'All'
      ? LANGUAGE_CONFIGS.slice(0, 4)
      : [
          ...LANGUAGE_CONFIGS.filter((c) => c.language === activeLanguage),
          ...LANGUAGE_CONFIGS.filter((c) => c.language !== activeLanguage).slice(0, 2),
        ];

  const [billboardTop50, top150Hits, languageTracksList, genreTracksList] =
    await Promise.all([
      getBillboardTop50(),
      getTop150Hits(),
      Promise.all(prioritizedLanguages.map((cfg) => getLanguageTrending(cfg.language))),
      Promise.all(GENRE_CONFIGS.map((g) => getGenreShelfTracks(g.id))),
    ]);

  const languageShelves: DiscoveryShelf[] = prioritizedLanguages
    .map((cfg, idx) => ({
      id: cfg.id,
      title: `Trending in ${cfg.language}`,
      subtitle: `${cfg.language} charts & popular hits`,
      tracks: languageTracksList[idx] ?? [],
      kind: 'language' as const,
    }))
    .filter((s) => s.tracks.length > 0);

  const genreShelves: DiscoveryShelf[] = GENRE_CONFIGS.map((g, idx) => ({
    id: g.id,
    title: g.title,
    subtitle: g.subtitle,
    tracks: genreTracksList[idx] ?? [],
    kind: 'genre' as const,
  })).filter((s) => s.tracks.length > 0);

  return {
    billboardTop50,
    top150Hits,
    languageShelves,
    genreShelves,
  };
}

export async function getDiscoverPlaylistById(
  id: string
): Promise<(OnlinePlaylist & { tracks: Track[] }) | null> {
  if (id === 'chart:billboard-top-50') {
    const tracks = await getBillboardTop50();
    return {
      id,
      title: 'Billboard Top 50',
      description: 'Live US & Global top 50 chart rankings with cross-resolved playable streams.',
      cover: tracks.find((t) => t.cover)?.cover ?? '',
      creator: 'Nocturne Charts',
      trackCount: tracks.length,
      provider: 'charts',
      tracks,
    };
  }

  if (id === 'chart:top-150-hits') {
    const tracks = await getTop150Hits();
    return {
      id,
      title: 'Top 150 Hits',
      description: 'Ranked 150-track global & regional chart feed.',
      cover: tracks.find((t) => t.cover)?.cover ?? '',
      creator: 'Nocturne Charts',
      trackCount: tracks.length,
      provider: 'charts',
      tracks,
    };
  }

  const langCfg = LANGUAGE_CONFIGS.find((c) => c.id === id);
  if (langCfg) {
    const tracks = await getLanguageTrending(langCfg.language);
    return {
      id,
      title: `Trending in ${langCfg.language}`,
      description: `Popular ${langCfg.language} tracks updated on a 30-minute discovery refresh.`,
      cover: tracks.find((t) => t.cover)?.cover ?? '',
      creator: 'Nocturne Discovery',
      trackCount: tracks.length,
      provider: 'discovery',
      tracks,
    };
  }

  const genreCfg = GENRE_CONFIGS.find((g) => g.id === id);
  if (genreCfg) {
    const tracks = await getGenreShelfTracks(genreCfg.id);
    return {
      id,
      title: `${genreCfg.title} Hits`,
      description: genreCfg.subtitle,
      cover: tracks.find((t) => t.cover)?.cover ?? '',
      creator: 'Nocturne Genres',
      trackCount: tracks.length,
      provider: 'discovery',
      tracks,
    };
  }

  return null;
}
