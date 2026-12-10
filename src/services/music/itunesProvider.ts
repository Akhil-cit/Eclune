import type {
  Album,
  Artist,
  IMusicProvider,
  SearchResults,
  Track,
} from './types';

const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';
const ITUNES_LOOKUP_URL = 'https://itunes.apple.com/lookup';

interface ItunesRawItem {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  collectionId?: number;
  artistId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  trackNumber?: number;
  trackCount?: number;
  trackExplicitness?: string;
  country?: string;
  trackViewUrl?: string;
}

interface ItunesSearchResponse {
  resultCount?: number;
  results?: ItunesRawItem[];
}

function stripItunesPrefix(id: string, kind: 'track' | 'album' | 'artist'): string {
  return String(id)
    .replace(new RegExp(`^itunes:(?:${kind}:)?`), '')
    .trim();
}

function normalizeItunesTrack(item: ItunesRawItem): Track | null {
  if (!item.trackId || !item.trackName) return null;

  const rawTrackId = String(item.trackId);
  const artistName = item.artistName || 'Unknown Artist';
  const rawArtistId = item.artistId ? String(item.artistId) : '';
  const rawAlbumId = item.collectionId ? String(item.collectionId) : '';
  const cover = '';

  const artistObj: Artist = {
    id: rawArtistId
      ? `itunes:artist:${rawArtistId}`
      : `itunes:artist:${artistName.toLowerCase()}`,
    name: artistName,
  };

  const albumObj: Album = {
    id: rawAlbumId
      ? `itunes:album:${rawAlbumId}`
      : `itunes:album:${(item.collectionName || 'unknown').toLowerCase()}`,
    title: item.collectionName || 'Single',
    cover,
    artist: artistName,
    releaseDate: item.releaseDate ? item.releaseDate.slice(0, 10) : undefined,
    trackCount: item.trackCount,
  };

  const durationSeconds =
    typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 0
      ? Math.round(item.trackTimeMillis / 1000)
      : 0;

  return {
    id: `itunes:${rawTrackId}`,
    title: item.trackName,
    artist: artistName,
    artists: [artistObj],
    album: albumObj,
    duration: durationSeconds,
    cover,

    isLocal: false,
    catalogUrl: item.trackViewUrl?.startsWith('https://music.apple.com/') ? item.trackViewUrl : undefined,
    explicit: item.trackExplicitness === 'explicit',
    trackNumber: item.trackNumber,

    provider: 'itunes',


    isLossless: false,
    isPreview: true,
    availability: item.previewUrl ? 'preview' : 'metadata',
    metadataProvider: 'itunes',
  };
}

export class ItunesProvider implements IMusicProvider {
  public readonly name = 'itunes';
  private trackCache = new Map<string, Track>();

  private async fetchSearch(
    query: string,
    country: string
  ): Promise<ItunesRawItem[]> {
    const params = new URLSearchParams({
      term: query,
      media: 'music',
      entity: 'song',
      limit: '25',
      country,
    });
    const response = await fetch(`${ITUNES_SEARCH_URL}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`iTunes search failed (${response.status})`);
    }
    const data = (await response.json()) as ItunesSearchResponse;
    return Array.isArray(data.results) ? data.results : [];
  }

  public async search(query: string): Promise<SearchResults> {
    const clean = query.trim();
    if (!clean) {
      return { tracks: [], artists: [], albums: [] };
    }

    // Query IN first for strong Indian/Tamil/regional coverage, fallback to US if empty
    let rawItems = await this.fetchSearch(clean, 'IN');
    if (rawItems.length === 0) {
      rawItems = await this.fetchSearch(clean, 'US');
    }

    const tracks: Track[] = [];
    const artistMap = new Map<string, Artist>();
    const albumMap = new Map<string, Album>();

    for (const item of rawItems) {
      const track = normalizeItunesTrack(item);
      if (!track) continue;

      this.trackCache.set(track.id, track);
      tracks.push(track);

      for (const a of track.artists) {
        if (a.id && !artistMap.has(a.id)) {
          artistMap.set(a.id, a);
        }
      }
      if (track.album.id && !albumMap.has(track.album.id)) {
        albumMap.set(track.album.id, track.album);
      }
    }

    return {
      tracks,
      artists: Array.from(artistMap.values()),
      albums: Array.from(albumMap.values()),
    };
  }

  public async getTrack(id: string): Promise<Track> {
    const cached = this.trackCache.get(id);
    if (cached) return cached;

    const rawId = stripItunesPrefix(id, 'track');
    const response = await fetch(
      `${ITUNES_LOOKUP_URL}?id=${encodeURIComponent(rawId)}&entity=song`,
      { headers: { Accept: 'application/json' } }
    );
    if (!response.ok) {
      throw new Error(`iTunes lookup failed (${response.status})`);
    }

    const data = (await response.json()) as ItunesSearchResponse;
    const item = data.results?.find((r) => r.trackId);
    const track = item ? normalizeItunesTrack(item) : null;
    if (!track) {
      throw new Error(`iTunes track not found: ${id}`);
    }

    this.trackCache.set(track.id, track);
    return track;
  }

  public async getAlbum(id: string): Promise<Album & { tracks: Track[] }> {
    const rawId = stripItunesPrefix(id, 'album');
    const response = await fetch(
      `${ITUNES_LOOKUP_URL}?id=${encodeURIComponent(rawId)}&entity=song`,
      { headers: { Accept: 'application/json' } }
    );
    if (!response.ok) {
      throw new Error(`iTunes album lookup failed (${response.status})`);
    }

    const data = (await response.json()) as ItunesSearchResponse;
    const results = data.results ?? [];
    const collection = results.find((r) => r.wrapperType === 'collection');
    const tracks = results
      .filter((r) => r.wrapperType === 'track')
      .map(normalizeItunesTrack)
      .filter((t): t is Track => t !== null);

    for (const track of tracks) {
      this.trackCache.set(track.id, track);
    }

    const cover = '';

    return {
      id: `itunes:album:${rawId}`,
      title: collection?.collectionName || tracks[0]?.album.title || 'Unknown Album',
      cover,
      artist: collection?.artistName || tracks[0]?.artist,
      releaseDate: collection?.releaseDate?.slice(0, 10),
      trackCount: tracks.length,
      tracks,
    };
  }

  public async getArtist(
    id: string
  ): Promise<Artist & { topTracks: Track[]; albums: Album[] }> {
    const rawId = stripItunesPrefix(id, 'artist');
    const response = await fetch(
      `${ITUNES_LOOKUP_URL}?id=${encodeURIComponent(rawId)}&entity=song&limit=20`,
      { headers: { Accept: 'application/json' } }
    );
    if (!response.ok) {
      throw new Error(`iTunes artist lookup failed (${response.status})`);
    }

    const data = (await response.json()) as ItunesSearchResponse;
    const results = data.results ?? [];
    const artistItem = results.find((r) => r.wrapperType === 'artist');
    const topTracks = results
      .filter((r) => r.wrapperType === 'track')
      .map(normalizeItunesTrack)
      .filter((t): t is Track => t !== null);

    const albumMap = new Map<string, Album>();
    for (const track of topTracks) {
      this.trackCache.set(track.id, track);
      if (track.album.id && !albumMap.has(track.album.id)) {
        albumMap.set(track.album.id, track.album);
      }
    }

    return {
      id: `itunes:artist:${rawId}`,
      name: artistItem?.artistName || topTracks[0]?.artist || 'Unknown Artist',
      topTracks,
      albums: Array.from(albumMap.values()),
    };
  }

  /**
   * Fetches live top-songs chart entries via Apple Music Marketing Tools / iTunes RSS.
   */
  public async fetchTopSongsChart(
    country = 'us',
    limit = 50
  ): Promise<Track[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    const safeCountry = country.toLowerCase();

    // Primary: Apple Marketing Tools v2 RSS (clean JSON + high-res artwork)
    try {
      const res = await fetch(
        `https://rss.applemarketingtools.com/api/v2/${safeCountry}/music/most-played/${safeLimit}/songs.json`,
        { headers: { Accept: 'application/json' } }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          feed?: {
            results?: Array<{
              id?: string;
              name?: string;
              artistName?: string;
              artistId?: string;
              artworkUrl100?: string;
              url?: string;
              releaseDate?: string;
              contentAdvisoryRating?: string;
            }>;
          };
        };
        const items = data.feed?.results ?? [];
        if (items.length > 0) {
          return items
            .filter((item) => item.id && item.name)
            .map((item) => {
              const cover = (item.artworkUrl100 ?? '')
                .replace(/\d+x\d+bb/i, '600x600bb');
              const artistName = item.artistName || 'Unknown Artist';
              const track: Track = {
                id: `itunes:${item.id}`,
                title: item.name!,
                artist: artistName,
                artists: [
                  {
                    id: item.artistId
                      ? `itunes:artist:${item.artistId}`
                      : `itunes:artist:${artistName.toLowerCase()}`,
                    name: artistName,
                  },
                ],
                album: {
                  id: `itunes:chart:${safeCountry}:${item.id}`,
                  title: 'Top Charts',
                  cover,
                  artist: artistName,
                  releaseDate: item.releaseDate,
                },
                duration: 0,
                cover,
                isLocal: false,
                catalogUrl: item.url,
                explicit: item.contentAdvisoryRating === 'Explicit',
                provider: 'itunes',
                isLossless: false,
                isPreview: true,
                availability: 'metadata',
                metadataProvider: 'itunes',
              };
              this.trackCache.set(track.id, track);
              return track;
            });
        }
      }
    } catch {
      // Fallback to legacy iTunes RSS endpoint below
    }

    // Fallback: iTunes legacy RSS JSON
    return this.fetchLegacyTopSongsRss(
      `https://itunes.apple.com/${safeCountry}/rss/topsongs/limit=${safeLimit}/json`,
      safeCountry
    );
  }

  /**
   * Fetches genre-specific top songs via iTunes RSS genre charts (e.g. Pop=14, Hip-Hop=18, Rock=21).
   */
  public async fetchTopSongsByGenre(
    genreId: number,
    country = 'us',
    limit = 30
  ): Promise<Track[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    const safeCountry = country.toLowerCase();
    return this.fetchLegacyTopSongsRss(
      `https://itunes.apple.com/${safeCountry}/rss/topsongs/limit=${safeLimit}/genre=${genreId}/json`,
      safeCountry
    );
  }

  private async fetchLegacyTopSongsRss(url: string, safeCountry: string): Promise<Track[]> {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        feed?: {
          entry?: Array<{
            id?: { attributes?: { 'im:id'?: string }; label?: string };
            'im:name'?: { label?: string };
            'im:artist'?: { label?: string };
            'im:image'?: Array<{ label?: string }>;
            'im:collection'?: { 'im:name'?: { label?: string } };
          }>;
        };
      };
      const entries = data.feed?.entry ?? [];
      return entries
        .filter((e) => e['im:name']?.label)
        .map((e, idx) => {
          const rawId = e.id?.attributes?.['im:id'] || `${safeCountry}-${idx}`;
          const title = e['im:name']?.label || 'Untitled';
          const artistName = e['im:artist']?.label || 'Unknown Artist';
          const images = e['im:image'] ?? [];
          const bestImg = images[images.length - 1]?.label ?? '';
          const cover = bestImg.replace(/\d+x\d+bb/i, '600x600bb');
          const track: Track = {
            id: `itunes:${rawId}`,
            title,
            artist: artistName,
            artists: [{ id: `itunes:artist:${artistName.toLowerCase()}`, name: artistName }],
            album: {
              id: `itunes:chart:${safeCountry}:${rawId}`,
              title: e['im:collection']?.['im:name']?.label || 'Top Charts',
              cover,
              artist: artistName,
            },
            duration: 0,
            cover,
            isLocal: false,
            catalogUrl: e.id?.label,
            provider: 'itunes',
            isLossless: false,
            isPreview: true,
            availability: 'metadata',
            metadataProvider: 'itunes',
          };
          this.trackCache.set(track.id, track);
          return track;
        });
    } catch {
      return [];
    }
  }
}

export const itunesProvider = new ItunesProvider();
