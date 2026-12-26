export type SyncRole = 'host' | 'participant';
export type SyncPermissionMode = 'host-only' | 'collaborative' | 'queue-requests';
export type SyncTransportMode = 'worldwide' | 'lan';
export type SyncConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'synchronizing'
  | 'preparing'
  | 'buffering'
  | 'ready'
  | 'synchronized'
  | 'correcting'
  | 'reconnecting';

export const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;

export interface SyncParticipant {
  id: string;
  name: string;
  platform: 'windows' | 'android';
  role: SyncRole;
  rttMs: number;
  offsetMs: number;
  ready: boolean;
  buffering?: boolean;
  unavailableReason?: string | null;
  connected?: boolean;
  joinedAt: number;
  lastSeenAt?: number;
}

export interface SyncTrackPayload {
  id: string;
  title: string;
  artist: string;
  album?: string;
  cover?: string;
  duration: number;
  provider?: string;
  providerId?: string;
  isrc?: string;
  versionTag?: string;
  queueEntryId?: string;
}

export interface SyncQueueRequestItem {
  requestId: string;
  senderId: string;
  senderName: string;
  track: SyncTrackPayload;
  createdAt?: number;
}

export interface AuthoritativeRoomSnapshot {
  roomId: string;
  roomName: string;
  hostId: string;
  permissionMode: SyncPermissionMode;
  createdAt: number;
  lastActivityAt: number;
  participants: SyncParticipant[];
  currentTrack: SyncTrackPayload | null;
  queue: SyncTrackPayload[];
  currentIndex: number;
  playbackStatus: 'idle' | 'preparing' | 'playing' | 'paused';
  referencePositionMs: number;
  referenceServerTimeMs: number;
  scheduledStartServerTimeMs: number | null;
  prepareId: string | null;
  prepareDeadlineServerTimeMs: number | null;
  playbackRevision: number;
  queueRevision: number;
  queueRequests: SyncQueueRequestItem[];
  chatMessages: Array<{ id: string; senderId?: string; sender: string; text: string; timestamp: number }>;
}

/**
 * Legacy LAN message union (preserved 100% for backward compatibility)
 * plus additive worldwide Durable Object protocol messages.
 */
export type SyncMessage =
  | {
      type: 'HELLO';
      participant: Omit<SyncParticipant, 'id' | 'rttMs' | 'offsetMs' | 'ready' | 'joinedAt'> & { id?: string };
      token?: string;
      sessionToken?: string;
      roomCode?: string;
    }
  | {
      type: 'WELCOME';
      // LAN fields
      sessionId?: string;
      sessionName?: string;
      hostId?: string;
      permissionMode?: SyncPermissionMode;
      participants?: SyncParticipant[];
      revision?: number;
      // Worldwide fields
      participantId?: string;
      sessionToken?: string;
      role?: SyncRole;
      serverTimeMs?: number;
      state?: AuthoritativeRoomSnapshot;
    }
  | { type: 'STATE_SNAPSHOT'; serverTimeMs: number; state: AuthoritativeRoomSnapshot }
  | { type: 'PARTICIPANTS'; participants: SyncParticipant[]; hostId: string; permissionMode: SyncPermissionMode; serverTimeMs?: number }
  | { type: 'PING'; t0?: number; t0Mono?: number; seq: number }
  | { type: 'PONG'; t0?: number; t1?: number; t2?: number; t0Mono?: number; t1Server?: number; t2Server?: number; seq: number }
  | { type: 'REQUEST_STATE' }
  | {
      type: 'PREPARE_TRACK';
      prepareId?: string;
      track: SyncTrackPayload;
      positionMs?: number;
      autoplay?: boolean;
      deadlineServerTimeMs?: number;
      playbackRevision?: number;
      queue?: SyncTrackPayload[];
      currentIndex?: number;
      queueRevision?: number;
      serverTimeMs?: number;
    }
  | { type: 'TRACK_READY'; prepareId: string; trackId: string; rttMs?: number }
  | { type: 'TRACK_UNAVAILABLE'; prepareId: string; trackId: string; reason?: string }
  | { type: 'SYNC_LOAD'; track: SyncTrackPayload; revision: number }
  | { type: 'SYNC_READY'; participantId: string; revision: number }
  | { type: 'SYNC_PLAY'; track?: SyncTrackPayload; positionMs?: number; effectiveSessionTimeMs?: number; revision?: number }
  | {
      type: 'SYNC_PLAY_SCHEDULED';
      track: SyncTrackPayload;
      positionMs: number;
      scheduledStartServerTimeMs: number;
      playbackRevision: number;
      prepareId: string | null;
      serverTimeMs: number;
    }
  | { type: 'SYNC_PAUSE'; positionMs?: number; effectiveSessionTimeMs?: number; serverTimeMs?: number; revision?: number; playbackRevision?: number }
  | {
      type: 'SYNC_SEEK';
      positionMs: number;
      effectiveSessionTimeMs?: number;
      isPlaying?: boolean;
      scheduledStartServerTimeMs?: number | null;
      serverTimeMs?: number;
      revision?: number;
      playbackRevision?: number;
    }
  | { type: 'SYNC_NEXT' }
  | { type: 'SYNC_PREVIOUS' }
  | { type: 'TRACK_ENDED'; trackId: string; playbackRevision: number }
  | {
      type: 'SYNC_HEARTBEAT';
      trackId: string | null;
      positionMs: number;
      sessionTimeMs?: number;
      serverTimeMs?: number;
      isPlaying?: boolean;
      playbackStatus?: 'idle' | 'preparing' | 'playing' | 'paused';
      scheduledStartServerTimeMs?: number | null;
      revision?: number;
      playbackRevision?: number;
    }
  | { type: 'SYNC_TRANSFER_HOST'; newHostId: string; revision?: number }
  | { type: 'QUEUE_SYNC'; queue: SyncTrackPayload[]; currentIndex: number; revision?: number }
  | { type: 'QUEUE_UPDATED'; queue: SyncTrackPayload[]; currentIndex: number; queueRevision: number; serverTimeMs: number }
  | { type: 'QUEUE_ADD'; track: SyncTrackPayload }
  | { type: 'QUEUE_PLAY_NEXT'; track: SyncTrackPayload }
  | { type: 'QUEUE_REMOVE'; index: number; queueEntryId?: string }
  | { type: 'QUEUE_REORDER'; fromIndex: number; toIndex: number }
  | { type: 'QUEUE_CLEAR' }
  | { type: 'QUEUE_REQUEST'; requestId?: string; senderId?: string; senderName?: string; track: SyncTrackPayload }
  | { type: 'QUEUE_REQUEST_CREATED'; request: SyncQueueRequestItem; queueRequests: SyncQueueRequestItem[] }
  | { type: 'QUEUE_REQUEST_RESOLVE'; requestId: string; approve: boolean }
  | {
      type: 'CHAT_MESSAGE';
      id?: string;
      sender?: string;
      text?: string;
      timestamp?: number;
      message?: { id: string; senderId?: string; sender: string; text: string; timestamp: number };
    }
  | { type: 'PERMISSION_MODE'; mode: SyncPermissionMode; serverTimeMs?: number }
  | { type: 'PARTICIPANT_TELEMETRY'; rttMs?: number; offsetMs?: number; buffering?: boolean; driftMs?: number }
  | { type: 'ERROR'; code?: string; message: string };

export interface ClockSample {
  rttMs: number;
  offsetMs: number;
}

/**
 * Compute filtered clock offset & RTT from NTP 4-timestamp samples.
 * Anchors on the lowest-RTT samples (tightest symmetry error bound +/- RTT/2)
 * and takes the median offset to reject asymmetric spikes.
 */
export function filterClockSamples(samples: ClockSample[]): { offsetMs: number; rttMs: number } {
  if (samples.length === 0) return { offsetMs: 0, rttMs: 0 };
  const sortedByRtt = [...samples].sort((a, b) => a.rttMs - b.rttMs);
  const minRtt = sortedByRtt[0].rttMs;
  const threshold = Math.max(minRtt + 25, minRtt * 1.25);
  const best = sortedByRtt.filter((s) => s.rttMs <= threshold);
  const pool = best.length > 0 ? best.slice(0, 5) : sortedByRtt.slice(0, 1);

  const offsets = pool.map((s) => s.offsetMs).sort((a, b) => a - b);
  const mid = Math.floor(offsets.length / 2);
  const medianOffset =
    offsets.length % 2 === 0 ? (offsets[mid - 1] + offsets[mid]) / 2 : offsets[mid];
  const avgRtt = pool.reduce((acc, s) => acc + s.rttMs, 0) / pool.length;
  return { offsetMs: Math.round(medianOffset * 10) / 10, rttMs: Math.round(avgRtt * 10) / 10 };
}
