import type { Track, TrackAlternateSource } from './types';

const VERSION_QUALIFIER_PATTERNS: Array<[string, RegExp]> = [
  ['remix', /\b(remix|rework|flip|bootleg|edit)\b/i],
  ['live', /\b(live|concert|session|tour)\b/i],
  ['instrumental', /\b(instrumental|karaoke|off vocal|backing track)\b/i],
  ['acoustic', /\b(acoustic|unplugged|stripped)\b/i],
  ['cover', /\b(cover|tribute|originally performed)\b/i],
  ['sped-up', /\b(sped\s*up|nightcore|slowed|reverb)\b/i],
  ['female', /\b(female\s*(?:version|vocal|vocals)?)\b/i],
  ['male', /\b(male\s*(?:version|vocal|vocals)?)\b/i],
  ['duet', /\b(duet(?:\s+version)?)\b/i],
  ['lang:tamil', /\b(tamil(?:\s+version)?)\b/i],
  ['lang:telugu', /\b(telugu(?:\s+version)?)\b/i],
  ['lang:hindi', /\b(hindi(?:\s+version)?)\b/i],
  ['lang:malayalam', /\b(malayalam(?:\s+version)?)\b/i],
  ['lang:kannada', /\b(kannada(?:\s+version)?)\b/i],
  ['lang:punjabi', /\b(punjabi(?:\s+version)?)\b/i],
];

const SOUNDTRACK_AND_FEATURE_PARENS_RE =
  /\s*[([](?:from\s+["'“”]?[^)\]]+|original\s+motion\s+picture\s+soundtrack|soundtrack(?:\s+version)?|ost|feat\.?\s+[^)\]]+|featuring\s+[^)\]]+|ft\.?\s+[^)\]]+)[)\]]/gi;

const EDITION_PARENS_RE =
  /\s*[([](?:remaster(?:ed)?(?:\s*\d{4})?|acoustic(?:\s+version)?|lo-?fi(?:\s+version)?|slowed(?:\s*(?:\+|&|and)?\s*reverb)?|reverb|unplugged|live(?:\s+at\s+[^)\]]+)?|remix(?:\s+by\s+[^)\]]+)?|radio\s+edit|extended(?:\s+mix|\s+version)?|single\s+version|album\s+version|deluxe(?:\s+edition)?|bonus\s+track|reprise|duet(?:\s+version)?|sad\s+version|instrumental|karaoke|explicit|clean)[)\]]/gi;

const TRAILING_FEATURE_RE = /\s+(?:feat|featuring|ft)\.?\s+.+$/i;

const TRAILING_DASH_EDITION_RE =
  /\s*[-–—]\s*(?:from\s+["'“”]?.*|original\s+motion\s+picture\s+soundtrack|remaster(?:ed)?(?:\s*\d{4})?|single\s+version|album\s+version|acoustic(?:\s+version)?|lo-?fi(?:\s+version)?|slowed(?:\s*(?:\+|&|and)?\s*reverb)?|unplugged|live(?:\s+version)?|radio\s+edit|remix|reprise|duet|instrumental|karaoke)$/i;

/**
 * Strips combining diacritics ONLY from Latin characters so Indic scripts
 * (Tamil, Hindi, Malayalam, Telugu, etc.) preserve their vowel & virama marks.
 */
export function stripLatinDiacritics(input: string): string {
  return input.replace(/[\u00C0-\u024F\u1E00-\u1EFF]+/g, (segment) =>
    segment.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
  );
}

export function normalizeUnicodeQuery(input: string): string {
  return String(input || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes a track title for cross-provider matching while retaining
 * major edition signals via extractVersionSignature().
 */
export function normalizeTitle(title: string): string {
  return stripLatinDiacritics(normalizeUnicodeQuery(title))
    .toLowerCase()
    .replace(SOUNDTRACK_AND_FEATURE_PARENS_RE, '')
    .replace(TRAILING_FEATURE_RE, '')
    .replace(/\s*-\s*(?:remaster(?:ed)?(?:\s*\d{4})?|single version|album version|from\s+["'“”]?.*)$/i, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Aggressively strips movie/soundtrack tags, edition labels, and featured
 * artist suffixes so duplicate cuts under the same artist collapse together.
 */
export function canonicalizeTrackTitle(title: string): string {
  let cleaned = stripLatinDiacritics(normalizeUnicodeQuery(title)).toLowerCase();
  let prev = '';
  while (prev !== cleaned) {
    prev = cleaned;
    cleaned = cleaned
      .replace(SOUNDTRACK_AND_FEATURE_PARENS_RE, '')
      .replace(EDITION_PARENS_RE, '')
      .replace(TRAILING_FEATURE_RE, '')
      .replace(TRAILING_DASH_EDITION_RE, '')
      .trim();
  }
  return cleaned
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArtistName(artist: string): string {
  return stripLatinDiacritics(normalizeUnicodeQuery(artist))
    .toLowerCase()
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b/i)[0]
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getNormalizedArtistSet(track: Track): string[] {
  const rawNames: string[] = [];
  if (Array.isArray(track.artists) && track.artists.length > 0) {
    for (const a of track.artists) {
      if (a?.name) rawNames.push(a.name);
    }
  } else if (track.artist) {
    for (const part of track.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b/i)) {
      if (part.trim()) rawNames.push(part);
    }
  }
  const normalized = rawNames
    .map((n) =>
      stripLatinDiacritics(normalizeUnicodeQuery(n))
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
  return Array.from(new Set(normalized)).sort();
}

function areArtistsCompatible(a: Track, b: Track): boolean {
  const setA = getNormalizedArtistSet(a);
  const setB = getNormalizedArtistSet(b);
  if (setA.length === 0 || setB.length === 0) return false;
  if (setA.join('|') === setB.join('|')) return true;
  const smaller = setA.length <= setB.length ? setA : setB;
  const larger = new Set(setA.length <= setB.length ? setB : setA);
  return smaller.every((name) => larger.has(name));
}

function areLanguagesCompatible(a: Track, b: Track): boolean {
  const langA = ((a as Track & { language?: string }).language || '').trim().toLowerCase();
  const langB = ((b as Track & { language?: string }).language || '').trim().toLowerCase();
  if (!langA || !langB) return true;
  return langA === langB;
}

export function getCanonicalTrackFingerprint(track: Track): string {
  const titleKey = canonicalizeTrackTitle(track.title);
  const versionSig = extractVersionSignature(track.title, track.explicit);
  return `${titleKey}::${versionSig}`;
}

export function extractVersionSignature(title: string, explicit?: boolean): string {
  const flags: string[] = [];
  for (const [label, pattern] of VERSION_QUALIFIER_PATTERNS) {
    if (pattern.test(title)) {
      flags.push(label);
    }
  }
  if (explicit) {
    flags.push('explicit');
  }
  return flags.sort().join('|');
}

function getProviderQualityBonus(provider?: string): number {
  switch (provider) {
    case 'local':
      return 400;
    case 'jiosaavn':
      return 260;
    case 'tracks':
      return 200;
    case 'itunes':
      return 120;
    case 'commons':
      return 60;
    default:
      return 0;
  }
}

function getSourceQualityScore(track: Track): number {
  let score = 0;
  if (track.availability === 'full' || track.isLocal) score += 1200;
  if (track.isLocal) score += 500;
  if (track.isLossless || track.quality === 'LOSSLESS') score += 300;
  score += getProviderQualityBonus(track.provider);
  if (track.cover) score += 40;
  if (track.duration > 0) score += 10;
  if (track.quality === '320kbps') score += 25;
  // Prefer cleaner canonical titles over heavily tagged soundtrack/edition titles on ties
  if (canonicalizeTrackTitle(track.title) === normalizeTitle(track.title)) {
    score += 15;
  }
  if (!extractVersionSignature(track.title)) {
    score += 15;
  }
  return score;
}

function buildDedupeKey(track: Track): string {
  const titleKey = normalizeTitle(track.title);
  const artistKey = normalizeArtistName(track.artist);
  const versionSig = extractVersionSignature(track.title, track.explicit);
  return `${titleKey}::${artistKey}::${versionSig}`;
}

function areDurationsCompatible(a: Track, b: Track, toleranceSec = 8): boolean {
  if (!a.duration || !b.duration) return true;
  return Math.abs(a.duration - b.duration) <= toleranceSec;
}

export function sameRecording(a: Track, b: Track): boolean {
  if (a.isrc && b.isrc) return a.isrc.toUpperCase() === b.isrc.toUpperCase();
  return buildDedupeKey(a) === buildDedupeKey(b) && areDurationsCompatible(a, b, 8);
}

function mergeGroupIntoCanonical(group: Track[]): Track {
  const sorted = [...group].sort(
    (a, b) => getSourceQualityScore(b) - getSourceQualityScore(a)
  );
  const primary = { ...sorted[0] };

  const altMap = new Map<string, TrackAlternateSource>();
  for (const item of sorted) {
    if (item.alternateSources) {
      for (const alt of item.alternateSources) {
        altMap.set(`${alt.provider}:${alt.trackId}`, alt);
      }
    }
    if (item.id !== primary.id) {
      altMap.set(`${item.provider ?? 'unknown'}:${item.id}`, {
        provider: item.provider ?? 'unknown',
        trackId: item.id,
        streamUrl: item.streamUrl,
        quality: item.quality,
        codec: item.codec,
        credit: item.credit,
        availability: item.availability ?? (item.isPreview ? 'preview' : undefined),
      });
    }
  }

  if (altMap.size > 0) {
    primary.alternateSources = Array.from(altMap.values());
  }
  if (!primary.cover) {
    const withCover = sorted.find((t) => Boolean(t.cover));
    if (withCover) primary.cover = withCover.cover;
  }
  if (!primary.duration) {
    const withDur = sorted.find((t) => t.duration > 0);
    if (withDur) primary.duration = withDur.duration;
  }

  return primary;
}

/**
 * Duration-bucket collapsing for Artist pages and multi-provider aggregations.
 * Groups tracks by (canonicalTitle + primaryArtist) within a ±3s duration window,
 * retaining the highest-priority canonical track (jiosaavn > itunes > commons,
 * full stream & artwork prioritized) and returning collapsed alternate editions.
 */
export function collapseArtistTracks(
  tracks: Track[],
  durationWindowSec = 3
): { canonical: Track[]; alternates: Track[] } {
  const buckets: Track[][] = [];
  const fingerprintToBuckets = new Map<string, number[]>();

  for (const track of tracks) {
    if (!track?.title) continue;
    const fp = getCanonicalTrackFingerprint(track);
    const candidateBuckets = fingerprintToBuckets.get(fp);
    let placed = false;

    if (candidateBuckets) {
      for (const idx of candidateBuckets) {
        const rep = buckets[idx][0];
        if (
          (track.isrc && rep.isrc && track.isrc.toUpperCase() === rep.isrc.toUpperCase()) ||
          (areDurationsCompatible(rep, track, durationWindowSec) &&
            areArtistsCompatible(rep, track) &&
            areLanguagesCompatible(rep, track))
        ) {
          buckets[idx].push(track);
          placed = true;
          break;
        }
      }
    }

    if (!placed) {
      const nextIdx = buckets.length;
      buckets.push([track]);
      if (candidateBuckets) {
        candidateBuckets.push(nextIdx);
      } else {
        fingerprintToBuckets.set(fp, [nextIdx]);
      }
    }
  }

  const canonical: Track[] = [];
  const alternates: Track[] = [];

  for (const group of buckets) {
    const sorted = [...group].sort(
      (a, b) => getSourceQualityScore(b) - getSourceQualityScore(a)
    );
    const primary = mergeGroupIntoCanonical(sorted);
    canonical.push(primary);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].id !== primary.id) {
        alternates.push(sorted[i]);
      }
    }
  }

  return { canonical, alternates };
}

function scoreMatchRelevance(track: Track, normalizedQuery: string): number {
  if (!normalizedQuery) return getSourceQualityScore(track);

  const normTitle = normalizeTitle(track.title);
  const normArtist = normalizeArtistName(track.artist);
  const queryLower = normalizeTitle(normalizedQuery);

  let score = 0;

  if (normTitle === queryLower) {
    score += 1000;
  } else if (normTitle.startsWith(queryLower)) {
    score += 700;
  } else if (normTitle.includes(queryLower)) {
    score += 450;
  }

  if (normArtist === queryLower) {
    score += 500;
  } else if (normArtist.includes(queryLower)) {
    score += 250;
  }

  const queryTokens = queryLower.split(/\s+/).filter(Boolean);
  if (queryTokens.length > 1) {
    const combined = `${normTitle} ${normArtist}`;
    let matchedTokens = 0;
    for (const token of queryTokens) {
      if (combined.includes(token)) matchedTokens++;
    }
    score += (matchedTokens / queryTokens.length) * 300;
  }

  score += getSourceQualityScore(track) * 0.05;
  return score;
}

export function deduplicateAndRankTracks(
  tracks: Track[],
  query: string
): Track[] {
  const groups: Track[][] = [];
  const keyToGroupIndices = new Map<string, number[]>();

  for (const track of tracks) {
    const key = buildDedupeKey(track);
    const candidateIndices = keyToGroupIndices.get(key);
    let merged = false;

    if (candidateIndices) {
      for (const idx of candidateIndices) {
        if (groups[idx].every((item) => sameRecording(item, track))) {
          groups[idx].push(track);
          merged = true;
          break;
        }
      }
    }

    if (!merged) {
      const newIndex = groups.length;
      groups.push([track]);
      if (candidateIndices) {
        candidateIndices.push(newIndex);
      } else {
        keyToGroupIndices.set(key, [newIndex]);
      }
    }
  }

  const mergedTracks: Track[] = groups.map(mergeGroupIntoCanonical);

  const normalizedQuery = normalizeUnicodeQuery(query);
  return mergedTracks.sort(
    (a, b) =>
      scoreMatchRelevance(b, normalizedQuery) -
      scoreMatchRelevance(a, normalizedQuery)
  );
}
