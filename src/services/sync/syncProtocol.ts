export type SyncRole = 'host' | 'participant';
export type SyncPermissionMode = 'host-only' | 'collaborative' | 'queue-requests';
export type SyncConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'synchronizing'
  | 'buffering'
  | 'ready'
  | 'synchronized'
  | 'correcting'
  | 'reconnecting';

export interface SyncParticipant {
  id: string;
  name: string;
  platform: 'windows' | 'android';
  role: SyncRole;
  rttMs: number;
  offsetMs: number;
  ready: boolean;
  joinedAt: number;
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
}

export type SyncMessage =
  | { type: 'HELLO'; participant: Omit<SyncParticipant, 'rttMs' | 'offsetMs' | 'ready' | 'joinedAt'>; token: string }
  | { type: 'WELCOME'; sessionId: string; sessionName: string; hostId: string; permissionMode: SyncPermissionMode; participants: SyncParticipant[]; revision: number }
  | { type: 'PARTICIPANTS'; participants: SyncParticipant[]; hostId: string; permissionMode: SyncPermissionMode }
  | { type: 'PING'; t0: number; seq: number }
  | { type: 'PONG'; t0: number; t1: number; t2: number; seq: number }
  | { type: 'SYNC_LOAD'; track: SyncTrackPayload; revision: number }
  | { type: 'SYNC_READY'; participantId: string; revision: number }
  | { type: 'SYNC_PLAY'; track: SyncTrackPayload; positionMs: number; effectiveSessionTimeMs: number; revision: number }
  | { type: 'SYNC_PAUSE'; positionMs: number; effectiveSessionTimeMs: number; revision: number }
  | { type: 'SYNC_SEEK'; positionMs: number; effectiveSessionTimeMs: number; revision: number }
  | { type: 'SYNC_HEARTBEAT'; trackId: string | null; positionMs: number; sessionTimeMs: number; isPlaying: boolean; revision: number }
  | { type: 'SYNC_TRANSFER_HOST'; newHostId: string; revision: number }
  | { type: 'QUEUE_SYNC'; queue: SyncTrackPayload[]; currentIndex: number; revision: number }
  | { type: 'QUEUE_REQUEST'; requestId: string; senderId: string; senderName: string; track: SyncTrackPayload }
  | { type: 'CHAT_MESSAGE'; id: string; sender: string; text: string; timestamp: number }
  | { type: 'PERMISSION_MODE'; mode: SyncPermissionMode }
  | { type: 'ERROR'; message: string };

export interface ClockSample {
  rttMs: number;
  offsetMs: number;
}

/**
 * Compute filtered clock offset & RTT from NTP 4-timestamp samples.
 * Rejects high-RTT outliers (> 2.2x median) and averages remaining samples.
 */
export function filterClockSamples(samples: ClockSample[]): { offsetMs: number; rttMs: number } {
  if (samples.length === 0) return { offsetMs: 0, rttMs: 0 };
  const sortedByRtt = [...samples].sort((a, b) => a.rttMs - b.rttMs);
  const medianRtt = sortedByRtt[Math.floor(sortedByRtt.length / 2)].rttMs;
  const threshold = Math.max(25, medianRtt * 2.2);
  const valid = sortedByRtt.filter((s) => s.rttMs <= threshold);
  const pool = valid.length > 0 ? valid : sortedByRtt.slice(0, 1);

  const avgOffset = pool.reduce((acc, s) => acc + s.offsetMs, 0) / pool.length;
  const avgRtt = pool.reduce((acc, s) => acc + s.rttMs, 0) / pool.length;
  return { offsetMs: Math.round(avgOffset * 10) / 10, rttMs: Math.round(avgRtt * 10) / 10 };
}
