import { create } from 'zustand';
import { playbackEngine } from '@/services/playback/engine';
import { musicProviderManager } from '@/services/music/provider';
import type { Track } from '@/services/music/types';
import {
  registerSyncPlayInterceptor,
  registerSyncTransportSender,
  usePlayerStore,
  withSuppressedSyncBroadcast,
  withSuppressedSyncBroadcastAsync,
} from './playerStore';
import {
  ClockSynchronizer,
  DEFAULT_SYNC_SERVER_URL,
  SYNC_SERVER_URL_STORAGE_KEY,
  SmoothDriftController,
  buildWsUrlFromHttp,
  getClientMonotonicMs,
  verifySameRecording,
} from '@/services/sync/syncEngine';
import {
  filterClockSamples,
  type AuthoritativeRoomSnapshot,
  type ClockSample,
  type SyncConnectionState,
  type SyncMessage,
  type SyncParticipant,
  type SyncPermissionMode,
  type SyncQueueRequestItem,
  type SyncRole,
  type SyncTrackPayload,
  type SyncTransportMode,
} from '@/services/sync/syncProtocol';

const CALIBRATION_KEY = 'nocturne_sync_calibration_ms';
const SESSION_TOKEN_PREFIX = 'eclune_sync_token_';
const MAX_RECONNECT_ATTEMPTS = 8;

function loadCalibration(): number {
  try {
    const raw = localStorage.getItem(CALIBRATION_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? Math.max(-250, Math.min(250, parsed)) : 0;
  } catch {
    return 0;
  }
}

function loadSyncServerUrl(): string {
  try {
    const stored = localStorage.getItem(SYNC_SERVER_URL_STORAGE_KEY);
    if (stored && stored.trim()) return stored.trim();
  } catch {
    // ignore
  }
  const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_ECLUNE_SYNC_SERVER_URL;
  return envUrl?.trim() || DEFAULT_SYNC_SERVER_URL;
}

function saveRoomToken(code: string, token: string) {
  try {
    localStorage.setItem(`${SESSION_TOKEN_PREFIX}${code.toUpperCase()}`, token);
  } catch {
    // ignore
  }
}

function loadRoomToken(code: string): string | undefined {
  try {
    return localStorage.getItem(`${SESSION_TOKEN_PREFIX}${code.toUpperCase()}`) || undefined;
  } catch {
    return undefined;
  }
}

function inferProvider(t: SyncTrackPayload): 'jiosaavn' | 'itunes' | 'local' | 'commons' | 'tracks' {
  if (t.id.startsWith('tracks:')) return 'tracks';
  if (t.id.startsWith('jiosaavn:')) return 'jiosaavn';
  if (t.id.startsWith('itunes:')) return 'itunes';
  if (t.id.startsWith('commons:')) return 'commons';
  if (t.provider === 'local' || t.provider === 'tracks' || t.provider === 'jiosaavn' || t.provider === 'itunes' || t.provider === 'commons') {
    return t.provider;
  }
  return 'jiosaavn';
}

function toPlayerTrack(t: SyncTrackPayload): Track {
  const provider = inferProvider(t);
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    artists: [{ id: t.artist.toLowerCase(), name: t.artist }],
    album: { id: (t.album || t.title).toLowerCase(), title: t.album || t.title, cover: t.cover || '' },
    cover: t.cover || '',
    duration: t.duration || 0,
    isLocal: provider === 'local',
    provider,
  };
}

function toSyncTrackPayload(track: Track): SyncTrackPayload {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album?.title,
    cover: track.cover && (track.cover.startsWith('https://') || track.cover.startsWith('http://')) ? track.cover : undefined,
    duration: track.duration || 0,
    provider: track.provider,
    providerId: track.id,
  };
}

export interface SyncChatMessage {
  id: string;
  sender: string;
  text: string;
  time: string;
}

export interface SyncDiagnostics {
  transport: SyncTransportMode;
  serverUrl: string;
  clockLocked: boolean;
  driftMs: number;
  playbackRate: number;
  playbackRevision: number;
  queueRevision: number;
  reconnectAttempts: number;
  unavailableMessage: string | null;
}

export interface SyncStoreState {
  isModalOpen: boolean;
  transportMode: SyncTransportMode;
  syncServerUrl: string;
  connectionState: SyncConnectionState;
  role: SyncRole | null;
  participantId: string | null;
  sessionId: string | null;
  sessionName: string;
  sessionToken: string;
  hostAddress: string;
  permissionMode: SyncPermissionMode;
  participants: SyncParticipant[];
  queueRequests: SyncQueueRequestItem[];
  chatMessages: SyncChatMessage[];
  offsetMs: number;
  rttMs: number;
  latencyCalibrationMs: number;
  errorMessage: string | null;
  resyncStatus: 'idle' | 'resyncing' | 'calibrating' | 'correcting' | 'synchronized' | 'error';
  resyncMessage: string | null;
  diagnostics: SyncDiagnostics;

  openModal: () => void;
  closeModal: () => void;
  setSessionName: (name: string) => void;
  setHostAddress: (addr: string) => void;
  setSessionToken: (token: string) => void;
  setSyncServerUrl: (url: string) => void;
  setTransportMode: (mode: SyncTransportMode) => void;
  setPermissionMode: (mode: SyncPermissionMode) => void;
  setLatencyCalibrationMs: (ms: number) => void;
  resyncNow: () => Promise<void>;
  createSession: (name?: string, displayName?: string) => void;
  createWorldwideSession: (name?: string, displayName?: string) => Promise<void>;
  joinSession: (address: string, token: string, displayName?: string) => void;
  joinWorldwideSession: (code: string, displayName?: string) => Promise<void>;
  leaveSession: () => void;
  sendSyncEvent: (msg: SyncMessage) => void;
  sendTrackForRoom: (track: Track, positionMs?: number, queueOverride?: Track[], indexOverride?: number) => void;
  addTrackToRoomQueue: (track: Track) => void;
  playNextInRoomQueue: (track: Track) => void;
  removeFromRoomQueue: (index: number, queueEntryId?: string) => void;
  reorderRoomQueue: (fromIndex: number, toIndex: number) => void;
  clearRoomQueue: () => void;
  requestTrackForRoom: (track: Track) => void;
  resolveQueueRequest: (requestId: string, approve: boolean) => void;
  sendChatMessage: (sender: string, text: string) => void;
}

const clockSync = new ClockSynchronizer();
const driftController = new SmoothDriftController();
let lastAppliedPlaybackRevision = 0;
let lastAppliedRate = 1.0;
let resyncRunId = 0;
let lastResyncTimestampMs = 0;
let unintendedSeeks = 0;
let rateChanges = 0;
let activeSocket: WebSocket | null = null;
let pingTimer: ReturnType<typeof setTimeout> | null = null;
let lastPingSentAt = 0;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let driftTimer: ReturnType<typeof setInterval> | null = null;
let scheduledStartTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let legacyClockSamples: ClockSample[] = [];
let pingSeq = 0;
let intentionalLeave = false;
let reconnectAttempts = 0;
let lastJoinParams: { mode: SyncTransportMode; code: string; displayName: string; hostAddress?: string } | null = null;

// Authoritative timeline tracking for worldwide mode
let authState: {
  trackId: string | null;
  resolvedTrackId: string | null;
  status: 'idle' | 'preparing' | 'playing' | 'paused';
  referencePositionMs: number;
  anchorServerTimeMs: number;
  playbackRevision: number;
  queueRevision: number;
} = {
  trackId: null,
  resolvedTrackId: null,
  status: 'idle',
  referencePositionMs: 0,
  anchorServerTimeMs: 0,
  playbackRevision: 0,
  queueRevision: 0,
};

function isCurrentAuthTrack(currentTrackId?: string | null): boolean {
  if (!currentTrackId) return false;
  return currentTrackId === authState.trackId || currentTrackId === authState.resolvedTrackId;
}
let prepareGeneration = 0;
let activePrepareId: string | null = null;

function clearScheduledStart() {
  if (scheduledStartTimer) {
    clearTimeout(scheduledStartTimer);
    scheduledStartTimer = null;
  }
}

function scheduleAdaptivePing(ws: WebSocket, forceImmediate = false) {
  if (pingTimer) {
    clearTimeout(pingTimer);
    pingTimer = null;
  }
  if (ws.readyState !== WebSocket.OPEN) return;
  const now = Date.now();
  if (forceImmediate && now - lastPingSentAt >= 2_000) {
    lastPingSentAt = now;
    ws.send(JSON.stringify(clockSync.nextPing()));
  }
  const playing = usePlayerStore.getState().isPlaying || authState.status === 'playing';
  const delayMs = playing ? 25_000 : 50_000;
  pingTimer = setTimeout(() => {
    pingTimer = null;
    if (ws.readyState !== WebSocket.OPEN) return;
    lastPingSentAt = Date.now();
    ws.send(JSON.stringify(clockSync.nextPing()));
    scheduleAdaptivePing(ws, false);
  }, delayMs);
}

function stopNetworking(resetIntent = true) {
  if (resetIntent) intentionalLeave = true;
  clearScheduledStart();
  if (pingTimer) {
    clearTimeout(pingTimer);
    pingTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (driftTimer) {
    clearInterval(driftTimer);
    driftTimer = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (activeSocket) {
    try {
      activeSocket.onclose = null;
      activeSocket.close();
    } catch {
      // ignore
    }
    activeSocket = null;
  }
  playbackEngine.setPlaybackRate(1.0);
  playbackEngine.setExternalTrackEndHandler(null);
  legacyClockSamples = [];
  if (resetIntent) {
    clockSync.reset();
    reconnectAttempts = 0;
  }
}

function expectedAuthPositionMs(): number {
  if (authState.status !== 'playing') return authState.referencePositionMs;
  const elapsed = Math.max(0, clockSync.estimatedServerNowMs() - authState.anchorServerTimeMs);
  return authState.referencePositionMs + elapsed;
}

function startWorldwideDriftLoop() {
  if (driftTimer) clearInterval(driftTimer);
  driftTimer = setInterval(() => {
    const s = useSyncStore.getState();
    if (s.transportMode !== 'worldwide' || s.connectionState === 'disconnected' || s.connectionState === 'reconnecting') {
      return;
    }
    if (authState.status !== 'playing' || !authState.trackId) {
      playbackEngine.setPlaybackRate(1.0);
      return;
    }
    const p = usePlayerStore.getState();
    if (!p.currentTrack || !isCurrentAuthTrack(p.currentTrack.id)) return;
    // Never interrupt an active stream open/buffer cycle (prevents false stalls & AbortError loops)
    if (playbackEngine.isPreparingOrBuffering()) return;
    if (playbackEngine.getStatus() === 'error') return;

    const actualMs = playbackEngine.getCurrentTime() * 1000;
    const expectedMs = expectedAuthPositionMs() + s.latencyCalibrationMs;
    const action = driftController.evaluate(actualMs, expectedMs);

    if (action.kind === 'none') {
      if (lastAppliedRate !== 1.0) {
        lastAppliedRate = 1.0;
        playbackEngine.setPlaybackRate(1.0);
        rateChanges += 1;
      }
      if (s.connectionState === 'correcting') {
        useSyncStore.setState({ connectionState: 'synchronized' });
      }
    } else if (action.kind === 'rate') {
      if (Math.abs(action.rate - lastAppliedRate) >= 0.004) {
        lastAppliedRate = action.rate;
        playbackEngine.setPlaybackRate(action.rate);
        rateChanges += 1;
      }
      if (s.connectionState !== 'correcting') {
        useSyncStore.setState({ connectionState: 'correcting' });
      }
    } else if (playbackEngine.getAudioReadyState() >= 2) {
      if (lastAppliedRate !== 1.0) {
        lastAppliedRate = 1.0;
        playbackEngine.setPlaybackRate(1.0);
      }
      unintendedSeeks += 1;
      withSuppressedSyncBroadcast(() => p.seek(Math.max(0, expectedMs) / 1000));
      useSyncStore.setState({ connectionState: 'correcting' });
    }

    if (playbackEngine.getStatus() === 'paused' && playbackEngine.getAudioReadyState() >= 2 && authState.status === 'playing') {
      withSuppressedSyncBroadcast(() => {
        void playbackEngine.play();
      });
    }

    useSyncStore.setState((prev) => ({
      diagnostics: {
        ...prev.diagnostics,
        driftMs: action.driftMs,
        playbackRate: playbackEngine.getPlaybackRate(),
        clockLocked: clockSync.isLocked(),
        playbackRevision: authState.playbackRevision,
        queueRevision: authState.queueRevision,
      },
    }));

    if (typeof localStorage !== 'undefined' && localStorage.getItem('nocturne_qa') === '1') {
      console.log('[ECLUNE_SYNC_TELEMETRY] ' + JSON.stringify({
        device_id: 'windows',
        role: s.role,
        room_id: s.sessionId,
        song_id: authState.trackId,
        event_type: 'progress',
        local_monotonic_ns: Math.round(getClientMonotonicMs() * 1e6),
        device_wall_clock_ms: Date.now(),
        server_ts_ms: Math.round(clockSync.estimatedServerNowMs()),
        estimated_clock_offset_ms: clockSync.getOffsetMs(),
        network_type: 'airtel_wifi',
        playback_position_ms: Math.round(actualMs),
        expected_position_ms: Math.round(expectedMs),
        drift_ms: action.driftMs,
        playback_rate: playbackEngine.getPlaybackRate(),
        rtt_ms: clockSync.getRttMs(),
        corrective_seeks: unintendedSeeks,
        rate_changes: rateChanges,
      }));
    }
  }, 1000);
}

function scheduleStartPlayback(track: SyncTrackPayload, positionMs: number, scheduledStartServerTimeMs: number) {
  prepareGeneration += 1;
  clearScheduledStart();
  const s = useSyncStore.getState();
  const targetStart = scheduledStartServerTimeMs - s.latencyCalibrationMs;
  const waitMs = clockSync.msUntilServerTime(targetStart);

  authState.trackId = track.id;
  authState.status = 'playing';
  authState.referencePositionMs = positionMs;
  authState.anchorServerTimeMs = scheduledStartServerTimeMs;

  const execute = () => {
    const p = usePlayerStore.getState();
    const lateMs = Math.max(0, -clockSync.msUntilServerTime(targetStart));
    const targetSec = Math.max(0, (positionMs + lateMs) / 1000);
    // Idempotent: never interrupt/restart/seek if the same (or cross-provider resolved) track is already playing smoothly within ±150ms
    if (
      isCurrentAuthTrack(p.currentTrack?.id) &&
      playbackEngine.isPlaying() &&
      Math.abs(playbackEngine.getCurrentTime() - targetSec) <= 0.15
    ) {
      useSyncStore.setState({ connectionState: 'synchronized' });
      return;
    }
    withSuppressedSyncBroadcast(() => {
      if (!isCurrentAuthTrack(p.currentTrack?.id)) {
        void p.play(toPlayerTrack(track)).then(() => {
          if (targetSec > 0.15) playbackEngine.seekTo(targetSec);
        });
      } else {
        if (Math.abs(playbackEngine.getCurrentTime() - targetSec) > 0.15) {
          playbackEngine.seekTo(targetSec);
        }
        if (!playbackEngine.isPlaying()) {
          void playbackEngine.play();
        }
      }
    });
    driftController.reset();
    lastAppliedRate = 1.0;
    playbackEngine.setPlaybackRate(1.0);
    useSyncStore.setState({ connectionState: 'synchronized' });
  };

  if (waitMs <= 15) {
    execute();
  } else {
    scheduledStartTimer = setTimeout(execute, waitMs);
  }
}

function isMetadataOnlyTrack(track: { id?: string; provider?: string }): boolean {
  const p = (track.provider || '').toLowerCase();
  const id = (track.id || '').toLowerCase();
  return (
    p === 'tracks' ||
    p === 'itunes' ||
    p === 'apple' ||
    p === 'musicbrainz' ||
    p === 'lastfm' ||
    id.startsWith('tracks:') ||
    id.startsWith('itunes:')
  );
}

async function resolvePlayableEquivalent(requested: SyncTrackPayload): Promise<Track | null> {
  const candidate = toPlayerTrack(requested);
  if (!isMetadataOnlyTrack(requested)) {
    return candidate;
  }
  const search = await musicProviderManager.searchByCategory(`${requested.title} ${requested.artist}`, 'tracks');
  for (const t of search.tracks) {
    if (isMetadataOnlyTrack(t)) continue;
    const check = verifySameRecording(requested, {
      id: t.id,
      title: t.title,
      artist: t.artist,
      duration: t.duration,
      provider: t.provider,
    });
    if (check.matched) {
      return t;
    }
  }
  // Fallback: first non-metadata result matching title if duration slightly differs across providers
  const reqTitle = requested.title.trim().toLowerCase();
  const byTitle = search.tracks.find((t) => !isMetadataOnlyTrack(t) && t.title.trim().toLowerCase() === reqTitle);
  return byTitle ?? null;
}

async function resolveAndPrepareTrack(
  requested: SyncTrackPayload,
  prepareId: string,
  positionMs: number
) {
  // Deduplicate repeated PREPARE_TRACK for the exact same prepareId
  if (activePrepareId === prepareId) return;
  activePrepareId = prepareId;
  const gen = ++prepareGeneration;
  const s = useSyncStore.getState();
  useSyncStore.setState((prev) => ({
    connectionState: 'preparing',
    diagnostics: { ...prev.diagnostics, unavailableMessage: null },
  }));

  try {
    // Local QA fixture fast path (never crosses network as file URL)
    let resolvedTrack: Track | null = null;
    if (requested.id === 'nocturne-fixture-60s') {
      resolvedTrack = {
        id: 'nocturne-fixture-60s',
        title: 'Nocturne Fixture 60s',
        artist: 'Nocturne QA',
        artists: [{ id: 'nocturne-qa', name: 'Nocturne QA' }],
        album: { id: 'nocturne-fixtures', title: 'QA Fixtures', cover: '' },
        cover: '',
        duration: 60,
        isLocal: true,
        provider: 'local',
        streamUrl: 'file:///D:/Music/Eclune/tests/fixtures/fixture_440hz_60s.wav',
      };
    } else {
      resolvedTrack = await resolvePlayableEquivalent(requested);
    }

    if (gen !== prepareGeneration) return;

    if (!resolvedTrack) {
      s.sendSyncEvent({
        type: 'TRACK_UNAVAILABLE',
        prepareId,
        trackId: requested.id,
        reason: 'Equivalent authorized full recording unavailable on this device.',
      });
      useSyncStore.setState((prev) => ({
        connectionState: 'buffering',
        diagnostics: { ...prev.diagnostics, unavailableMessage: 'Equivalent authorized recording unavailable.' },
      }));
      return;
    }

    // Load & pause ready at target position BEFORE reporting TRACK_READY.
    // MUST run inside withSuppressedSyncBroadcastAsync so the global syncPlayInterceptor does not re-send PREPARE_TRACK!
    const p = usePlayerStore.getState();
    await withSuppressedSyncBroadcastAsync(async () => {
      if (p.currentTrack?.id !== resolvedTrack.id) {
        await p.play(resolvedTrack);
        if (gen === prepareGeneration) {
          playbackEngine.pause();
          if (positionMs > 0) playbackEngine.seekTo(positionMs / 1000);
        }
      } else if (positionMs > 0) {
        playbackEngine.seekTo(positionMs / 1000);
      }
    });

    if (gen !== prepareGeneration) return;

    authState.trackId = requested.id;
    authState.resolvedTrackId = resolvedTrack.id;

    s.sendSyncEvent({
      type: 'TRACK_READY',
      prepareId,
      trackId: requested.id,
      rttMs: clockSync.getRttMs(),
    });
  } catch {
    if (gen !== prepareGeneration) return;
    s.sendSyncEvent({
      type: 'TRACK_UNAVAILABLE',
      prepareId,
      trackId: requested.id,
      reason: 'Could not prepare recording on this device.',
    });
  }
}

function applyAuthoritativeSnapshot(snapshot: AuthoritativeRoomSnapshot, serverTimeMs?: number) {
  const nextTrackId = snapshot.currentTrack?.id ?? null;
  authState = {
    trackId: nextTrackId,
    resolvedTrackId: nextTrackId && nextTrackId === authState.trackId ? authState.resolvedTrackId : null,
    status: snapshot.playbackStatus,
    referencePositionMs: snapshot.referencePositionMs,
    anchorServerTimeMs: snapshot.scheduledStartServerTimeMs ?? snapshot.referenceServerTimeMs,
    playbackRevision: snapshot.playbackRevision,
    queueRevision: snapshot.queueRevision,
  };

  const mappedQueue = snapshot.queue.map(toPlayerTrack);
  withSuppressedSyncBroadcast(() => {
    usePlayerStore.getState().setQueue(mappedQueue, mappedQueue.length > 0 ? Math.max(0, Math.min(snapshot.currentIndex, mappedQueue.length - 1)) : 0);
  });

  const chatMessages = snapshot.chatMessages.map((m) => ({
    id: m.id,
    sender: m.sender,
    text: m.text,
    time: new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  }));

  const connectedParticipants = snapshot.participants.filter((p) => p.connected !== false);
  const receiptMonoMs = getClientMonotonicMs();

  useSyncStore.setState((prev) => ({
    sessionId: snapshot.roomId,
    sessionName: snapshot.roomName,
    sessionToken: snapshot.roomId,
    permissionMode: snapshot.permissionMode,
    participants: connectedParticipants,
    queueRequests: snapshot.queueRequests,
    chatMessages,
    role: prev.participantId && prev.participantId === snapshot.hostId ? 'host' : 'participant',
    diagnostics: {
      ...prev.diagnostics,
      playbackRevision: snapshot.playbackRevision,
      queueRevision: snapshot.queueRevision,
    },
  }));

  if (snapshot.currentTrack && snapshot.playbackStatus === 'playing') {
    const startRef = snapshot.scheduledStartServerTimeMs ?? snapshot.referenceServerTimeMs;
    const serverNowEst = clockSync.isLocked()
      ? clockSync.estimatedServerNowMs()
      : (serverTimeMs ?? startRef) + Math.max(0, getClientMonotonicMs() - receiptMonoMs);
    const maxDurMs = snapshot.currentTrack.duration > 0 ? snapshot.currentTrack.duration * 1000 : Number.MAX_SAFE_INTEGER;
    const elapsedMs = Math.max(0, serverNowEst - startRef);
    const targetPosMs = Math.min(maxDurMs, Math.max(0, snapshot.referencePositionMs + elapsedMs));

    useSyncStore.setState({ connectionState: 'synchronizing' });
    void (async () => {
      try {
        const requested = snapshot.currentTrack!;
        let resolvedTrack: Track | null = null;
        if (requested.id === 'nocturne-fixture-60s') {
          resolvedTrack = {
            id: 'nocturne-fixture-60s',
            title: 'Nocturne Fixture 60s',
            artist: 'Nocturne QA',
            artists: [{ id: 'nocturne-qa', name: 'Nocturne QA' }],
            album: { id: 'nocturne-fixtures', title: 'QA Fixtures', cover: '' },
            cover: '',
            duration: 60,
            isLocal: true,
            provider: 'local',
            streamUrl: 'file:///D:/Music/Eclune/tests/fixtures/fixture_440hz_60s.wav',
          };
        } else {
          resolvedTrack = await resolvePlayableEquivalent(requested);
        }
        if (authState.trackId !== requested.id || authState.status !== 'playing') return;
        const finalTrack = resolvedTrack ?? toPlayerTrack(requested);
        authState.resolvedTrackId = finalTrack.id;
        const targetSec = Math.max(0, (targetPosMs + Math.max(0, getClientMonotonicMs() - receiptMonoMs)) / 1000);
        await withSuppressedSyncBroadcastAsync(async () => {
          const p = usePlayerStore.getState();
          if (p.currentTrack?.id !== finalTrack.id) {
            await p.play(finalTrack);
          } else if (!playbackEngine.isPlaying()) {
            await playbackEngine.play();
          }
          if (targetSec > 0.15) playbackEngine.seekTo(targetSec);
        });
        driftController.reset();
        lastAppliedRate = 1.0;
        playbackEngine.setPlaybackRate(1.0);
        if (authState.trackId === requested.id && authState.status === 'playing') {
          useSyncStore.setState({ connectionState: 'synchronized' });
        }
      } catch {
        useSyncStore.setState({ connectionState: 'buffering' });
      }
    })();
  } else if (snapshot.currentTrack && snapshot.playbackStatus === 'paused') {
    withSuppressedSyncBroadcast(() => {
      const p = usePlayerStore.getState();
      if (p.currentTrack?.id !== snapshot.currentTrack!.id) {
        void p.play(toPlayerTrack(snapshot.currentTrack!)).then(() => {
          playbackEngine.pause();
          playbackEngine.seekTo(snapshot.referencePositionMs / 1000);
        });
      } else {
        playbackEngine.pause();
        playbackEngine.seekTo(snapshot.referencePositionMs / 1000);
      }
    });
    useSyncStore.setState({ connectionState: 'ready' });
  } else {
    useSyncStore.setState({ connectionState: 'ready' });
  }
}

function handleDesktopRemoteEvent(msg: SyncMessage) {
  if (msg.type === 'STATE_SNAPSHOT') {
    applyAuthoritativeSnapshot(msg.state, msg.serverTimeMs);
    return;
  }

  if (msg.type === 'PREPARE_TRACK') {
    authState.playbackRevision = msg.playbackRevision ?? authState.playbackRevision + 1;
    if (msg.queue) {
      authState.queueRevision = msg.queueRevision ?? authState.queueRevision + 1;
      withSuppressedSyncBroadcast(() => {
        usePlayerStore.getState().setQueue(msg.queue!.map(toPlayerTrack), msg.currentIndex ?? 0);
      });
    }
    void resolveAndPrepareTrack(msg.track, msg.prepareId || `prep-${Date.now()}`, msg.positionMs ?? 0);
    return;
  }

  if (msg.type === 'SYNC_PLAY_SCHEDULED') {
    if (msg.playbackRevision <= lastAppliedPlaybackRevision) return;
    const wasIdleOrPaused = authState.status !== 'playing';
    lastAppliedPlaybackRevision = msg.playbackRevision;
    authState.playbackRevision = msg.playbackRevision;
    if (wasIdleOrPaused && activeSocket) {
      scheduleAdaptivePing(activeSocket, true);
    }
    scheduleStartPlayback(msg.track, msg.positionMs, msg.scheduledStartServerTimeMs);
    return;
  }

  if (msg.type === 'QUEUE_UPDATED') {
    if (msg.queueRevision < authState.queueRevision) return;
    authState.queueRevision = msg.queueRevision;
    withSuppressedSyncBroadcast(() => {
      usePlayerStore.getState().setQueue(msg.queue.map(toPlayerTrack), msg.currentIndex);
    });
    return;
  }

  if (msg.type === 'QUEUE_REQUEST_CREATED') {
    useSyncStore.setState({ queueRequests: msg.queueRequests });
    return;
  }

  if (msg.type === 'SYNC_PLAY' && msg.track) {
    // Legacy LAN SYNC_PLAY
    const p = usePlayerStore.getState();
    const track = toPlayerTrack(msg.track);
    p.setQueue([track], 0);
    void p.play(track).then(() => {
      const hostNow = getClientMonotonicMs() + useSyncStore.getState().offsetMs;
      const elapsed = msg.effectiveSessionTimeMs && msg.effectiveSessionTimeMs > 0
        ? Math.max(0, hostNow - msg.effectiveSessionTimeMs)
        : 0;
      const targetSec = ((msg.positionMs ?? 0) + elapsed) / 1000;
      if (targetSec > 0.15) {
        withSuppressedSyncBroadcast(() => p.seek(targetSec));
      }
    });
  } else if (msg.type === 'SYNC_PAUSE') {
    clearScheduledStart();
    if (msg.playbackRevision !== undefined) {
      if (msg.playbackRevision <= authState.playbackRevision) return;
      authState.playbackRevision = msg.playbackRevision;
    }
    authState.status = 'paused';
    authState.referencePositionMs = msg.positionMs ?? authState.referencePositionMs;
    playbackEngine.setPlaybackRate(1.0);
    withSuppressedSyncBroadcast(() => {
      usePlayerStore.getState().pause();
      if (msg.positionMs !== undefined) playbackEngine.seekTo(msg.positionMs / 1000);
    });
  } else if (msg.type === 'SYNC_SEEK') {
    if (msg.playbackRevision !== undefined) {
      if (msg.playbackRevision < authState.playbackRevision) return;
      authState.playbackRevision = msg.playbackRevision;
    }
    authState.referencePositionMs = msg.positionMs;
    if (msg.isPlaying && msg.scheduledStartServerTimeMs) {
      const track = usePlayerStore.getState().currentTrack;
      if (track) {
        scheduleStartPlayback(toSyncTrackPayload(track), msg.positionMs, msg.scheduledStartServerTimeMs);
        return;
      }
    }
    withSuppressedSyncBroadcast(() => usePlayerStore.getState().seek(msg.positionMs / 1000));
  } else if (msg.type === 'SYNC_HEARTBEAT') {
    if (useSyncStore.getState().transportMode === 'lan' && useSyncStore.getState().role === 'participant' && msg.isPlaying) {
      const p = usePlayerStore.getState();
      if (p.currentTrack?.id === msg.trackId && p.isPlaying) {
        const expectedMs = msg.positionMs + Math.max(0, getClientMonotonicMs() + useSyncStore.getState().offsetMs - (msg.sessionTimeMs ?? 0));
        const driftMs = p.currentTime * 1000 - expectedMs;
        if (Math.abs(driftMs) > 60) {
          withSuppressedSyncBroadcast(() => p.seek(expectedMs / 1000));
        }
      }
    }
  } else if (msg.type === 'PERMISSION_MODE') {
    useSyncStore.setState({ permissionMode: msg.mode });
  } else if (msg.type === 'QUEUE_SYNC') {
    const p = usePlayerStore.getState();
    withSuppressedSyncBroadcast(() => p.setQueue(msg.queue.map(toPlayerTrack), msg.currentIndex));
  } else if (msg.type === 'CHAT_MESSAGE') {
    const payload = msg.message ?? {
      id: msg.id || `${Date.now()}`,
      sender: msg.sender || 'Listener',
      text: msg.text || '',
      timestamp: msg.timestamp || Date.now(),
    };
    if (!payload.text) return;
    useSyncStore.setState((s) => {
      if (s.chatMessages.some((m) => m.id === payload.id)) return s;
      const time = new Date(payload.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return { chatMessages: [...s.chatMessages, { id: payload.id, sender: payload.sender, text: payload.text, time }] };
    });
  }
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  isModalOpen: false,
  transportMode: 'worldwide',
  syncServerUrl: loadSyncServerUrl(),
  connectionState: 'disconnected',
  role: null,
  participantId: null,
  sessionId: null,
  sessionName: 'Eclune Session',
  sessionToken: '',
  hostAddress: '',
  permissionMode: 'host-only',
  participants: [],
  queueRequests: [],
  chatMessages: [],
  offsetMs: 0,
  rttMs: 0,
  latencyCalibrationMs: loadCalibration(),
  errorMessage: null,
  resyncStatus: 'idle',
  resyncMessage: null,
  diagnostics: {
    transport: 'worldwide',
    serverUrl: loadSyncServerUrl(),
    clockLocked: false,
    driftMs: 0,
    playbackRate: 1,
    playbackRevision: 0,
    queueRevision: 0,
    reconnectAttempts: 0,
    unavailableMessage: null,
  },

  openModal: () => set({ isModalOpen: true }),
  closeModal: () => set({ isModalOpen: false }),
  setSessionName: (sessionName) => set({ sessionName }),
  setHostAddress: (hostAddress) => set({ hostAddress }),
  setSessionToken: (sessionToken) => set({ sessionToken }),
  setTransportMode: (transportMode) => set((s) => ({ transportMode, diagnostics: { ...s.diagnostics, transport: transportMode } })),
  setSyncServerUrl: (url) => {
    const clean = url.trim().replace(/\/+$/, '') || DEFAULT_SYNC_SERVER_URL;
    try {
      localStorage.setItem(SYNC_SERVER_URL_STORAGE_KEY, clean);
    } catch {
      // ignore
    }
    set((s) => ({ syncServerUrl: clean, diagnostics: { ...s.diagnostics, serverUrl: clean } }));
  },
  setPermissionMode: (permissionMode) => {
    set({ permissionMode });
    get().sendSyncEvent({ type: 'PERMISSION_MODE', mode: permissionMode });
  },

  setLatencyCalibrationMs: (ms) => {
    const clamped = Math.max(-250, Math.min(250, Math.round(ms)));
    try {
      localStorage.setItem(CALIBRATION_KEY, String(clamped));
    } catch {
      // ignore
    }
    set({ latencyCalibrationMs: clamped });
  },

  resyncNow: async () => {
    const state = get();
    if (state.connectionState === 'disconnected') return;
    const now = Date.now();
    if (state.resyncStatus === 'resyncing' || state.resyncStatus === 'calibrating' || state.resyncStatus === 'correcting') return;
    if (now - lastResyncTimestampMs < 2500) return;
    lastResyncTimestampMs = now;
    const runId = ++resyncRunId;
    const isStale = () => runId !== resyncRunId || get().connectionState === 'disconnected';

    set({ resyncStatus: 'resyncing', resyncMessage: 'Resyncing...' });
    try {
      // 1. Refresh authoritative room state & clear obsolete drift samples
      driftController.reset();
      if (state.transportMode === 'worldwide' && activeSocket?.readyState === WebSocket.OPEN) {
        activeSocket.send(JSON.stringify({ type: 'REQUEST_STATE' }));
        // 2. Perform fresh low-latency clock sync burst (4 pings)
        set({ resyncStatus: 'calibrating', resyncMessage: 'Calibrating clock...' });
        for (let i = 0; i < 4; i++) {
          if (isStale() || activeSocket?.readyState !== WebSocket.OPEN) break;
          activeSocket.send(JSON.stringify(clockSync.nextPing()));
          await new Promise((r) => setTimeout(r, 180));
        }
        await new Promise((r) => setTimeout(r, 250));
      } else if (state.transportMode === 'lan' && activeSocket?.readyState === WebSocket.OPEN) {
        set({ resyncStatus: 'calibrating', resyncMessage: 'Calibrating clock...' });
        for (let i = 0; i < 3; i++) {
          if (isStale() || activeSocket?.readyState !== WebSocket.OPEN) break;
          activeSocket.send(JSON.stringify({ type: 'PING', t0: getClientMonotonicMs(), seq: ++pingSeq }));
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      if (isStale()) return;

      // 3. Local-only playback alignment (never broadcasts seek/pause/play to other devices)
      if (authState.status === 'playing' && authState.trackId) {
        const p = usePlayerStore.getState();
        if (isCurrentAuthTrack(p.currentTrack?.id) && !playbackEngine.isPreparingOrBuffering()) {
          const actualMs = playbackEngine.getCurrentTime() * 1000;
          const expectedMs = expectedAuthPositionMs() + get().latencyCalibrationMs;
          const diffMs = actualMs - expectedMs;
          const abs = Math.abs(diffMs);
          if (abs > 60) {
            set({ resyncStatus: 'correcting', resyncMessage: 'Correcting playback...' });
            withSuppressedSyncBroadcast(() => {
              if (abs > 350) {
                playbackEngine.setPlaybackRate(1.0);
                lastAppliedRate = 1.0;
                playbackEngine.seekTo(Math.max(0, expectedMs) / 1000);
              } else {
                const mag = Math.min(0.025, Math.max(0.01, (abs / 1000) * 0.08));
                const rate = diffMs > 0 ? 1 - mag : 1 + mag;
                playbackEngine.setPlaybackRate(Math.round(rate * 1000) / 1000);
                lastAppliedRate = rate;
              }
            });
            await new Promise((r) => setTimeout(r, 300));
            if (isStale()) return;
          } else {
            playbackEngine.setPlaybackRate(1.0);
            lastAppliedRate = 1.0;
          }
        }
      }

      if (isStale()) return;
      set({
        resyncStatus: 'synchronized',
        resyncMessage: 'Synchronized',
        connectionState: authState.status === 'playing' ? 'synchronized' : get().connectionState,
      });
      setTimeout(() => {
        if (runId === resyncRunId && get().resyncStatus === 'synchronized') {
          set({ resyncStatus: 'idle', resyncMessage: null });
        }
      }, 2500);
    } catch {
      if (!isStale()) {
        set({ resyncStatus: 'error', resyncMessage: 'Unable to resync — Retry' });
      }
    }
  },

  createSession: (name, displayName) => {
    if (get().transportMode === 'worldwide') {
      void get().createWorldwideSession(name, displayName);
      return;
    }
    // Preserved LAN hosting flow
    stopNetworking();
    const sessionId = Math.random().toString(36).slice(2, 8).toUpperCase();
    const token = sessionId;
    const sessionName = (name ?? get().sessionName).trim() || 'Eclune Session';

    const api = (window as unknown as { electronAPI?: { startSyncHost?: (o: unknown) => Promise<{ ip: string; port: number }> } }).electronAPI;
    api?.startSyncHost?.({
      code: token,
      name: sessionName,
      isPrivate: false,
      permissionMode: get().permissionMode,
    });
    heartbeatTimer = setInterval(() => {
      const s = get();
      const p = usePlayerStore.getState();
      if (s.transportMode === 'lan' && s.role === 'host' && s.connectionState !== 'disconnected' && p.isPlaying && p.currentTrack) {
        s.sendSyncEvent({
          type: 'SYNC_HEARTBEAT',
          trackId: p.currentTrack.id,
          positionMs: Math.round(p.currentTime * 1000),
          sessionTimeMs: getClientMonotonicMs(),
          isPlaying: true,
          revision: Date.now(),
        });
      }
    }, 2000);

    set({
      transportMode: 'lan',
      connectionState: 'ready',
      role: 'host',
      participantId: 'local-host',
      sessionId,
      sessionName,
      sessionToken: token,
      hostAddress: 'ws://localhost:47821',
      errorMessage: null,
      offsetMs: 0,
      rttMs: 0,
      participants: [
        {
          id: 'local-host',
          name: displayName || 'This Windows PC',
          platform: 'windows',
          role: 'host',
          rttMs: 0,
          offsetMs: 0,
          ready: true,
          joinedAt: Date.now(),
        },
      ],
    });
  },

  createWorldwideSession: async (name, displayName) => {
    stopNetworking();
    intentionalLeave = false;
    const sessionName = (name ?? get().sessionName).trim() || 'Eclune Session';
    const baseUrl = get().syncServerUrl.trim().replace(/\/+$/, '');
    set({ connectionState: 'connecting', transportMode: 'worldwide', errorMessage: null });

    try {
      const res = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomName: sessionName, permissionMode: get().permissionMode }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(errBody.error || `Sync server returned HTTP ${res.status}`);
      }
      const data = await res.json() as { code: string; hostToken: string; wsUrl: string };
      saveRoomToken(data.code, data.hostToken);
      await get().joinWorldwideSession(data.code, displayName || 'Windows Host');
    } catch (err) {
      set({
        connectionState: 'disconnected',
        errorMessage: err instanceof Error ? err.message : 'Failed to reach Eclune Sync server.',
      });
    }
  },

  joinWorldwideSession: async (code, displayName = 'Windows Participant') => {
    stopNetworking(false);
    intentionalLeave = false;
    const cleanCode = code.trim().toUpperCase();
    const baseUrl = get().syncServerUrl.trim().replace(/\/+$/, '');
    const wsUrl = buildWsUrlFromHttp(baseUrl, cleanCode);
    lastJoinParams = { mode: 'worldwide', code: cleanCode, displayName };

    set((s) => ({
      transportMode: 'worldwide',
      connectionState: reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
      sessionId: cleanCode,
      sessionToken: cleanCode,
      hostAddress: wsUrl,
      errorMessage: null,
      diagnostics: { ...s.diagnostics, transport: 'worldwide', serverUrl: baseUrl, reconnectAttempts },
    }));

    playbackEngine.setExternalTrackEndHandler((endedTrack) => {
      const st = get();
      if (st.transportMode === 'worldwide' && st.connectionState !== 'disconnected' && endedTrack) {
        st.sendSyncEvent({
          type: 'TRACK_ENDED',
          trackId: endedTrack.id,
          playbackRevision: authState.playbackRevision,
        });
        return true;
      }
      return false;
    });

    try {
      const ws = new WebSocket(wsUrl);
      activeSocket = ws;

      ws.onopen = () => {
        reconnectAttempts = 0;
        set({ connectionState: 'synchronizing' });
        const savedToken = loadRoomToken(cleanCode);
        const hello: SyncMessage = {
          type: 'HELLO',
          roomCode: cleanCode,
          sessionToken: savedToken,
          participant: {
            name: displayName,
            platform: 'windows',
            role: 'participant',
          },
        };
        ws.send(JSON.stringify(hello));

        // Initial burst of 4 NTP samples for fast accurate clock lock
        for (let i = 0; i < 4; i++) {
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify(clockSync.nextPing()));
            }
          }, i * 180);
        }

        // Adaptive recalibration: 25s while actively playing, 50s while paused/idle; immediate on resume
        scheduleAdaptivePing(ws, false);
        startWorldwideDriftLoop();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as SyncMessage;
          if (msg.type === 'WELCOME' && msg.state) {
            if (msg.sessionToken) saveRoomToken(cleanCode, msg.sessionToken);
            set({
              participantId: msg.participantId || null,
              role: msg.role || 'participant',
              errorMessage: null,
            });
            applyAuthoritativeSnapshot(msg.state, msg.serverTimeMs);
          } else if (msg.type === 'PARTICIPANTS') {
            const pid = get().participantId;
            const liveParticipants = (msg.participants || []).filter((p) => p.connected !== false);
            set({
              participants: liveParticipants,
              permissionMode: msg.permissionMode,
              role: pid && pid === msg.hostId ? 'host' : 'participant',
            });
          } else if (msg.type === 'PONG' && msg.t0Mono !== undefined && msg.t1Server !== undefined && msg.t2Server !== undefined) {
            const updated = clockSync.recordPong(msg.t0Mono, msg.t1Server, msg.t2Server);
            set((s) => ({
              offsetMs: updated.offsetMs,
              rttMs: updated.rttMs,
              diagnostics: { ...s.diagnostics, clockLocked: updated.locked },
            }));
            if (ws.readyState === WebSocket.OPEN && updated.locked) {
              ws.send(JSON.stringify({
                type: 'PARTICIPANT_TELEMETRY',
                rttMs: updated.rttMs,
                offsetMs: updated.offsetMs,
              }));
            }
          } else if (msg.type === 'ERROR') {
            set({ errorMessage: msg.message });
          } else {
            handleDesktopRemoteEvent(msg);
          }
        } catch {
          // ignore malformed packet
        }
      };

      ws.onerror = () => {
        if (!intentionalLeave && get().connectionState !== 'reconnecting') {
          set({ errorMessage: 'Connection interrupted. Retrying...' });
        }
      };

      ws.onclose = (ev) => {
        if (intentionalLeave || ev.code === 1008) {
          stopNetworking(true);
          set({
            connectionState: 'disconnected',
            errorMessage: ev.code === 1008 ? 'Room expired or not found.' : get().errorMessage,
          });
          return;
        }
        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS && lastJoinParams?.mode === 'worldwide') {
          reconnectAttempts += 1;
          const delayMs = Math.min(15_000, 500 * 2 ** (reconnectAttempts - 1));
          set((s) => ({
            connectionState: 'reconnecting',
            diagnostics: { ...s.diagnostics, reconnectAttempts },
          }));
          reconnectTimer = setTimeout(() => {
            if (!intentionalLeave && lastJoinParams) {
              void get().joinWorldwideSession(lastJoinParams.code, lastJoinParams.displayName);
            }
          }, delayMs);
        } else {
          stopNetworking(true);
          set({ connectionState: 'disconnected', errorMessage: 'Could not reconnect to Sync room.' });
        }
      };
    } catch (err) {
      set({
        connectionState: 'disconnected',
        errorMessage: err instanceof Error ? err.message : 'Failed to connect to Eclune Sync server.',
      });
    }
  },

  joinSession: (address, token, displayName = 'Windows Participant') => {
    stopNetworking();
    const cleanAddr = address.trim();
    if (!cleanAddr) {
      set({ errorMessage: 'Enter a valid host address (e.g. ws://192.168.1.10:47821).' });
      return;
    }

    const wsUrl = cleanAddr.startsWith('ws://') || cleanAddr.startsWith('wss://')
      ? cleanAddr
      : `ws://${cleanAddr}`;

    set({
      transportMode: 'lan',
      connectionState: 'connecting',
      role: 'participant',
      hostAddress: wsUrl,
      sessionToken: token.trim(),
      errorMessage: null,
    });

    try {
      const ws = new WebSocket(wsUrl);
      activeSocket = ws;

      ws.onopen = () => {
        set({ connectionState: 'synchronizing' });
        const hello: SyncMessage = {
          type: 'HELLO',
          token: token.trim(),
          participant: {
            id: `win-${Math.random().toString(36).slice(2, 8)}`,
            name: displayName,
            platform: 'windows',
            role: 'participant',
          },
        };
        ws.send(JSON.stringify(hello));

        pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const ping: SyncMessage = { type: 'PING', t0: getClientMonotonicMs(), seq: ++pingSeq };
          ws.send(JSON.stringify(ping));
        }, 1500);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as SyncMessage;
          if (msg.type === 'WELCOME') {
            set({
              connectionState: 'synchronized',
              sessionId: msg.sessionId ?? null,
              sessionName: msg.sessionName ?? 'Eclune Session',
              permissionMode: msg.permissionMode ?? 'host-only',
              participants: msg.participants ?? [],
            });
          } else if (msg.type === 'PARTICIPANTS') {
            set({ participants: msg.participants, permissionMode: msg.permissionMode });
          } else if (msg.type === 'PONG' && msg.t0 !== undefined && msg.t1 !== undefined && msg.t2 !== undefined) {
            const t3 = getClientMonotonicMs();
            const rttMs = Math.max(0, t3 - msg.t0 - (msg.t2 - msg.t1));
            const offsetMs = (msg.t1 - msg.t0 + (msg.t2 - t3)) / 2;
            legacyClockSamples = [...legacyClockSamples.slice(-11), { rttMs, offsetMs }];
            const filtered = filterClockSamples(legacyClockSamples);
            set({ offsetMs: filtered.offsetMs, rttMs: filtered.rttMs });
          } else if (msg.type === 'ERROR') {
            set({ errorMessage: msg.message });
          } else {
            handleDesktopRemoteEvent(msg);
          }
        } catch {
          // ignore malformed packet
        }
      };

      ws.onerror = () => {
        set({
          connectionState: 'disconnected',
          errorMessage: 'Could not connect to host. Verify the address and local network.',
        });
      };

      ws.onclose = () => {
        if (get().connectionState !== 'disconnected') {
          set({ connectionState: 'disconnected' });
        }
      };
    } catch (err) {
      set({
        connectionState: 'disconnected',
        errorMessage: err instanceof Error ? err.message : 'Failed to open WebSocket.',
      });
    }
  },

  leaveSession: () => {
    const ws = activeSocket;
    if (get().transportMode === 'worldwide' && ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'LEAVE' }));
      } catch {
        // ignore send errors during teardown
      }
    }
    stopNetworking(true);
    lastJoinParams = null;
    const api = (window as unknown as { electronAPI?: { stopSyncHost?: () => Promise<void> } }).electronAPI;
    api?.stopSyncHost?.();
    set({
      connectionState: 'disconnected',
      role: null,
      participantId: null,
      sessionId: null,
      participants: [],
      queueRequests: [],
      chatMessages: [],
      offsetMs: 0,
      rttMs: 0,
      errorMessage: null,
    });
  },

  sendSyncEvent: (msg) => {
    const s = get();
    if (s.transportMode === 'worldwide') {
      if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
        activeSocket.send(JSON.stringify(msg));
      }
      return;
    }
    if (s.role === 'host') {
      const api = (window as unknown as { electronAPI?: { broadcastSyncEvent?: (j: string) => Promise<void> } }).electronAPI;
      api?.broadcastSyncEvent?.(JSON.stringify(msg));
    } else if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
      activeSocket.send(JSON.stringify(msg));
    }
  },

  sendTrackForRoom: (track, positionMs = 0, queueOverride, indexOverride) => {
    const s = get();
    const payload = toSyncTrackPayload(track);
    if (s.transportMode === 'worldwide') {
      const baseQueue = queueOverride ?? usePlayerStore.getState().queue;
      const withTrack = baseQueue.some((q) => q.id === track.id) ? baseQueue : [track, ...baseQueue];
      const rawIdx = Math.max(0, withTrack.findIndex((q) => q.id === track.id));
      // Center 200-track window around the selected track without mutating the user's personal playlist
      const windowStart = withTrack.length > 200 ? Math.max(0, Math.min(withTrack.length - 200, rawIdx - 50)) : 0;
      const queue = withTrack.slice(windowStart, windowStart + 200).map(toSyncTrackPayload);
      const currentIndex =
        indexOverride !== undefined && indexOverride >= windowStart && indexOverride < windowStart + queue.length
          ? indexOverride - windowStart
          : Math.max(0, queue.findIndex((q) => q.id === payload.id));
      if (s.role !== 'host' && s.permissionMode === 'host-only') {
        set({ errorMessage: 'Host Only mode: only the host can change the playing track.' });
        return;
      }
      if (s.role !== 'host' && s.permissionMode === 'queue-requests') {
        s.requestTrackForRoom(track);
        set({ errorMessage: 'Sent as a queue request for host approval.' });
        return;
      }
      // Unified path: ONLY send PREPARE_TRACK to authoritative server; server broadcasts to all including initiator.
      s.sendSyncEvent({
        type: 'PREPARE_TRACK',
        track: payload,
        positionMs,
        autoplay: true,
        queue,
        currentIndex,
      });
    } else {
      usePlayerStore.getState().setQueue([track, ...usePlayerStore.getState().queue], 0);
      void usePlayerStore.getState().play(track);
      s.sendSyncEvent({
        type: 'SYNC_PLAY',
        track: payload,
        positionMs,
        effectiveSessionTimeMs: getClientMonotonicMs(),
        revision: Date.now(),
      });
    }
  },

  addTrackToRoomQueue: (track) => {
    const s = get();
    if (s.transportMode === 'worldwide') {
      s.sendSyncEvent({ type: 'QUEUE_ADD', track: toSyncTrackPayload(track) });
    } else {
      const p = usePlayerStore.getState();
      const next = [...p.queue, track];
      p.setQueue(next, Math.max(0, p.queueIndex));
      s.sendSyncEvent({ type: 'QUEUE_SYNC', queue: next.map(toSyncTrackPayload), currentIndex: Math.max(0, p.queueIndex) });
    }
  },

  playNextInRoomQueue: (track) => {
    const s = get();
    if (s.transportMode === 'worldwide') {
      s.sendSyncEvent({ type: 'QUEUE_PLAY_NEXT', track: toSyncTrackPayload(track) });
    } else {
      const p = usePlayerStore.getState();
      const next = [...p.queue];
      next.splice(Math.max(0, p.queueIndex + 1), 0, track);
      p.setQueue(next, Math.max(0, p.queueIndex));
      s.sendSyncEvent({ type: 'QUEUE_SYNC', queue: next.map(toSyncTrackPayload), currentIndex: Math.max(0, p.queueIndex) });
    }
  },

  removeFromRoomQueue: (index, queueEntryId) => {
    const s = get();
    if (s.transportMode === 'worldwide') {
      s.sendSyncEvent({ type: 'QUEUE_REMOVE', index, queueEntryId });
    } else {
      const p = usePlayerStore.getState();
      const next = p.queue.filter((_, i) => i !== index);
      const nextIdx = next.length === 0 ? -1 : Math.min(p.queueIndex, next.length - 1);
      p.setQueue(next, Math.max(0, nextIdx));
      s.sendSyncEvent({ type: 'QUEUE_SYNC', queue: next.map(toSyncTrackPayload), currentIndex: Math.max(0, nextIdx) });
    }
  },

  reorderRoomQueue: (fromIndex, toIndex) => {
    if (fromIndex === toIndex) return;
    const s = get();
    if (s.transportMode === 'worldwide') {
      s.sendSyncEvent({ type: 'QUEUE_REORDER', fromIndex, toIndex });
    } else {
      const p = usePlayerStore.getState();
      const next = [...p.queue];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return;
      next.splice(toIndex, 0, moved);
      p.setQueue(next, Math.max(0, p.queueIndex));
      s.sendSyncEvent({ type: 'QUEUE_SYNC', queue: next.map(toSyncTrackPayload), currentIndex: Math.max(0, p.queueIndex) });
    }
  },

  clearRoomQueue: () => {
    const s = get();
    if (s.transportMode === 'worldwide') {
      s.sendSyncEvent({ type: 'QUEUE_CLEAR' });
    } else {
      const p = usePlayerStore.getState();
      const current = p.currentTrack ? [p.currentTrack] : [];
      p.setQueue(current, 0);
      s.sendSyncEvent({ type: 'QUEUE_SYNC', queue: current.map(toSyncTrackPayload), currentIndex: 0 });
    }
  },

  requestTrackForRoom: (track) => {
    get().sendSyncEvent({ type: 'QUEUE_REQUEST', track: toSyncTrackPayload(track) });
  },

  resolveQueueRequest: (requestId, approve) => {
    get().sendSyncEvent({ type: 'QUEUE_REQUEST_RESOLVE', requestId, approve });
  },

  sendChatMessage: (sender, text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const timestamp = Date.now();
    const id = `${timestamp}-${Math.random().toString(36).slice(2, 7)}`;
    if (get().transportMode === 'worldwide') {
      get().sendSyncEvent({ type: 'CHAT_MESSAGE', id, text: trimmed });
      return;
    }
    const time = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    set((s) => ({ chatMessages: [...s.chatMessages, { id, sender, text: trimmed, time }] }));
    get().sendSyncEvent({ type: 'CHAT_MESSAGE', id, sender, text: trimmed, timestamp });
  },
}));

if (typeof window !== 'undefined') {
  registerSyncTransportSender((msg) => {
    const state = useSyncStore.getState();
    if (state.connectionState !== 'disconnected') {
      state.sendSyncEvent(msg as unknown as SyncMessage);
    }
  });
  registerSyncPlayInterceptor((track) => {
    const state = useSyncStore.getState();
    if (state.transportMode === 'worldwide' && state.connectionState !== 'disconnected') {
      state.sendTrackForRoom(track, 0);
      return true;
    }
    return false;
  });
  const api = (window as unknown as {
    electronAPI?: {
      onSyncParticipantsUpdated?: (cb: (p: SyncParticipant[]) => void) => () => void;
      onSyncRemoteEvent?: (cb: (j: string) => void) => () => void;
    };
  }).electronAPI;
  api?.onSyncParticipantsUpdated?.((list) => {
    if (Array.isArray(list) && useSyncStore.getState().transportMode === 'lan') {
      useSyncStore.setState({
        participants: list,
        connectionState: list.length > 1 ? 'synchronized' : 'ready',
      });
    }
  });
  api?.onSyncRemoteEvent?.((jsonStr) => {
    if (useSyncStore.getState().transportMode !== 'lan') return;
    try {
      handleDesktopRemoteEvent(JSON.parse(jsonStr) as SyncMessage);
    } catch {
      // ignore
    }
  });
}
