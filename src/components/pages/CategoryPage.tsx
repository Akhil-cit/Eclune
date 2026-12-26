import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Disc3, ListMusic, Play, RefreshCw, Shuffle, User2 } from 'lucide-react';
import { ArtworkImage } from '@/components/ui/ArtworkImage';
import { EcluneMoonLoader } from '@/components/ui/EcluneMoonLoader';
import { VirtualizedTrackTable } from '@/components/ui/VirtualizedTrackTable';
import { getBillboardTop50, getLanguageTrending } from '@/services/music/libraryDiscovery';
import { jiosaavnProvider } from '@/services/music/jiosaavnProvider';
import { musicProviderManager } from '@/services/music/provider';
import type { Album, Artist, OnlinePlaylist, Track } from '@/services/music/types';
import { usePlayerStore } from '@/stores/playerStore';

export interface DesktopCategoryDef {
  id: string;
  label: string;
  query: string;
  gradient: string;
  language?: 'Tamil' | 'Punjabi' | 'Hindi';
  isChart?: boolean;
}

export const DESKTOP_BROWSE_CATEGORIES: DesktopCategoryDef[] = [
  { id: 'trending', label: 'Trending', query: 'Trending Hits 2025', gradient: 'from-rose-500/30 to-orange-500/20', isChart: true },
  { id: 'bollywood', label: 'Bollywood', query: 'Bollywood Hits', gradient: 'from-amber-500/30 to-red-500/20', language: 'Hindi' },
  { id: 'pop', label: 'Pop', query: 'Pop Hits', gradient: 'from-sky-500/30 to-indigo-500/20' },
  { id: 'hiphop', label: 'Hip-Hop', query: 'Hip Hop Hits', gradient: 'from-purple-500/30 to-pink-500/20' },
  { id: 'indie', label: 'Indie', query: 'Indie Music', gradient: 'from-emerald-500/30 to-teal-500/20' },
  { id: 'lofi', label: 'Lo-Fi', query: 'Lo-Fi Beats', gradient: 'from-indigo-500/30 to-slate-500/20' },
  { id: 'tamil', label: 'Tamil', query: 'Tamil Hits', gradient: 'from-cyan-500/30 to-blue-500/20', language: 'Tamil' },
  { id: 'punjabi', label: 'Punjabi', query: 'Punjabi Hits', gradient: 'from-yellow-500/30 to-amber-500/20', language: 'Punjabi' },
];

export function CategoryPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const def = DESKTOP_BROWSE_CATEGORIES.find((c) => c.id === id);

  const [tracks, setTracks] = useState<Track[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [playlists, setPlaylists] = useState<OnlinePlaylist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const setQueue = usePlayerStore((s) => s.setQueue);
  const play = usePlayerStore((s) => s.play);

  const load = useCallback(async () => {
    if (!def) {
      setError('Unknown category.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [primaryTracks, searchRes, plRes] = await Promise.allSettled([
        def.isChart
          ? getBillboardTop50()
          : def.language
            ? getLanguageTrending(def.language)
            : Promise.resolve<Track[]>([]),
        musicProviderManager.searchAll(def.query),
        jiosaavnProvider.searchPlaylists(def.query),
      ]);

      const primary = primaryTracks.status === 'fulfilled' ? primaryTracks.value : [];
      const searched = searchRes.status === 'fulfilled' ? searchRes.value : { tracks: [], albums: [], artists: [] };
      const pls = plRes.status === 'fulfilled' ? plRes.value : [];

      const mergedMap = new Map<string, Track>();
      for (const t of [...primary, ...searched.tracks]) {
        if (!mergedMap.has(t.id)) mergedMap.set(t.id, t);
      }
      setTracks(Array.from(mergedMap.values()));
      setAlbums(searched.albums.slice(0, 12));
      setArtists(searched.artists.slice(0, 12));
      setPlaylists(pls.slice(0, 12));

      if (mergedMap.size === 0 && searched.albums.length === 0 && pls.length === 0) {
        setError('No content available for this category right now.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load category.');
    } finally {
      setLoading(false);
    }
  }, [def]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePlayAll = (shuffle = false) => {
    if (tracks.length === 0) return;
    const list = [...tracks];
    if (shuffle) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    setQueue(list, 0);
    void play(list[0]);
  };

  if (!def) {
    return (
      <div className="p-8 space-y-4">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-xs text-white/80 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <p className="text-sm text-white/60">Category not found.</p>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-8">
      <div className={`rounded-2xl bg-gradient-to-br ${def.gradient} border border-white/10 p-6 space-y-4`}>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/30 hover:bg-black/45 text-xs text-white/90 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="text-[11px] uppercase tracking-widest text-white/60 font-medium">
              {def.isChart ? 'Chart Discovery' : 'Category Discovery'}
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold text-white tracking-tight mt-1">{def.label}</h1>
          </div>
          {tracks.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handlePlayAll(false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#0a0a0a] text-xs font-semibold hover:bg-white/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Play
              </button>
              <button
                type="button"
                onClick={() => handlePlayAll(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-black/35 hover:bg-black/50 text-xs font-medium text-white cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" /> Shuffle
              </button>
            </div>
          )}
        </div>
      </div>

      {loading && (
        <div className="py-20 flex items-center justify-center">
          <EcluneMoonLoader loading={loading} size="lg" label={`Loading ${def.label}…`} />
        </div>
      )}

      {!loading && error && tracks.length === 0 && (
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-6 space-y-3">
          <p className="text-sm text-white/70">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-[#0a0a0a] text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {!loading && tracks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">Popular in {def.label}</h2>
          <VirtualizedTrackTable
            tracks={tracks}
            onPlayTrack={(track, idx) => {
              setQueue(tracks, idx);
              void play(track);
            }}
            emptyMessage="No tracks found."
          />
        </section>
      )}

      {!loading && playlists.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-white/60" /> Playlists
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => navigate(`/discover/playlist/${encodeURIComponent(pl.id)}`)}
                className="group p-3 rounded-2xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-left transition-all cursor-pointer"
              >
                <div className="w-full aspect-square rounded-xl overflow-hidden bg-white/5 mb-2">
                  <ArtworkImage
                    src={pl.cover}
                    alt={pl.title}
                    type="album"
                    title={pl.title}
                    className="w-full h-full object-cover"
                    iconClassName="w-7 h-7 text-white/25"
                  />
                </div>
                <p className="text-xs font-medium text-white truncate">{pl.title}</p>
                <p className="text-[11px] text-white/45 truncate">{pl.creator || 'Playlist'}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {!loading && albums.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Disc3 className="w-4 h-4 text-white/60" /> Albums
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {albums.map((al) => (
              <button
                key={al.id}
                type="button"
                onClick={() => navigate(`/album/${encodeURIComponent(al.id)}`)}
                className="group p-3 rounded-2xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-left transition-all cursor-pointer"
              >
                <div className="w-full aspect-square rounded-xl overflow-hidden bg-white/5 mb-2">
                  <ArtworkImage
                    src={al.cover}
                    alt={al.title}
                    type="album"
                    title={al.title}
                    className="w-full h-full object-cover"
                    iconClassName="w-7 h-7 text-white/25"
                  />
                </div>
                <p className="text-xs font-medium text-white truncate">{al.title}</p>
                <p className="text-[11px] text-white/45 truncate">{al.artist}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {!loading && artists.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <User2 className="w-4 h-4 text-white/60" /> Artists
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {artists.map((ar) => (
              <button
                key={ar.id}
                type="button"
                onClick={() => navigate(`/artist/${encodeURIComponent(ar.id)}?name=${encodeURIComponent(ar.name)}`)}
                className="group p-3 rounded-2xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-center transition-all cursor-pointer"
              >
                <div className="w-full aspect-square rounded-full overflow-hidden bg-white/5 mb-2">
                  <ArtworkImage
                    src={ar.picture}
                    alt={ar.name}
                    type="artist"
                    title={ar.name}
                    className="w-full h-full object-cover"
                    iconClassName="w-7 h-7 text-white/25"
                  />
                </div>
                <p className="text-xs font-medium text-white truncate">{ar.name}</p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default CategoryPage;
