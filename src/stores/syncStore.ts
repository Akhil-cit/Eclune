import { create } from 'zustand';
import { registerSyncTransportSender, usePlayerStore, withSuppressedSyncBroadcast } from './playerStore';
import {
  filterClockSamples,
  type ClockSample,
  type SyncConnectionState,
  type SyncMessage,
  type SyncParticipant,
  type SyncPermissionMode,
  type SyncRole,
} from '@/services/sync/syncProtocol';

const CALIBRATION_KEY = 'nocturne_sync_calibration_ms';

function loadCalibration(): number {
  try {
    const raw = localStorage.getItem(CALIBRATION_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? Math.max(-250, Math.min(250, parsed)) : 0;
  } catch {
    return 0;
  }
}

export interface SyncChatMessage {
  id: string;
  sender: string;
  text: string;
  time: string;
}

export interface SyncStoreState {
  isModalOpen: boolean;
  connectionState: SyncConnectionState;
  role: SyncRole | null;
  sessionId: string | null;
  sessionName: string;
  sessionToken: string;
  hostAddress: string;
  permissionMode: SyncPermissionMode;
  participants: SyncParticipant[];
  chatMessages: SyncChatMessage[];
  offsetMs: number;
  rttMs: number;
  latencyCalibrationMs: number;
  errorMessage: string | null;

  openModal: () => void;
  closeModal: () => void;
  setSessionName: (name: string) => void;
  setHostAddress: (addr: string) => void;
  setSessionToken: (token: string) => void;
  setPermissionMode: (mode: SyncPermissionMode) => void;
  setLatencyCalibrationMs: (ms: number) => void;
  createSession: (name?: string) => void;
  joinSession: (address: string, token: string) => void;
  leaveSession: () => void;
  sendSyncEvent: (msg: SyncMessage) => void;
  sendChatMessage: (sender: string, text: string) => void;
}

function handleDesktopRemoteEvent(msg: SyncMessage) {
  if (msg.type === 'SYNC_PLAY') {
    const p = usePlayerStore.getState();
    const t = msg.track;
    const track = {
      id: t.id,
      title: t.title,
      artist: t.artist,
      artists: [{ id: t.artist.toLowerCase(), name: t.artist }],
      album: { id: (t.album || t.title).toLowerCase(), title: t.album || t.title, cover: t.cover || '' },
      cover: t.cover || '',
      duration: t.duration || 0,
      isLocal: t.provider === 'local',
      provider: (t.provider as 'jiosaavn' | 'itunes' | 'local' | 'commons' | 'tracks') || 'jiosaavn',
    };
    p.setQueue([track], 0);
    void p.play(track).then(() => {
      const hostNow = performance.now() + useSyncStore.getState().offsetMs;
      const elapsed = msg.effectiveSessionTimeMs > 0 ? Math.max(0, hostNow - msg.effectiveSessionTimeMs) : 0;
      const targetSec = (msg.positionMs + elapsed) / 1000;
      if (targetSec > 0.15) {
        withSuppressedSyncBroadcast(() => p.seek(targetSec));
      }
    });
  } else if (msg.type === 'SYNC_PAUSE') {
    withSuppressedSyncBroadcast(() => usePlayerStore.getState().pause());
  } else if (msg.type === 'SYNC_SEEK') {
    withSuppressedSyncBroadcast(() => usePlayerStore.getState().seek(msg.positionMs / 1000));
  } else if (msg.type === 'SYNC_HEARTBEAT') {
    if (useSyncStore.getState().role === 'participant' && msg.isPlaying) {
      const p = usePlayerStore.getState();
      if (p.currentTrack?.id === msg.trackId && p.isPlaying) {
        const expectedMs = msg.positionMs + Math.max(0, performance.now() + useSyncStore.getState().offsetMs - msg.sessionTimeMs);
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
    const mapped = msg.queue.map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      artists: [{ id: t.artist.toLowerCase(), name: t.artist }],
      album: { id: (t.album || t.title).toLowerCase(), title: t.album || t.title, cover: t.cover || '' },
      cover: t.cover || '',
      duration: t.duration || 0,
      isLocal: t.provider === 'local',
      provider: (t.provider as 'jiosaavn' | 'itunes' | 'local' | 'commons' | 'tracks') || 'jiosaavn',
    }));
    withSuppressedSyncBroadcast(() => p.setQueue(mapped, msg.currentIndex));
  } else if (msg.type === 'CHAT_MESSAGE') {
    useSyncStore.setState((s) => {
      if (s.chatMessages.some((m) => m.id === msg.id)) return s;
      const time = new Date(msg.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return { chatMessages: [...s.chatMessages, { id: msg.id, sender: msg.sender, text: msg.text, time }] };
    });
  }
}

let activeSocket: WebSocket | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let clockSamples: ClockSample[] = [];
let pingSeq = 0;

function stopNetworking() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (activeSocket) {
    try {
      activeSocket.close();
    } catch {
      // ignore
    }
    activeSocket = null;
  }
  clockSamples = [];
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  isModalOpen: false,
  connectionState: 'disconnected',
  role: null,
  sessionId: null,
  sessionName: 'Eclune Session',
  sessionToken: '',
  hostAddress: '',
  permissionMode: 'host-only',
  participants: [],
  chatMessages: [],
  offsetMs: 0,
  rttMs: 0,
  latencyCalibrationMs: loadCalibration(),
  errorMessage: null,

  openModal: () => set({ isModalOpen: true }),
  closeModal: () => set({ isModalOpen: false }),
  setSessionName: (sessionName) => set({ sessionName }),
  setHostAddress: (hostAddress) => set({ hostAddress }),
  setSessionToken: (sessionToken) => set({ sessionToken }),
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

  createSession: (name) => {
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
      if (s.role === 'host' && s.connectionState !== 'disconnected' && p.isPlaying && p.currentTrack) {
        s.sendSyncEvent({
          type: 'SYNC_HEARTBEAT',
          trackId: p.currentTrack.id,
          positionMs: Math.round(p.currentTime * 1000),
          sessionTimeMs: Date.now(),
          isPlaying: true,
          revision: Date.now(),
        });
      }
    }, 2000);

    set({
      connectionState: 'ready',
      role: 'host',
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
          name: 'This Windows PC',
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

  joinSession: (address, token) => {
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
            name: 'Windows Participant',
            platform: 'windows',
            role: 'participant',
          },
        };
        ws.send(JSON.stringify(hello));

        pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const ping: SyncMessage = { type: 'PING', t0: performance.now(), seq: ++pingSeq };
          ws.send(JSON.stringify(ping));
        }, 1500);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as SyncMessage;
          if (msg.type === 'WELCOME') {
            set({
              connectionState: 'synchronized',
              sessionId: msg.sessionId,
              sessionName: msg.sessionName,
              permissionMode: msg.permissionMode,
              participants: msg.participants,
            });
          } else if (msg.type === 'PARTICIPANTS') {
            set({ participants: msg.participants, permissionMode: msg.permissionMode });
          } else if (msg.type === 'PONG') {
            const t3 = performance.now();
            const rttMs = Math.max(0, t3 - msg.t0 - (msg.t2 - msg.t1));
            const offsetMs = (msg.t1 - msg.t0 + (msg.t2 - t3)) / 2;
            clockSamples = [...clockSamples.slice(-11), { rttMs, offsetMs }];
            const filtered = filterClockSamples(clockSamples);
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
    stopNetworking();
    const api = (window as unknown as { electronAPI?: { stopSyncHost?: () => Promise<void> } }).electronAPI;
    api?.stopSyncHost?.();
    set({
      connectionState: 'disconnected',
      role: null,
      sessionId: null,
      participants: [],
      chatMessages: [],
      offsetMs: 0,
      rttMs: 0,
      errorMessage: null,
    });
  },

  sendSyncEvent: (msg) => {
    if (get().role === 'host') {
      const api = (window as unknown as { electronAPI?: { broadcastSyncEvent?: (j: string) => Promise<void> } }).electronAPI;
      api?.broadcastSyncEvent?.(JSON.stringify(msg));
    } else if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
      activeSocket.send(JSON.stringify(msg));
    }
  },

  sendChatMessage: (sender, text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const timestamp = Date.now();
    const id = `${timestamp}-${Math.random().toString(36).slice(2, 7)}`;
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
  const api = (window as unknown as {
    electronAPI?: {
      onSyncParticipantsUpdated?: (cb: (p: SyncParticipant[]) => void) => () => void;
      onSyncRemoteEvent?: (cb: (j: string) => void) => () => void;
    };
  }).electronAPI;
  api?.onSyncParticipantsUpdated?.((list) => {
    if (Array.isArray(list)) {
      useSyncStore.setState({
        participants: list,
        connectionState: list.length > 1 ? 'synchronized' : 'ready',
      });
    }
  });
  api?.onSyncRemoteEvent?.((jsonStr) => {
    try {
      handleDesktopRemoteEvent(JSON.parse(jsonStr) as SyncMessage);
    } catch {
      // ignore
    }
  });
}
