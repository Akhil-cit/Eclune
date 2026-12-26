import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  GripVertical,
  Laptop,
  MessageSquare,
  MoreVertical,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Search,
  Send,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { SyncInviteModal, SyncScannerModal } from '@/components/sync/SyncQrModals';
import { parseSyncInvite, type ParsedSyncInvite } from '@/services/sync/syncInvite';
import { musicProviderManager } from '@/services/music/provider';
import type { Track } from '@/services/music/types';
import { useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useSyncStore } from '@/stores/syncStore';
import type { SyncPermissionMode } from '@/services/sync/syncProtocol';

const ADJECTIVES = ['velvet', 'midnight', 'lunar', 'crimson', 'silent', 'electric', 'cosmic', 'amber'];
const NOUNS = ['fox', 'raven', 'wolf', 'lynx', 'orbit', 'echo', 'nova', 'drifter'];

function generateUsername(): string {
  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const n = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${a}-${n}`;
}

export function SyncPage() {
  const connectionState = useSyncStore((s) => s.connectionState);
  const role = useSyncStore((s) => s.role);
  const sessionId = useSyncStore((s) => s.sessionId);
  const sessionName = useSyncStore((s) => s.sessionName);
  const sessionToken = useSyncStore((s) => s.sessionToken);
  const permissionMode = useSyncStore((s) => s.permissionMode);
  const participants = useSyncStore((s) => s.participants);
  const offsetMs = useSyncStore((s) => s.offsetMs);
  const rttMs = useSyncStore((s) => s.rttMs);
  const latencyCalibrationMs = useSyncStore((s) => s.latencyCalibrationMs);
  const errorMessage = useSyncStore((s) => s.errorMessage);

  const setPermissionMode = useSyncStore((s) => s.setPermissionMode);
  const setLatencyCalibrationMs = useSyncStore((s) => s.setLatencyCalibrationMs);
  const resyncNow = useSyncStore((s) => s.resyncNow);
  const resyncStatus = useSyncStore((s) => s.resyncStatus);
  const resyncMessage = useSyncStore((s) => s.resyncMessage);
  const createSession = useSyncStore((s) => s.createSession);
  const joinSession = useSyncStore((s) => s.joinSession);
  const joinWorldwideSession = useSyncStore((s) => s.joinWorldwideSession);
  const leaveSession = useSyncStore((s) => s.leaveSession);
  const sendTrackForRoom = useSyncStore((s) => s.sendTrackForRoom);
  const addTrackToRoomQueue = useSyncStore((s) => s.addTrackToRoomQueue);
  const playNextInRoomQueue = useSyncStore((s) => s.playNextInRoomQueue);
  const removeFromRoomQueue = useSyncStore((s) => s.removeFromRoomQueue);
  const reorderRoomQueue = useSyncStore((s) => s.reorderRoomQueue);
  const clearRoomQueue = useSyncStore((s) => s.clearRoomQueue);
  const requestTrackForRoom = useSyncStore((s) => s.requestTrackForRoom);
  const resolveQueueRequest = useSyncStore((s) => s.resolveQueueRequest);
  const queueRequests = useSyncStore((s) => s.queueRequests);
  const transportMode = useSyncStore((s) => s.transportMode);
  const setTransportMode = useSyncStore((s) => s.setTransportMode);
  const syncServerUrl = useSyncStore((s) => s.syncServerUrl);
  const setSyncServerUrl = useSyncStore((s) => s.setSyncServerUrl);
  const diagnostics = useSyncStore((s) => s.diagnostics);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const isFavorite = useLibraryStore((s) => s.isFavorite);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [openMenuIdx, setOpenMenuIdx] = useState<number | null>(null);

  const [codeCells, setCodeCells] = useState<string[]>(['', '', '', '', '', '']);
  const cellRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [username, setUsername] = useState(() => generateUsername());
  const [copied, setCopied] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [confirmSwitchInvite, setConfirmSwitchInvite] = useState<ParsedSyncInvite | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'chat' | 'spatial'>('chat');
  const [chatInput, setChatInput] = useState('');
  const chatMessages = useSyncStore((s) => s.chatMessages);
  const sendChatMessage = useSyncStore((s) => s.sendChatMessage);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [discoveredRooms, setDiscoveredRooms] = useState<
    { code: string; name: string; hostName: string; platform: 'windows' | 'android'; hostIp: string; port: number; participantCount: number }[]
  >([]);

  useEffect(() => {
    const api = (window as unknown as {
      electronAPI?: {
        getSyncRooms?: () => Promise<typeof discoveredRooms>;
        onSyncRoomsUpdated?: (cb: (rooms: typeof discoveredRooms) => void) => () => void;
      };
    }).electronAPI;
    api?.getSyncRooms?.().then((rooms) => {
      if (Array.isArray(rooms)) setDiscoveredRooms(rooms);
    });
    const unsub = api?.onSyncRoomsUpdated?.((rooms) => {
      if (Array.isArray(rooms)) setDiscoveredRooms(rooms);
    });
    return () => unsub?.();
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    if (
      q.toLowerCase() === 'nocturne-fixture' &&
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('nocturne_qa') === '1'
    ) {
      setSearchResults([
        {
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
        },
      ]);
      return;
    }
    const timer = setTimeout(() => {
      musicProviderManager
        .searchByCategory(q, 'tracks')
        .then((res) => setSearchResults(res.tracks.slice(0, 8)))
        .catch(() => setSearchResults([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const isActive = connectionState !== 'disconnected';

  const acceptInvite = (invite: ParsedSyncInvite) => {
    setInviteError(null);
    const activeCode = (sessionToken || sessionId || '').toUpperCase();
    if (connectionState !== 'disconnected' && activeCode && activeCode !== invite.code) {
      setConfirmSwitchInvite(invite);
      return;
    }
    executeInviteJoin(invite);
  };

  const executeInviteJoin = (invite: ParsedSyncInvite) => {
    setConfirmSwitchInvite(null);
    setTransportMode(invite.mode);
    setCodeCells(invite.code.split(''));
    if (invite.mode === 'lan') {
      const match = discoveredRooms.find((r) => r.code === invite.code);
      if (match) {
        joinSession(`ws://${match.hostIp}:${match.port}`, invite.code, username);
      } else {
        setInviteError(`Local Wi-Fi room #${invite.code} was not found on this network. Make sure both devices are on the same Wi-Fi.`);
      }
      return;
    }
    void joinWorldwideSession(invite.code, username);
  };

  useEffect(() => {
    const consume = () => {
      try {
        const pending = sessionStorage.getItem('eclune_pending_invite');
        if (!pending) return;
        sessionStorage.removeItem('eclune_pending_invite');
        const parsed = parseSyncInvite(pending);
        if (!parsed.ok) {
          setInviteError(parsed.message);
          return;
        }
        acceptInvite(parsed);
      } catch {
        // ignore
      }
    };
    consume();
    const handler = () => consume();
    window.addEventListener('eclune-pending-invite', handler);
    return () => window.removeEventListener('eclune-pending-invite', handler);
  });

  const handleCellChange = (idx: number, val: string) => {
    if (val.trim().toLowerCase().startsWith('eclune://')) {
      const parsed = parseSyncInvite(val);
      if (!parsed.ok) {
        setInviteError(parsed.message);
        return;
      }
      acceptInvite(parsed);
      return;
    }
    const cleaned = val.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (cleaned.length > 1) {
      const next = [...codeCells];
      for (let i = 0; i < cleaned.length && idx + i < 6; i++) {
        next[idx + i] = cleaned[i];
      }
      setCodeCells(next);
      cellRefs.current[Math.min(5, idx + cleaned.length)]?.focus();
      const full = next.join('');
      if (full.length === 6) {
        const match = discoveredRooms.find((r) => r.code === full);
        if (match && transportMode === 'lan') {
          joinSession(`ws://${match.hostIp}:${match.port}`, full, username);
        } else {
          void joinWorldwideSession(full, username);
        }
      }
      return;
    }
    const char = cleaned.slice(-1);
    const next = [...codeCells];
    next[idx] = char;
    setCodeCells(next);
    if (char && idx < 5) {
      cellRefs.current[idx + 1]?.focus();
    }
    const full = next.join('');
    if (full.length === 6) {
      const match = discoveredRooms.find((r) => r.code === full);
      if (match && transportMode === 'lan') {
        joinSession(`ws://${match.hostIp}:${match.port}`, full, username);
      } else {
        void joinWorldwideSession(full, username);
      }
    }
  };

  const handleCellKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !codeCells[idx] && idx > 0) {
      cellRefs.current[idx - 1]?.focus();
    }
  };

  const handleCopyCode = () => {
    const code = sessionToken || sessionId || '';
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSendChat = () => {
    const text = chatInput.trim();
    if (!text) return;
    sendChatMessage(username, text);
    setChatInput('');
  };

  if (!isActive) {
    const totalListeners = discoveredRooms.reduce((acc, r) => acc + r.participantCount, 0);
    return (
      <div className="min-h-full px-6 py-10 max-w-2xl mx-auto space-y-10">
        {(errorMessage || inviteError) && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-200">
            {inviteError || errorMessage}
          </div>
        )}

        {/* BeatSync-inspired Join Room Card */}
        <div className="rounded-2xl bg-[#111115] border border-white/10 p-8 text-center space-y-6 shadow-2xl">
          <div className="inline-flex items-center gap-2 text-xs text-white/60">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span>{totalListeners} {totalListeners === 1 ? 'person' : 'people'} listening nearby</span>
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-white tracking-tight">Join an Eclune Room</h1>
            <p className="text-xs text-white/50">Enter a 6-character room code to join or create a new room</p>
          </div>

          <div className="flex justify-center gap-2.5">
            {codeCells.map((cell, idx) => (
              <input
                key={idx}
                ref={(el) => { cellRefs.current[idx] = el; }}
                type="text"
                value={cell}
                maxLength={64}
                onChange={(e) => handleCellChange(idx, e.target.value)}
                onKeyDown={(e) => handleCellKeyDown(idx, e)}
                className="w-11 h-12 rounded-xl bg-white/[0.05] border border-white/15 text-center text-lg font-mono font-bold text-white uppercase focus:outline-none focus:border-white/50 focus:bg-white/[0.08] transition-all"
              />
            ))}
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-white/55">
            <span>You&apos;ll join as <strong className="text-white">{username}</strong></span>
            <button
              type="button"
              onClick={() => setUsername(generateUsername())}
              className="text-white/70 hover:text-white underline cursor-pointer"
            >
              Regenerate
            </button>
          </div>

          <button
            type="button"
            onClick={() => createSession(`${username}'s Room`, username)}
            className="w-full max-w-xs mx-auto flex items-center justify-center gap-2 rounded-full bg-white text-[#0a0a0a] py-2.5 px-6 text-sm font-semibold hover:bg-white/90 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create new room
          </button>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="w-full max-w-xs mx-auto flex items-center justify-center gap-2 rounded-full bg-white/[0.06] hover:bg-white/12 border border-white/10 text-white py-2 px-5 text-xs font-medium transition-colors cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            Scan QR / Invite Link
          </button>

          <div className="flex items-center justify-center gap-2 pt-1 text-[11px] text-white/50">
            <button
              type="button"
              onClick={() => setTransportMode('worldwide')}
              className={`px-2.5 py-1 rounded-full cursor-pointer ${transportMode === 'worldwide' ? 'bg-white/15 text-white' : 'hover:text-white'}`}
            >
              Worldwide
            </button>
            <button
              type="button"
              onClick={() => setTransportMode('lan')}
              className={`px-2.5 py-1 rounded-full cursor-pointer ${transportMode === 'lan' ? 'bg-white/15 text-white' : 'hover:text-white'}`}
            >
              Local Wi-Fi
            </button>
          </div>
        </div>

        {/* PLAYING NOW */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/45">Playing Now</p>
            <RefreshCw className="w-3.5 h-3.5 text-white/40" />
          </div>
          {discoveredRooms.length === 0 ? (
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] py-8 text-center text-xs text-white/45">
              No active rooms discovered on your local network yet.
            </div>
          ) : (
            <div className="space-y-2">
              {discoveredRooms.map((room) => (
                <button
                  key={room.code}
                  type="button"
                  onClick={() => joinSession(`ws://${room.hostIp}:${room.port}`, room.code)}
                  className="w-full flex items-center justify-between rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] px-4 py-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center">
                      <Radio className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{room.name}</p>
                      <p className="text-xs text-white/45">
                        {room.code} • {room.hostName} ({room.platform})
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-white/60">{room.participantCount} listening</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <SyncScannerModal
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onInviteAccepted={acceptInvite}
        />
      </div>
    );
  }

  /* 3-Column BeatSync-inspired Active Room Workspace */
  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Top compact status bar */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-white/[0.08] bg-white/[0.02] text-xs">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-white">#{sessionToken || sessionId}</span>
          <span className="text-white/45">•</span>
          <span className={resyncStatus === 'error' ? 'text-amber-300' : 'text-emerald-400 capitalize'}>
            {resyncMessage || connectionState}
          </span>
          <span className="text-white/45">•</span>
          <span className="text-white/60">{participants.length} user(s)</span>
          {rttMs > 0 && <span className="text-white/45">RTT {rttMs}ms</span>}
          {offsetMs !== 0 && Math.abs(offsetMs) < 10000 && <span className="text-white/45">Offset {offsetMs}ms</span>}
          <button
            type="button"
            onClick={() => void resyncNow()}
            disabled={resyncStatus === 'resyncing' || resyncStatus === 'calibrating' || resyncStatus === 'correcting'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/14 disabled:opacity-50 text-white/85 transition-colors cursor-pointer"
            title="Locally resync clock & playback without interrupting others"
          >
            <RefreshCw className={`w-3 h-3 ${resyncStatus === 'resyncing' || resyncStatus === 'calibrating' || resyncStatus === 'correcting' ? 'animate-spin' : ''}`} />
            <span>Resync</span>
          </button>
        </div>
        <button
          type="button"
          onClick={leaveSession}
          className="px-3 py-1 rounded-lg bg-red-500/15 text-red-200 hover:bg-red-500/25 transition-colors cursor-pointer"
        >
          {role === 'host' ? 'End Room' : 'Leave Room'}
        </button>
      </div>

      {/* 3-Column Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* Left Panel: Room, Permissions, Connected Users, Calibration */}
        <div className="lg:col-span-3 border-r border-white/[0.08] p-4 flex flex-col justify-between overflow-y-auto space-y-5">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-white">{sessionName}</p>
                <p className="text-xs text-white/45 font-mono">{sessionToken || sessionId}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setInviteOpen(true)}
                  className="p-2 rounded-lg bg-white/[0.06] hover:bg-white/10 text-white/80 cursor-pointer"
                  title="Invite via QR code"
                  aria-label="Invite via QR code"
                >
                  <QrCode className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="p-2 rounded-lg bg-white/[0.06] hover:bg-white/10 text-white/80 cursor-pointer"
                  title="Copy Room Code"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {role === 'host' && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">Playback Permissions</p>
                <div className="flex flex-col gap-1.5">
                  {(['host-only', 'collaborative', 'queue-requests'] as SyncPermissionMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPermissionMode(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium text-left capitalize transition-colors cursor-pointer ${
                        permissionMode === m ? 'bg-white text-[#0a0a0a]' : 'bg-white/[0.05] text-white/70 hover:text-white'
                      }`}
                    >
                      {m.replace('-', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Connected Users ({participants.length})
              </p>
              <div className="space-y-1.5">
                {participants.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg bg-white/[0.04] px-3 py-2 text-xs">
                    <div className="flex items-center gap-2 text-white">
                      {p.platform === 'android' ? <Smartphone className="w-3.5 h-3.5 text-white/60" /> : <Laptop className="w-3.5 h-3.5 text-white/60" />}
                      <span className="truncate">{p.name}</span>
                    </div>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/70 capitalize">{p.role}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08] space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="text-white/50">Output Calibration</span>
              <div className="flex items-center gap-2">
                {latencyCalibrationMs !== 0 && (
                  <button
                    type="button"
                    onClick={() => setLatencyCalibrationMs(0)}
                    className="text-[10px] text-white/55 hover:text-white underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
                <span className="text-white/80 font-mono">{latencyCalibrationMs} ms</span>
              </div>
            </div>
            <input
              type="range"
              min={-250}
              max={250}
              step={5}
              value={latencyCalibrationMs}
              onChange={(e) => setLatencyCalibrationMs(Number(e.target.value))}
              className="w-full accent-white cursor-pointer"
            />
            {diagnostics.unavailableMessage && (
              <p className="text-[11px] text-amber-300">{diagnostics.unavailableMessage}</p>
            )}
            <details className="pt-2 text-[11px] text-white/45">
              <summary className="cursor-pointer hover:text-white/70">Sync Diagnostics</summary>
              <div className="mt-2 space-y-1 font-mono">
                <div>Mode: {transportMode}</div>
                <div>Clock: {diagnostics.clockLocked ? 'locked' : 'calibrating'}</div>
                <div>Drift: {diagnostics.driftMs} ms • Rate: {diagnostics.playbackRate}x</div>
                <div>Rev: P{diagnostics.playbackRevision} / Q{diagnostics.queueRevision}</div>
                <input
                  type="text"
                  value={syncServerUrl}
                  onChange={(e) => setSyncServerUrl(e.target.value)}
                  placeholder="https://your-sync-worker.workers.dev"
                  className="w-full mt-1 rounded bg-white/[0.05] border border-white/10 px-2 py-1 text-[10px] text-white/80"
                />
              </div>
            </details>
          </div>
        </div>

        {/* Center Panel: Integrated Search + Shared Queue */}
        <div className="lg:col-span-6 p-5 flex flex-col min-h-0 overflow-y-auto space-y-5">
          <div className="relative">
            <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="What do you want to play in this room?"
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
            />
          </div>

          {searchResults.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-white/50">Search Results</p>
              {searchResults.map((track) => {
                const canDirectControl = role === 'host' || permissionMode === 'collaborative';
                return (
                  <div
                    key={track.id}
                    className="w-full flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] px-3 py-2 text-left transition-colors"
                  >
                    <div
                      onClick={() => {
                        if (canDirectControl) {
                          sendTrackForRoom(track, 0);
                          setSearchQuery('');
                        } else if (permissionMode === 'queue-requests') {
                          requestTrackForRoom(track);
                          setSearchQuery('');
                        }
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                    >
                      {track.cover && <img src={track.cover} alt={track.title} className="w-9 h-9 rounded-md object-cover" />}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">{track.title}</p>
                        <p className="text-xs text-white/50 truncate">{track.artist}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canDirectControl ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              addTrackToRoomQueue(track);
                              setSearchQuery('');
                            }}
                            className="text-xs text-white/75 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/15 cursor-pointer"
                          >
                            + Queue
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              sendTrackForRoom(track, 0);
                              setSearchQuery('');
                            }}
                            className="text-xs text-[#0a0a0a] font-medium px-2.5 py-1 rounded-lg bg-white hover:bg-white/90 cursor-pointer"
                          >
                            Play
                          </button>
                        </>
                      ) : permissionMode === 'queue-requests' ? (
                        <button
                          type="button"
                          onClick={() => {
                            requestTrackForRoom(track);
                            setSearchQuery('');
                          }}
                          className="text-xs text-white px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                        >
                          Request
                        </button>
                      ) : (
                        <span className="text-[11px] text-white/40 px-2">Host only</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {role === 'host' && queueRequests.length > 0 && (
            <div className="space-y-1.5 rounded-xl bg-white/[0.03] border border-white/10 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                Queue Requests ({queueRequests.length})
              </p>
              {queueRequests.map((req) => (
                <div key={req.requestId} className="flex items-center justify-between gap-2 text-xs py-1">
                  <div className="min-w-0">
                    <p className="text-white truncate">{req.track.title}</p>
                    <p className="text-white/45 truncate">Requested by {req.senderName}</p>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => resolveQueueRequest(req.requestId, true)}
                      className="px-2.5 py-1 rounded-lg bg-white text-[#0a0a0a] font-medium cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveQueueRequest(req.requestId, false)}
                      className="px-2.5 py-1 rounded-lg bg-white/10 text-white/80 cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/45">
                {currentTrack ? 'Now Playing & Shared Queue' : 'Shared Queue'} ({queue.length})
              </p>
              {queue.length > 1 && (role === 'host' || permissionMode === 'collaborative') && (
                <button
                  type="button"
                  onClick={() => clearRoomQueue()}
                  className="inline-flex items-center gap-1 text-[11px] text-white/55 hover:text-white px-2 py-1 rounded-lg hover:bg-white/[0.06] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> Clear Queue
                </button>
              )}
            </div>
            {errorMessage && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-200">
                {errorMessage}
              </div>
            )}
            {queue.length === 0 ? (
              <div className="py-12 text-center text-xs text-white/45">
                No tracks queued yet. Search above to play music together.
              </div>
            ) : (
              <div className="space-y-1.5">
                {queue.slice(0, 60).map((t, idx) => {
                  const isCurrent = currentTrack?.id === t.id && idx === queueIndex;
                  const canEdit = role === 'host' || permissionMode === 'collaborative';
                  const liked = isFavorite(t.id);
                  return (
                    <div
                      key={`${t.id}-${idx}`}
                      draggable={canEdit}
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => {
                        if (!canEdit) return;
                        e.preventDefault();
                        setDragOverIndex(idx);
                      }}
                      onDragLeave={() => setDragOverIndex((prev) => (prev === idx ? null : prev))}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (canEdit && dragIndex !== null && dragIndex !== idx) {
                          reorderRoomQueue(dragIndex, idx);
                        }
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${
                        isCurrent ? 'bg-white/[0.10] border border-white/15' : 'bg-white/[0.03] hover:bg-white/[0.07]'
                      } ${dragOverIndex === idx && dragIndex !== idx ? 'border-t-2 border-t-white' : ''}`}
                    >
                      {canEdit && (
                        <GripVertical className="w-4 h-4 text-white/30 hover:text-white/70 shrink-0 cursor-grab" />
                      )}
                      <div
                        onClick={() => sendTrackForRoom(t, 0, queue, idx)}
                        className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="text-xs text-white/35 w-4 text-right shrink-0">{idx + 1}</span>
                        {t.cover && <img src={t.cover} alt={t.title} className="w-9 h-9 rounded-md object-cover shrink-0" />}
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-medium truncate ${isCurrent ? 'text-emerald-300' : 'text-white'}`}>
                            {t.title}
                          </p>
                          <p className="text-xs text-white/45 truncate">{t.artist}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuIdx((prev) => (prev === idx ? null : idx));
                        }}
                        className="p-1.5 rounded-lg text-white/45 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                        aria-label="Queue item actions"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      {openMenuIdx === idx && (
                        <div
                          onMouseLeave={() => setOpenMenuIdx(null)}
                          className="absolute right-2 top-11 z-30 w-44 rounded-xl bg-[#18181f] border border-white/15 shadow-2xl py-1 text-xs text-white/85"
                        >
                          <button
                            type="button"
                            onClick={() => { sendTrackForRoom(t, 0, queue, idx); setOpenMenuIdx(null); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-white/10 cursor-pointer"
                          >
                            Play now
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => { playNextInRoomQueue(t); setOpenMenuIdx(null); }}
                                className="w-full text-left px-3 py-1.5 hover:bg-white/10 cursor-pointer"
                              >
                                Play next
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const topTarget = currentTrack ? Math.min(1, queue.length - 1) : 0;
                                  reorderRoomQueue(idx, topTarget);
                                  setOpenMenuIdx(null);
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-white/10 cursor-pointer"
                              >
                                Move to top
                              </button>
                              <button
                                type="button"
                                onClick={() => { reorderRoomQueue(idx, queue.length - 1); setOpenMenuIdx(null); }}
                                className="w-full text-left px-3 py-1.5 hover:bg-white/10 cursor-pointer"
                              >
                                Move to bottom
                              </button>
                              <button
                                type="button"
                                onClick={() => { removeFromRoomQueue(idx); setOpenMenuIdx(null); }}
                                className="w-full text-left px-3 py-1.5 text-red-300 hover:bg-white/10 cursor-pointer"
                              >
                                Remove from queue
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => { toggleFavorite(t); setOpenMenuIdx(null); }}
                            className="w-full text-left px-3 py-1.5 hover:bg-white/10 cursor-pointer"
                          >
                            {liked ? 'Unlike' : 'Like'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Panel: Chat & Spatial */}
        <div className="lg:col-span-3 border-l border-white/[0.08] flex flex-col min-h-0">
          <div className="flex border-b border-white/[0.08]">
            <button
              type="button"
              onClick={() => setRightTab('chat')}
              className={`flex-1 py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'chat' ? 'text-white border-b-2 border-white' : 'text-white/50 hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Chat
            </button>
            <button
              type="button"
              onClick={() => setRightTab('spatial')}
              className={`flex-1 py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                rightTab === 'spatial' ? 'text-white border-b-2 border-white' : 'text-white/50 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" /> Spatial
            </button>
          </div>

          {rightTab === 'chat' ? (
            <div className="flex-1 flex flex-col min-h-0 p-3">
              <div className="flex-1 overflow-y-auto space-y-2.5">
                {chatMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-xs text-white/40 gap-1.5">
                    <MessageSquare className="w-5 h-5 opacity-40" />
                    <p>No messages yet</p>
                  </div>
                ) : (
                  chatMessages.map((m) => (
                    <div key={m.id} className="rounded-lg bg-white/[0.04] px-3 py-2 text-xs">
                      <div className="flex justify-between text-white/45 mb-0.5">
                        <span className="font-semibold text-white/80">{m.sender}</span>
                        <span>{m.time}</span>
                      </div>
                      <p className="text-white/90 break-words">{m.text}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="pt-2 flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSendChat(); }}
                  data-testid="sync-chat-input"
                  placeholder="Message..."
                  className="flex-1 rounded-lg bg-white/[0.05] border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSendChat}
                  className="p-2 rounded-lg bg-white text-[#0a0a0a] cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 p-4 flex flex-col items-center justify-center text-center space-y-2 text-xs text-white/50">
              <Sparkles className="w-6 h-6 text-white/40" />
              <p className="font-medium text-white/80">Spatial Audio Balance</p>
              <p>Use Output Calibration on the left panel to align speaker timing in milliseconds.</p>
            </div>
          )}
        </div>
      </div>

      <SyncInviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roomName={sessionName}
        roomCode={sessionToken || sessionId || ''}
        mode={transportMode}
      />

      {confirmSwitchInvite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setConfirmSwitchInvite(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#111115] border border-white/10 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-semibold text-white">Switch Room?</h2>
            <p className="text-xs text-white/60">
              You are currently in room <span className="font-mono text-white">#{sessionToken || sessionId}</span>. Leave it and join{' '}
              <span className="font-mono text-white">#{confirmSwitchInvite.code}</span> ({confirmSwitchInvite.mode === 'lan' ? 'Local Wi-Fi' : 'Worldwide'})?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSwitchInvite(null)}
                className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => executeInviteJoin(confirmSwitchInvite)}
                className="px-4 py-2 rounded-xl bg-white text-[#0a0a0a] text-xs font-semibold hover:bg-white/90 cursor-pointer"
              >
                Leave & Join
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
