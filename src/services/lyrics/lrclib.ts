import type { LyricLine, SyncedLyrics } from '../music/types';
import {
  canonicalizeTrackTitle,
  normalizeArtistName,
} from '../music/trackMatcher';
import { detectTextScript } from '../translation/languageDetector';
import { getCachedLyrics, setCachedLyrics } from './cache';
import { buildPlainLyrics, estimateWordTimings, parseLRC } from './parser';

interface LrclibTrackResponse {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const LRCLIB_BASE_URL = 'https://lrclib.net/api';
export const MAX_SYNC_DURATION_DIFF_SEC = 4;

function cleanTitleForLyricsSearch(title: string): string {
  const stripped = title
    .replace(/\s*[([](?:from\s+["'“”]?[^)\]]+|original\s+motion\s+picture\s+soundtrack|ost|feat\.?\s+[^)\]]+|featuring\s+[^)\]]+|ft\.?\s+[^)\]]+)[)\]]/gi, '')
    .replace(/\s*-\s*(?:from\s+["'“”]?.*|remaster(?:ed)?(?:\s*\d{4})?|single version|album version)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || canonicalizeTrackTitle(title) || title.trim();
}

function extractPrimaryArtistForLyrics(artist: string): string {
  const primary = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b/i)[0]?.trim();
  return primary || artist.trim();
}

function isWithinSyncDurationGate(
  candidateDuration?: number,
  audioDuration?: number
): boolean {
  if (
    typeof audioDuration !== 'number' ||
    !Number.isFinite(audioDuration) ||
    audioDuration <= 0
  ) {
    return true;
  }
  if (
    typeof candidateDuration !== 'number' ||
    !Number.isFinite(candidateDuration) ||
    candidateDuration <= 0
  ) {
    return true;
  }
  return Math.abs(candidateDuration - audioDuration) <= MAX_SYNC_DURATION_DIFF_SEC;
}

function artistTokensOverlap(candidateArtist: string | undefined, targetArtist: string): boolean {
  if (!candidateArtist) return false;
  const a = normalizeArtistName(candidateArtist);
  const b = normalizeArtistName(targetArtist);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const tokensA = new Set(a.split(/\s+/).filter((t) => t.length > 2));
  const tokensB = b.split(/\s+/).filter((t) => t.length > 2);
  return tokensB.some((t) => tokensA.has(t));
}

function buildSyncedLyrics(lrcText: string): SyncedLyrics | null {
  const parsedLines = parseLRC(lrcText);
  if (parsedLines.length === 0) return null;

  const hasWordLevel = parsedLines.some(
    (line) => line.words && line.words.length > 0 && !line.words[0].isEstimated
  );

  const enrichedLines: LyricLine[] = parsedLines.map((line, idx) => {
    const nextLineTime =
      idx + 1 < parsedLines.length ? parsedLines[idx + 1].time : line.time + 4;
    const words =
      line.words && line.words.length > 0
        ? line.words
        : estimateWordTimings(line, nextLineTime);
    return {
      ...line,
      words,
    };
  });

  return {
    lines: enrichedLines,
    provider: 'lrclib',
    hasWordLevel,
    isSynced: true,
  };
}

function pickBestSearchMatch(
  results: LrclibTrackResponse[],
  duration?: number,
  expectedArtist?: string
): { synced: LrclibTrackResponse | null; plainFallback: LrclibTrackResponse | null } {
  const artistFiltered = expectedArtist
    ? results.filter((r) => artistTokensOverlap(r.artistName, expectedArtist))
    : results;
  const pool = artistFiltered.length > 0 ? artistFiltered : results;

  const validSynced = pool.filter(
    (item) =>
      typeof item.syncedLyrics === 'string' &&
      item.syncedLyrics.trim().length > 0 &&
      isWithinSyncDurationGate(item.duration, duration)
  );

  let bestSynced: LrclibTrackResponse | null = null;
  if (validSynced.length > 0) {
    if (!duration || duration <= 0 || validSynced.length === 1) {
      bestSynced = validSynced[0];
    } else {
      let best = validSynced[0];
      let bestDiff =
        typeof best.duration === 'number'
          ? Math.abs(best.duration - duration)
          : Number.POSITIVE_INFINITY;
      for (let i = 1; i < validSynced.length; i++) {
        const candidate = validSynced[i];
        const diff =
          typeof candidate.duration === 'number'
            ? Math.abs(candidate.duration - duration)
            : Number.POSITIVE_INFINITY;
        if (diff < bestDiff) {
          best = candidate;
          bestDiff = diff;
        }
      }
      bestSynced = best;
    }
  }

  const withPlain = pool.filter(
    (item) => typeof item.plainLyrics === 'string' && item.plainLyrics.trim().length > 0
  );
  let plainFallback: LrclibTrackResponse | null = null;
  if (withPlain.length > 0) {
    plainFallback = withPlain[0];
    if (duration && duration > 0 && withPlain.length > 1) {
      let bestDiff =
        typeof plainFallback.duration === 'number'
          ? Math.abs(plainFallback.duration - duration)
          : Number.POSITIVE_INFINITY;
      for (let i = 1; i < withPlain.length; i++) {
        const candidate = withPlain[i];
        const diff =
          typeof candidate.duration === 'number'
            ? Math.abs(candidate.duration - duration)
            : Number.POSITIVE_INFINITY;
        if (diff < bestDiff) {
          plainFallback = candidate;
          bestDiff = diff;
        }
      }
    }
  }

  return { synced: bestSynced, plainFallback };
}

async function queryLrclibSearch(params: URLSearchParams): Promise<LrclibTrackResponse[]> {
  const res = await fetch(`${LRCLIB_BASE_URL}/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as LrclibTrackResponse[];
  return Array.isArray(json) ? json : [];
}

export async function fetchLyrics(
  title: string,
  artist: string,
  album?: string,
  duration?: number
): Promise<SyncedLyrics | null> {
  const rawTitle = title.trim();
  const rawArtist = artist.trim();
  if (!rawTitle || !rawArtist) return null;

  const cleanTitle = cleanTitleForLyricsSearch(rawTitle);
  const primaryArtist = extractPrimaryArtistForLyrics(rawArtist);
  const scriptKind = detectTextScript(`${cleanTitle} ${primaryArtist}`);

  const cached = await getCachedLyrics(rawTitle, rawArtist, album, duration);
  if (cached) return cached;

  let plainCandidateText: string | null = null;

  try {
    // 1. Exact /api/get lookup with cleaned title + primary artist
    const getParams = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist,
    });
    if (album && album.trim()) {
      getParams.set('album_name', cleanTitleForLyricsSearch(album));
    }
    if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
      getParams.set('duration', String(Math.round(duration)));
    }

    const getResponse = await fetch(`${LRCLIB_BASE_URL}/get?${getParams.toString()}`, {
      headers: { Accept: 'application/json' },
    });

    if (getResponse.ok) {
      const data = (await getResponse.json()) as LrclibTrackResponse;
      if (data.plainLyrics && !plainCandidateText) {
        plainCandidateText = data.plainLyrics;
      }
      if (data.syncedLyrics && isWithinSyncDurationGate(data.duration, duration)) {
        const parsed = buildSyncedLyrics(data.syncedLyrics);
        if (parsed) {
          await setCachedLyrics(rawTitle, rawArtist, parsed, album, duration);
          return parsed;
        }
      }
    }

    // 2. /api/search with cleaned track_name + primary artist_name
    const searchResults = await queryLrclibSearch(
      new URLSearchParams({
        track_name: cleanTitle,
        artist_name: primaryArtist,
      })
    );

    const primaryPick = pickBestSearchMatch(searchResults, duration, primaryArtist);
    if (primaryPick.synced?.syncedLyrics) {
      const parsed = buildSyncedLyrics(primaryPick.synced.syncedLyrics);
      if (parsed) {
        await setCachedLyrics(rawTitle, rawArtist, parsed, album, duration);
        return parsed;
      }
    }
    if (!plainCandidateText && primaryPick.plainFallback?.plainLyrics) {
      plainCandidateText = primaryPick.plainFallback.plainLyrics;
    }

    // 3. Script-aware fallback for Tamil Unicode, Romanized Tamil, or multi-composer tracks
    const fallbackQueries: URLSearchParams[] = [];
    if (scriptKind === 'tamil-unicode' || scriptKind === 'tamil-romanized' || scriptKind === 'indic') {
      fallbackQueries.push(
        new URLSearchParams({ q: `${cleanTitle} ${primaryArtist}` }),
        new URLSearchParams({ track_name: cleanTitle })
      );
    } else if (cleanTitle !== rawTitle) {
      fallbackQueries.push(new URLSearchParams({ q: `${cleanTitle} ${primaryArtist}` }));
    }

    for (const fq of fallbackQueries) {
      const fbResults = await queryLrclibSearch(fq);
      if (fbResults.length === 0) continue;
      const fbPick = pickBestSearchMatch(fbResults, duration, primaryArtist);
      if (fbPick.synced?.syncedLyrics) {
        const parsed = buildSyncedLyrics(fbPick.synced.syncedLyrics);
        if (parsed) {
          await setCachedLyrics(rawTitle, rawArtist, parsed, album, duration);
          return parsed;
        }
      }
      if (!plainCandidateText && fbPick.plainFallback?.plainLyrics) {
        plainCandidateText = fbPick.plainFallback.plainLyrics;
      }
    }

    // 4. Duration gate rejected all synced matches -> fall back to unsynced plain lyrics
    if (plainCandidateText) {
      const plain = buildPlainLyrics(plainCandidateText, 'lrclib');
      if (plain) {
        await setCachedLyrics(rawTitle, rawArtist, plain, album, duration);
        return plain;
      }
    }

    return null;
  } catch {
    return null;
  }
}
