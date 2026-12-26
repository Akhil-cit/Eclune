import { filterClockSamples, type ClockSample, type SyncTrackPayload } from './syncProtocol';

export const DEFAULT_SYNC_SERVER_URL = 'https://eclune-sync-server.eclune-sync-server.workers.dev';
export const SYNC_SERVER_URL_STORAGE_KEY = 'eclune_sync_server_url';

export function getClientMonotonicMs(): number {
  const perf = (globalThis as unknown as { performance?: { now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

/**
 * Maps client monotonic clock (`performance.now()`) to the authoritative server clock
 * without ever mixing local `Date.now()` into scheduling math.
 */
export class ClockSynchronizer {
  private samples: ClockSample[] = [];
  private offsetMs = 0;
  private rttMs = 0;
  private seq = 0;
  private hasLock = false;

  reset(): void {
    this.samples = [];
    this.offsetMs = 0;
    this.rttMs = 0;
    this.seq = 0;
    this.hasLock = false;
  }

  nextPing(): { type: 'PING'; t0Mono: number; seq: number } {
    return {
      type: 'PING',
      t0Mono: getClientMonotonicMs(),
      seq: ++this.seq,
    };
  }

  recordPong(t0Mono: number, t1Server: number, t2Server: number, t3Mono = getClientMonotonicMs()): {
    offsetMs: number;
    rttMs: number;
    sampleCount: number;
    locked: boolean;
  } {
    const rttMs = Math.max(0, t3Mono - t0Mono - Math.max(0, t2Server - t1Server));
    // serverMs - localMonoMs
    const offsetMs = (t1Server - t0Mono + (t2Server - t3Mono)) / 2;
    const nextSamples = [...this.samples, { rttMs, offsetMs }];
    if (nextSamples.length > 20) {
      const bestIdx = nextSamples.reduce((best, s, i) => (s.rttMs < nextSamples[best].rttMs ? i : best), 0);
      if (bestIdx === 0) {
        this.samples = [nextSamples[0], ...nextSamples.slice(-19)];
      } else {
        this.samples = nextSamples.slice(-20);
      }
    } else {
      this.samples = nextSamples;
    }
    const filtered = filterClockSamples(this.samples);
    this.offsetMs = filtered.offsetMs;
    this.rttMs = filtered.rttMs;
    this.hasLock = this.samples.length >= 3;
    return {
      offsetMs: this.offsetMs,
      rttMs: this.rttMs,
      sampleCount: this.samples.length,
      locked: this.hasLock,
    };
  }

  getOffsetMs(): number {
    return this.offsetMs;
  }

  getRttMs(): number {
    return this.rttMs;
  }

  isLocked(): boolean {
    return this.hasLock;
  }

  estimatedServerNowMs(localMonoMs = getClientMonotonicMs()): number {
    return localMonoMs + this.offsetMs;
  }

  msUntilServerTime(targetServerTimeMs: number, localMonoMs = getClientMonotonicMs()): number {
    return targetServerTimeMs - this.estimatedServerNowMs(localMonoMs);
  }
}

export type DriftAction =
  | { kind: 'none'; driftMs: number }
  | { kind: 'rate'; driftMs: number; rate: number }
  | { kind: 'seek'; driftMs: number }
  | { kind: 'reconcile'; driftMs: number };

/**
 * Smooth, stutter-free drift correction policy (prioritizes uninterrupted audio):
 * - |drift| <= 60ms: dead zone (no correction)
 * - 60ms < |drift| <= 750ms: gentle pitch-preserving playbackRate nudge (0.985x - 1.015x, max 1.025x above 250ms)
 * - 750ms < |drift| <= 3000ms: controlled seek (gated by persistence + cooldown in SmoothDriftController)
 * - |drift| > 3000ms: full state reconciliation
 *
 * Sign convention: driftMs = actualPositionMs - expectedPositionMs.
 * Positive drift means client is AHEAD -> slow down slightly (< 1.0).
 * Negative drift means client is BEHIND -> speed up slightly (> 1.0).
 */
export function computeDriftAction(actualPosMs: number, expectedPosMs: number): DriftAction {
  const driftMs = Math.round((actualPosMs - expectedPosMs) * 10) / 10;
  const abs = Math.abs(driftMs);
  if (abs <= 60) {
    return { kind: 'none', driftMs };
  }
  if (abs <= 750) {
    const maxMag = abs <= 250 ? 0.015 : 0.025;
    const magnitude = Math.min(maxMag, Math.max(0.008, (abs / 1000) * 0.08));
    const rate = driftMs > 0 ? 1 - magnitude : 1 + magnitude;
    return { kind: 'rate', driftMs, rate: Math.round(rate * 1000) / 1000 };
  }
  if (abs <= 3000) {
    return { kind: 'seek', driftMs };
  }
  return { kind: 'reconcile', driftMs };
}

/**
 * Stateful drift controller with median jitter filtering, dead-zone hysteresis,
 * consecutive-tick persistence, and seek cooldown to eliminate micro-pause stuttering.
 */
export class SmoothDriftController {
  private history: number[] = [];
  private activeMode: 'none' | 'rate' = 'none';
  private activeRate = 1.0;
  private persistentRateTicks = 0;
  private persistentSeekTicks = 0;
  private lastSeekMonoMs = -Infinity;
  private readonly seekCooldownMs = 8000;
  private readonly enterRateMs = 60;
  private readonly exitRateMs = 35;
  private readonly seekThresholdMs = 750;

  reset(): void {
    this.history = [];
    this.activeMode = 'none';
    this.activeRate = 1.0;
    this.persistentRateTicks = 0;
    this.persistentSeekTicks = 0;
  }

  evaluate(actualPosMs: number, expectedPosMs: number, nowMonoMs = getClientMonotonicMs()): DriftAction {
    const rawDrift = actualPosMs - expectedPosMs;
    this.history = [...this.history.slice(-2), rawDrift];
    const sorted = [...this.history].sort((a, b) => a - b);
    const smoothed = Math.round((sorted.length === 2
      ? (Math.abs(sorted[0]) <= Math.abs(sorted[1]) ? sorted[0] : sorted[1])
      : sorted[Math.floor(sorted.length / 2)]) * 10) / 10;
    const abs = Math.abs(smoothed);

    // 1. Severe drift (> 3000ms) or sustained large drift (> 750ms for 3 consecutive ticks)
    if (abs > this.seekThresholdMs) {
      this.persistentSeekTicks += 1;
      const canSeek = nowMonoMs - this.lastSeekMonoMs >= this.seekCooldownMs;
      if (canSeek && (abs > 3000 || this.persistentSeekTicks >= 3)) {
        this.lastSeekMonoMs = nowMonoMs;
        this.persistentSeekTicks = 0;
        this.persistentRateTicks = 0;
        this.activeMode = 'none';
        this.activeRate = 1.0;
        this.history = [];
        return { kind: abs > 3000 ? 'reconcile' : 'seek', driftMs: smoothed };
      }
      // Require 2 ticks or active correction before nudging rate so a single spike never disturbs audio
      if (this.persistentSeekTicks < 2 && this.activeMode === 'none') {
        return { kind: 'none', driftMs: smoothed };
      }
      const mag = 0.025;
      const rate = smoothed > 0 ? 1 - mag : 1 + mag;
      this.activeMode = 'rate';
      this.activeRate = rate;
      return { kind: 'rate', driftMs: smoothed, rate };
    }
    this.persistentSeekTicks = 0;

    // 2. Dead-zone hysteresis (enter > 60ms for 2 ticks, exit < 35ms)
    if (this.activeMode === 'rate') {
      if (abs <= this.exitRateMs) {
        this.activeMode = 'none';
        this.activeRate = 1.0;
        this.persistentRateTicks = 0;
        return { kind: 'none', driftMs: smoothed };
      }
    } else if (abs <= this.enterRateMs) {
      this.persistentRateTicks = 0;
      return { kind: 'none', driftMs: smoothed };
    } else {
      this.persistentRateTicks += 1;
      if (this.persistentRateTicks < 2) {
        return { kind: 'none', driftMs: smoothed };
      }
    }

    // 3. Smooth pitch-preserving playback-rate correction
    const maxMag = abs <= 250 ? 0.015 : 0.025;
    const targetMag = Math.min(maxMag, Math.max(0.008, (abs / 1000) * 0.08));
    const targetRate = Math.round((smoothed > 0 ? 1 - targetMag : 1 + targetMag) * 1000) / 1000;
    this.activeMode = 'rate';
    this.activeRate = targetRate;
    return { kind: 'rate', driftMs: smoothed, rate: targetRate };
  }

  getActiveRate(): number {
    return this.activeRate;
  }
}

const VERSION_MARKERS = [
  'live',
  'remix',
  'slowed',
  'reverb',
  'sped up',
  'speed up',
  'nightcore',
  'acoustic',
  'instrumental',
  'karaoke',
  'cover',
  'unplugged',
  'lofi',
  'lo-fi',
  '8d',
  'male',
  'female',
];

function normalizeText(raw?: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(from\s+["']?[^)"']+["']?\)/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMarkers(raw: string): Set<string> {
  const lower = raw.toLowerCase();
  const found = new Set<string>();
  for (const m of VERSION_MARKERS) {
    if (new RegExp(`\\b${m.replace(/\s+/g, '\\s+')}\\b`, 'i').test(lower)) {
      found.add(m);
    }
  }
  return found;
}

export interface RecordingMatchResult {
  matched: boolean;
  reason?: string;
  confidence: 'exact-id' | 'isrc' | 'metadata' | 'mismatch';
}

/**
 * Ensures every participant plays the exact same authorized recording
 * rather than substituting live/remix/slowed/cover/30s-preview versions.
 */
export function verifySameRecording(
  requested: SyncTrackPayload,
  candidate: {
    id: string;
    title: string;
    artist: string;
    duration: number;
    provider?: string;
    isrc?: string;
  }
): RecordingMatchResult {
  // Reject 30-second previews when full song is longer
  if (requested.duration > 45 && candidate.duration > 0 && candidate.duration <= 35) {
    return { matched: false, reason: 'Only a 30-second preview is available.', confidence: 'mismatch' };
  }

  // Exact same provider & track ID
  if (requested.id === candidate.id && (!requested.provider || !candidate.provider || requested.provider === candidate.provider)) {
    return { matched: true, confidence: 'exact-id' };
  }

  // Exact ISRC match (with duration sanity check)
  if (requested.isrc && candidate.isrc && requested.isrc.toUpperCase() === candidate.isrc.toUpperCase()) {
    const durOk =
      requested.duration <= 0 ||
      candidate.duration <= 0 ||
      Math.abs(requested.duration - candidate.duration) <= 4;
    if (durOk) return { matched: true, confidence: 'isrc' };
    return { matched: false, reason: 'Recording duration differs from host track.', confidence: 'mismatch' };
  }

  // Version markers must match (never substitute remix/live/slowed/cover/acoustic)
  const reqMarkers = extractMarkers(`${requested.title} ${requested.versionTag || ''}`);
  const candMarkers = extractMarkers(candidate.title);
  for (const m of reqMarkers) {
    if (!candMarkers.has(m)) {
      return { matched: false, reason: `Missing "${m}" version match.`, confidence: 'mismatch' };
    }
  }
  for (const m of candMarkers) {
    if (!reqMarkers.has(m)) {
      return { matched: false, reason: `Candidate is a different version (${m}).`, confidence: 'mismatch' };
    }
  }

  // Normalized title + artist overlap + duration tolerance
  const reqTitle = normalizeText(requested.title);
  const candTitle = normalizeText(candidate.title);
  if (!reqTitle || reqTitle !== candTitle) {
    return { matched: false, reason: 'Song title does not match host recording.', confidence: 'mismatch' };
  }

  const reqArtistTokens = new Set(normalizeText(requested.artist).split(' ').filter((w) => w.length > 1));
  const candArtistTokens = new Set(normalizeText(candidate.artist).split(' ').filter((w) => w.length > 1));
  let overlap = 0;
  for (const t of reqArtistTokens) {
    if (candArtistTokens.has(t)) overlap += 1;
  }
  if (reqArtistTokens.size > 0 && overlap === 0) {
    return { matched: false, reason: 'Artist does not match host recording.', confidence: 'mismatch' };
  }

  if (requested.duration > 0 && candidate.duration > 0 && Math.abs(requested.duration - candidate.duration) > 3.5) {
    return { matched: false, reason: 'Recording duration does not match host track.', confidence: 'mismatch' };
  }

  return { matched: true, confidence: 'metadata' };
}

export function buildWsUrlFromHttp(httpBaseUrl: string, roomCode: string): string {
  const clean = httpBaseUrl.trim().replace(/\/+$/, '');
  const wsBase = clean.startsWith('https://')
    ? clean.replace(/^https:\/\//, 'wss://')
    : clean.startsWith('http://')
      ? clean.replace(/^http:\/\//, 'ws://')
      : clean.startsWith('wss://') || clean.startsWith('ws://')
        ? clean
        : `wss://${clean}`;
  return `${wsBase}/ws/${roomCode.trim().toUpperCase()}`;
}
