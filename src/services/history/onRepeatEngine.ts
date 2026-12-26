import type { Track } from '@/services/music/types';
import type { ListeningEventRecord } from '@/services/history/listeningAnalytics';

function isSyntheticQaTrack(track?: Track | null): boolean {
  if (!track) return false;
  if (track.id === 'test-onrepeat-a' || track.id === 'test-onrepeat-b') return true;
  if (track.title === 'Most Repeated Song' && track.artist === 'Artist A') return true;
  if (track.title === 'Less Repeated Song' && track.artist === 'Artist B') return true;
  return false;
}

const ROLLING_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ON_REPEAT_TRACKS = 30;
const MS_PER_DAY = 86_400_000;

function normalizeKey(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9\u0900-\u0DFF\uAC00-\uD7AF]+/g, ' ')
    .trim();
}

const VERSION_TAG_RE =
  /\b(remix|acoustic|live|unplugged|sped up|slowed|reverb|instrumental|karaoke|cover|female|male|tamil|telugu|hindi|malayalam|kannada|english)\b/i;

function extractVersionTag(title: string): string {
  const m = title.match(VERSION_TAG_RE);
  return m ? m[1].toLowerCase() : '';
}

function isSameRecording(a: Track, b: Track): boolean {
  if (a.id === b.id) return true;
  if (a.isrc && b.isrc && a.isrc === b.isrc) return true;
  const titleA = normalizeKey(a.title);
  const titleB = normalizeKey(b.title);
  const artistA = normalizeKey(a.artist);
  const artistB = normalizeKey(b.artist);
  if (!titleA || !titleB || titleA !== titleB) return false;
  if (artistA !== artistB) return false;
  if (extractVersionTag(a.title) !== extractVersionTag(b.title)) return false;
  if (a.duration > 0 && b.duration > 0 && Math.abs(a.duration - b.duration) > 3) {
    return false;
  }
  return true;
}

function isEarlySkip(ev: ListeningEventRecord): boolean {
  if (ev.skipped) return true;
  const dur = ev.track?.duration ?? 0;
  const listened = ev.listenSec ?? 0;
  return dur >= 30 && listened > 0 && listened < 12;
}

function isQualifyingPlay(ev: ListeningEventRecord): boolean {
  if (!ev?.track?.id || isSyntheticQaTrack(ev.track)) return false;
  if (ev.track.availability === 'metadata') return false;
  if (isEarlySkip(ev)) return false;
  return (ev.listenSec ?? 0) >= 10;
}

interface TrackAgg {
  track: Track;
  qualifyingPlays: number;
  lastPlayedAt: number;
  weightedPlays: number;
  recentListenSec: number;
  completionSum: number;
  recentSkips: number;
  distinctDays: Set<string>;
}

export function isOnRepeatEligible(
  events: ListeningEventRecord[],
  nowMs = Date.now()
): boolean {
  if (!Array.isArray(events) || events.length === 0) return false;

  const playCounts = new Map<string, number>();
  for (const ev of events) {
    if (!isQualifyingPlay(ev)) continue;
    playCounts.set(ev.track.id, (playCounts.get(ev.track.id) ?? 0) + 1);
  }

  let distinctListened = 0;
  let distinctRepeated = 0;
  for (const count of playCounts.values()) {
    if (count >= 1) distinctListened += 1;
    if (count >= 2) distinctRepeated += 1;
  }

  if (distinctListened < 30 || distinctRepeated < 10) return false;
  return rankOnRepeatTracks(events, nowMs).length > 0;
}

export function rankOnRepeatTracks(
  events: ListeningEventRecord[],
  nowMs = Date.now(),
  limit = MAX_ON_REPEAT_TRACKS
): Track[] {
  if (!Array.isArray(events) || events.length === 0) return [];
  const cutoff = nowMs - ROLLING_WINDOW_MS;
  const aggMap = new Map<string, TrackAgg>();

  for (const ev of events) {
    if (!ev?.track?.id || isSyntheticQaTrack(ev.track)) continue;
    if (ev.track.availability === 'metadata') continue;
    if (!Number.isFinite(ev.playedAt) || ev.playedAt < cutoff) continue;

    const ageDays = Math.max(0, (nowMs - ev.playedAt) / MS_PER_DAY);
    const decay = Math.exp(-ageDays / 7);
    const skipped = isEarlySkip(ev);
    const listened = ev.listenSec ?? 0;

    if (!skipped && listened < 10) continue;

    const dur = ev.track.duration ?? 0;
    const completionRatio =
      dur > 0 ? Math.min(1, listened / dur) : ev.completed ? 1 : 0.65;
    const dayKey = new Date(ev.playedAt).toISOString().slice(0, 10);

    let existing = aggMap.get(ev.track.id);
    if (!existing) {
      existing = {
        track: ev.track,
        qualifyingPlays: 0,
        lastPlayedAt: ev.playedAt,
        weightedPlays: 0,
        recentListenSec: 0,
        completionSum: 0,
        recentSkips: 0,
        distinctDays: new Set<string>(),
      };
      aggMap.set(ev.track.id, existing);
    }

    if (skipped) {
      existing.recentSkips += decay;
    } else {
      existing.qualifyingPlays += 1;
      existing.weightedPlays += decay;
      existing.recentListenSec += listened * decay;
      existing.completionSum += completionRatio * decay;
      existing.distinctDays.add(dayKey);
      if (ev.playedAt >= existing.lastPlayedAt) {
        existing.lastPlayedAt = ev.playedAt;
        existing.track = ev.track;
      }
    }
  }

  const scored = Array.from(aggMap.values())
    .filter((agg) => agg.weightedPlays > 0)
    .map((agg) => {
      const daysSinceLast = Math.max(0, (nowMs - agg.lastPlayedAt) / MS_PER_DAY);
      const recencyBoost = Math.exp(-daysSinceLast / 5) * 1.4;
      const durationScore = Math.min(2.0, agg.recentListenSec / 420);
      const repeatBonus = agg.weightedPlays > 1 ? Math.log2(agg.weightedPlays) * 0.9 : 0;
      const daySpreadBonus =
        agg.distinctDays.size > 1 ? Math.log2(agg.distinctDays.size) * 0.75 : 0;
      const skipPenalty = agg.recentSkips * 0.55;
      const score = Math.max(
        0,
        agg.weightedPlays * 2.0 +
          agg.completionSum * 0.8 +
          durationScore +
          recencyBoost +
          repeatBonus +
          daySpreadBonus -
          skipPenalty
      );
      return { track: agg.track, score, lastPlayedAt: agg.lastPlayedAt };
    })
    .filter((item) => item.score > 0.25)
    .sort((a, b) => b.score - a.score || b.lastPlayedAt - a.lastPlayedAt);

  const unique: Track[] = [];
  for (const item of scored) {
    if (unique.some((ex) => isSameRecording(ex, item.track))) continue;
    unique.push(item.track);
    if (unique.length >= limit) break;
  }

  return unique;
}
