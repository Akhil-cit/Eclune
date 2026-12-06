import type { Track } from './types';
import { musicProviderManager } from './provider';
import {
  collapseArtistTracks,
  getCanonicalTrackFingerprint,
  normalizeArtistName,
} from './trackMatcher';
import { useRecommendationStore } from '@/stores/recommendationStore';

const radioCache = new Map<string, Track[]>();

function getPrimaryArtistKey(track: Track): string {
  const raw = track.artists?.[0]?.name || track.artist || '';
  return normalizeArtistName(raw) || raw.toLowerCase().trim() || 'unknown';
}

function deduplicateTracks(candidates: Track[], excludeIds: Set<string>): Track[] {
  const { canonical } = collapseArtistTracks(candidates, 3);
  const seenIds = new Set<string>(excludeIds);
  const seenFingerprints = new Set<string>();
  const out: Track[] = [];

  for (const t of canonical) {
    if (!t.id || seenIds.has(t.id)) continue;
    const fp = getCanonicalTrackFingerprint(t);
    if (seenFingerprints.has(fp)) continue;
    seenIds.add(t.id);
    seenFingerprints.add(fp);
    out.push(t);
  }
  return out;
}

/**
 * Sliding-window artist-cooldown guard.
 * Ensures duplicate track fingerprints are never inserted and prevents back-to-back
 * repeats of the same primary artist (spacing them by at least `cooldownWindow` slots
 * whenever other artists are available).
 */
export function applyArtistCooldownGuard(
  candidates: Track[],
  cooldownWindow = 2,
  seedTracks: Track[] = []
): Track[] {
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  for (const seed of seedTracks) {
    if (seed.id) seenIds.add(seed.id);
    seenFingerprints.add(getCanonicalTrackFingerprint(seed));
  }

  const remaining: Track[] = [];
  for (const track of candidates) {
    if (!track?.id || seenIds.has(track.id)) continue;
    const fp = getCanonicalTrackFingerprint(track);
    if (seenFingerprints.has(fp)) continue;
    seenIds.add(track.id);
    seenFingerprints.add(fp);
    remaining.push(track);
  }

  const result: Track[] = [];
  const recentArtists: string[] = seedTracks
    .slice(-cooldownWindow)
    .map(getPrimaryArtistKey);

  while (remaining.length > 0) {
    const windowArtists = new Set(recentArtists.slice(-cooldownWindow));
    let pickIdx = remaining.findIndex(
      (t) => !windowArtists.has(getPrimaryArtistKey(t))
    );

    if (pickIdx === -1) {
      // Relax window to avoid immediate back-to-back repeat if possible
      const immediateArtist = recentArtists[recentArtists.length - 1];
      pickIdx = remaining.findIndex(
        (t) => getPrimaryArtistKey(t) !== immediateArtist
      );
    }

    if (pickIdx === -1) {
      pickIdx = 0;
    }

    const [picked] = remaining.splice(pickIdx, 1);
    result.push(picked);
    recentArtists.push(getPrimaryArtistKey(picked));
  }

  return result;
}

export interface RecommendationWeights {
  genre: number;
  mood: number;
  artist: number;
  language: number;
  preference: number;
  diversity: number;
}

export const DEFAULT_RECOMMENDATION_WEIGHTS: RecommendationWeights = {
  genre: 0.35,
  mood: 0.2,
  artist: 0.15,
  language: 0.15,
  preference: 0.1,
  diversity: 0.05,
};

export interface MusicalProfile {
  genres: string[];
  language: string | null;
  moods: string[];
}

const GENRE_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(indie\s*rock)\b/i, 'Indie Rock'],
  [/\b(alt(?:ernative)?\s*rock)\b/i, 'Alternative Rock'],
  [/\b(dream\s*pop)\b/i, 'Dream Pop'],
  [/\b(indie\s*pop)\b/i, 'Indie Pop'],
  [/\b(indie\s*folk)\b/i, 'Indie Folk'],
  [/\b(indian\s*indie)\b/i, 'Indian Indie'],
  [/\b(hip[\s-]*hop|rap)\b/i, 'Hip-Hop'],
  [/\b(r&b|rhythm and blues|soul)\b/i, 'R&B'],
  [/\b(electronic|edm|synth|house|techno|ambient)\b/i, 'Electronic'],
  [/\b(acoustic|unplugged)\b/i, 'Acoustic'],
  [/\b(classical|carnatic|hindustani|symphony)\b/i, 'Classical'],
  [/\b(jazz)\b/i, 'Jazz'],
  [/\b(k[\s-]*pop)\b/i, 'K-Pop'],
  [/\b(j[\s-]*pop)\b/i, 'J-Pop'],
  [/\b(metal|heavy metal)\b/i, 'Metal'],
  [/\b(soundtrack|ost|from "|film|movie|original motion picture)\b/i, 'Film Soundtrack'],
  [/\b(indie)\b/i, 'Indie'],
  [/\b(rock)\b/i, 'Rock'],
  [/\b(pop)\b/i, 'Pop'],
];

const MOOD_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(melod|romantic|love|kadhal|kaadhal|ishq|pyar|heart)\b/i, 'Romantic'],
  [/\b(sad|lonely|pain|broken|tears|melanchol)\b/i, 'Melancholic'],
  [/\b(chill|lofi|lo-fi|calm|sleep|night|dream)\b/i, 'Chill'],
  [/\b(party|dance|club|kuthu|energy|hype|workout)\b/i, 'Energetic'],
];

export function extractMusicalProfile(track: Track): MusicalProfile {
  const text = `${track.title || ''} ${track.album?.title || ''} ${track.artist || ''} ${(track as unknown as { genre?: string }).genre || ''}`;
  const genres: string[] = [];
  for (const [re, label] of GENRE_KEYWORDS) {
    if (re.test(text) && !genres.includes(label)) genres.push(label);
  }
  const moods: string[] = [];
  for (const [re, label] of MOOD_KEYWORDS) {
    if (re.test(text) && !moods.includes(label)) moods.push(label);
  }

  let language: string | null = (track as unknown as { language?: string }).language?.trim() || null;
  if (!language) {
    if (/[\u0B80-\u0BFF]/.test(text) || /\b(tamil|kollywood)\b/i.test(text)) language = 'Tamil';
    else if (/[\u0900-\u097F]/.test(text) || /\b(hindi|bollywood)\b/i.test(text)) language = 'Hindi';
    else if (/[\u0D00-\u0D7F]/.test(text) || /\b(malayalam|mollywood)\b/i.test(text)) language = 'Malayalam';
    else if (/[\u0C00-\u0C7F]/.test(text) || /\b(telugu|tollywood)\b/i.test(text)) language = 'Telugu';
    else if (/[\u0C80-\u0CFF]/.test(text) || /\b(kannada|sandalwood)\b/i.test(text)) language = 'Kannada';
    else if (/[\uAC00-\uD7AF]/.test(text)) language = 'Korean';
    else if (/[\u3040-\u30FF]/.test(text)) language = 'Japanese';
  }

  return { genres, language, moods };
}

export function summarizeMixContext(tracks: Track[], seedTitle?: string): { title: string; contextLabel: string } {
  const genreCounts = new Map<string, number>();
  const langCounts = new Map<string, number>();
  for (const t of tracks.slice(0, 50)) {
    const prof = extractMusicalProfile(t);
    for (const g of prof.genres) genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    if (prof.language) langCounts.set(prof.language, (langCounts.get(prof.language) ?? 0) + 1);
  }
  const topGenres = Array.from(genreCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([g]) => g);
  const topLang = Array.from(langCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];

  const tags = [topLang, ...topGenres].filter(Boolean);
  if (tags.length > 0) {
    return {
      title: `Smart Mix · ${tags.slice(0, 2).join(' · ')}`,
      contextLabel: seedTitle ? `Based on ${seedTitle}` : `Weighted by ${tags.join(', ')}`,
    };
  }
  return {
    title: seedTitle ? `Smart Mix · ${seedTitle}` : 'Smart Mix',
    contextLabel: seedTitle ? `Based on ${seedTitle}` : 'Inspired by your current selection',
  };
}

export function scoreRecommendationCandidate(
  candidate: Track,
  seedProfiles: MusicalProfile[],
  seedArtists: Set<string>,
  skippedIds: Set<string>,
  weights: RecommendationWeights = DEFAULT_RECOMMENDATION_WEIGHTS
): number {
  if (skippedIds.has(candidate.id)) return -1;
  const candProf = extractMusicalProfile(candidate);
  const candArtist = getPrimaryArtistKey(candidate);

  const seedGenres = new Set(seedProfiles.flatMap((p) => p.genres));
  const seedMoods = new Set(seedProfiles.flatMap((p) => p.moods));
  const seedLangs = new Set(seedProfiles.map((p) => p.language).filter(Boolean) as string[]);

  const parts: Array<{ weight: number; score: number }> = [];
  if (seedGenres.size > 0 && candProf.genres.length > 0) {
    const overlap = candProf.genres.filter((g) => seedGenres.has(g)).length;
    parts.push({ weight: weights.genre, score: overlap / Math.max(1, Math.min(seedGenres.size, candProf.genres.length)) });
  }
  if (seedMoods.size > 0 && candProf.moods.length > 0) {
    const overlap = candProf.moods.filter((m) => seedMoods.has(m)).length;
    parts.push({ weight: weights.mood, score: overlap / Math.max(1, candProf.moods.length) });
  }
  if (seedLangs.size > 0 && candProf.language) {
    parts.push({ weight: weights.language, score: seedLangs.has(candProf.language) ? 1 : 0 });
  }
  parts.push({ weight: weights.artist, score: seedArtists.has(candArtist) ? 0.85 : 0.45 });
  parts.push({ weight: weights.diversity, score: seedArtists.has(candArtist) ? 0.2 : 1.0 });

  const totalW = parts.reduce((s, p) => s + p.weight, 0);
  if (totalW <= 0) return 0.5;
  return parts.reduce((s, p) => s + (p.weight / totalW) * p.score, 0);
}

/**
 * Ranks and interleaves tracks using genre/language/mood weighting, canonical
 * deduplication, skipped-track filtering, and artist-cooldown spacing.
 */
export function buildSmartMixQueue(tracks: Track[], cooldownWindow = 2): Track[] {
  const playable = tracks.filter((t) => t.availability !== 'metadata');
  const { canonical } = collapseArtistTracks(playable, 3);
  if (canonical.length <= 1) return canonical;

  const skippedIds = new Set(useRecommendationStore.getState().skippedTrackIds);
  const seeds = canonical.slice(0, Math.min(10, canonical.length));
  const seedProfiles = seeds.map(extractMusicalProfile);
  const seedArtists = new Set(seeds.map(getPrimaryArtistKey));

  const scored = canonical
    .map((t) => ({
      track: t,
      score: scoreRecommendationCandidate(t, seedProfiles, seedArtists, skippedIds) + Math.random() * 0.08,
    }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.track);

  return applyArtistCooldownGuard(scored, cooldownWindow);
}

export async function getSongRadio(seed: Track, limit = 20): Promise<Track[]> {
  const cacheKey = `song:${seed.id}`;
  const cached = radioCache.get(cacheKey);
  if (cached) return cached.slice(0, limit);

  const primaryArtist =
    seed.artists?.[0]?.name ||
    seed.artist.split(/[,&]/)[0]?.trim() ||
    seed.artist;
  const excluded = new Set(useRecommendationStore.getState().excludedTrackIds);
  excluded.add(seed.id);

  const results = await musicProviderManager.searchAll(primaryArtist).catch(() => ({
    tracks: [],
    artists: [],
    albums: [],
  }));

  const unique = deduplicateTracks(results.tracks, excluded);
  const spaced = applyArtistCooldownGuard(unique, 2, [seed]).slice(0, limit);
  const queue = [seed, ...spaced];
  if (spaced.length > 0) radioCache.set(cacheKey, queue);
  return queue;
}

export async function getArtistRadio(artistName: string, limit = 20): Promise<Track[]> {
  const cacheKey = `artist:${artistName.toLowerCase()}`;
  const cached = radioCache.get(cacheKey);
  if (cached) return cached.slice(0, limit);

  const excluded = new Set(useRecommendationStore.getState().excludedTrackIds);
  const results = await musicProviderManager.searchAll(artistName).catch(() => ({
    tracks: [],
    artists: [],
    albums: [],
  }));

  const unique = deduplicateTracks(results.tracks, excluded);
  const spaced = applyArtistCooldownGuard(unique, 2).slice(0, limit);
  if (spaced.length > 0) radioCache.set(cacheKey, spaced);
  return spaced;
}

export async function getPlaylistRecommendations(
  playlistTracks: Track[],
  limit = 10
): Promise<Track[]> {
  if (playlistTracks.length === 0) return [];
  const excluded = new Set([
    ...useRecommendationStore.getState().excludedTrackIds,
    ...playlistTracks.map((t) => t.id),
  ]);

  const seedArtist =
    playlistTracks[0].artists?.[0]?.name ||
    playlistTracks[0].artist.split(/[,&]/)[0]?.trim() ||
    playlistTracks[0].artist;

  const results = await musicProviderManager.searchAll(seedArtist).catch(() => ({
    tracks: [],
    artists: [],
    albums: [],
  }));

  const unique = deduplicateTracks(results.tracks, excluded);
  return applyArtistCooldownGuard(unique, 2, playlistTracks).slice(0, limit);
}

export async function getAutoplayNextTrack(
  currentTrack: Track,
  recentIds: string[]
): Promise<Track | null> {
  const { autoplayEnabled, excludedTrackIds } = useRecommendationStore.getState();
  if (!autoplayEnabled) return null;

  const radio = await getSongRadio(currentTrack, 20);
  const skip = new Set([...recentIds, ...excludedTrackIds, currentTrack.id]);
  const currentFp = getCanonicalTrackFingerprint(currentTrack);
  const currentArtistKey = getPrimaryArtistKey(currentTrack);

  // Prefer a non-duplicate track from a different primary artist if available
  const candidates = radio.filter(
    (t) => !skip.has(t.id) && getCanonicalTrackFingerprint(t) !== currentFp
  );
  const differentArtist = candidates.find(
    (t) => getPrimaryArtistKey(t) !== currentArtistKey
  );
  return differentArtist ?? candidates[0] ?? null;
}
