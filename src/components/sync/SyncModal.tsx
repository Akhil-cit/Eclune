import { createPortal } from 'react-dom';
import { Laptop, Radio, Smartphone, X } from 'lucide-react';
import { useSyncStore } from '@/stores/syncStore';
import type { SyncPermissionMode } from '@/services/sync/syncProtocol';

export function SyncModal() {
  const isModalOpen = useSyncStore((s) => s.isModalOpen);
  const closeModal = useSyncStore((s) => s.closeModal);
  const connectionState = useSyncStore((s) => s.connectionState);
  const role = useSyncStore((s) => s.role);
  const sessionId = useSyncStore((s) => s.sessionId);
  const sessionName = useSyncStore((s) => s.sessionName);
  const sessionToken = useSyncStore((s) => s.sessionToken);
  const hostAddress = useSyncStore((s) => s.hostAddress);
  const permissionMode = useSyncStore((s) => s.permissionMode);
  const participants = useSyncStore((s) => s.participants);
  const offsetMs = useSyncStore((s) => s.offsetMs);
  const rttMs = useSyncStore((s) => s.rttMs);
  const latencyCalibrationMs = useSyncStore((s) => s.latencyCalibrationMs);
  const errorMessage = useSyncStore((s) => s.errorMessage);

  const setSessionName = useSyncStore((s) => s.setSessionName);
  const setHostAddress = useSyncStore((s) => s.setHostAddress);
  const setSessionToken = useSyncStore((s) => s.setSessionToken);
  const setPermissionMode = useSyncStore((s) => s.setPermissionMode);
  const setLatencyCalibrationMs = useSyncStore((s) => s.setLatencyCalibrationMs);
  const createSession = useSyncStore((s) => s.createSession);
  const joinSession = useSyncStore((s) => s.joinSession);
  const leaveSession = useSyncStore((s) => s.leaveSession);

  if (!isModalOpen || typeof document === 'undefined') return null;

  const isActive = connectionState !== 'disconnected';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
      onClick={closeModal}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#111115] border border-white/10 p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-white" />
            <h2 className="text-lg font-semibold text-white">Eclune Sync</h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close Eclune Sync"
            className="p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMessage && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-200">
            {errorMessage}
          </div>
        )}

        {!isActive ? (
          <div className="space-y-5">
            {/* Create Session */}
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/50">
                Host a Session
              </p>
              <input
                type="text"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                placeholder="Session name"
                className="w-full rounded-lg bg-white/[0.05] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
              />
              <button
                type="button"
                onClick={() => createSession()}
                className="w-full rounded-lg bg-white text-[#0a0a0a] py-2 text-sm font-semibold hover:bg-white/90 transition-colors cursor-pointer"
              >
                Create Session
              </button>
            </div>

            {/* Join Session */}
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/50">
                Join a Session
              </p>
              <input
                type="text"
                value={hostAddress}
                onChange={(e) => setHostAddress(e.target.value)}
                placeholder="Host address (e.g. 192.168.1.12:47821)"
                className="w-full rounded-lg bg-white/[0.05] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
              />
              <input
                type="text"
                value={sessionToken}
                onChange={(e) => setSessionToken(e.target.value)}
                placeholder="Session code / token"
                className="w-full rounded-lg bg-white/[0.05] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
              />
              <button
                type="button"
                onClick={() => joinSession(hostAddress, sessionToken)}
                className="w-full rounded-lg bg-white/10 border border-white/15 text-white py-2 text-sm font-medium hover:bg-white/15 transition-colors cursor-pointer"
              >
                Join Session
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-white">{sessionName}</p>
                  <p className="text-xs text-white/50">
                    {role === 'host' ? 'Hosting' : 'Participant'} • Code: {sessionToken || sessionId}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 capitalize">
                  {connectionState}
                </span>
              </div>
              <div className="flex gap-4 pt-1 text-xs text-white/60">
                <span>RTT: {rttMs} ms</span>
                <span>Offset: {offsetMs} ms</span>
              </div>
            </div>

            {role === 'host' && (
              <div className="space-y-1.5">
                <p className="text-xs text-white/50">Participant Permissions</p>
                <div className="flex gap-2">
                  {(['host-only', 'collaborative', 'queue-requests'] as SyncPermissionMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPermissionMode(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                        permissionMode === m
                          ? 'bg-white text-[#0a0a0a]'
                          : 'bg-white/[0.06] text-white/70 hover:text-white'
                      }`}
                    >
                      {m.replace('-', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-xs text-white/50">Connected Devices ({participants.length})</p>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {participants.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 text-white">
                      {p.platform === 'android' ? (
                        <Smartphone className="w-3.5 h-3.5 text-white/60" />
                      ) : (
                        <Laptop className="w-3.5 h-3.5 text-white/60" />
                      )}
                      <span>{p.name}</span>
                    </div>
                    <span className="text-white/45 capitalize">{p.role}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-white/50">Audio Output Calibration</span>
                <span className="text-white/80">{latencyCalibrationMs} ms</span>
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
            </div>

            <button
              type="button"
              onClick={leaveSession}
              className="w-full rounded-lg bg-red-500/15 border border-red-500/25 text-red-200 py-2 text-sm font-medium hover:bg-red-500/25 transition-colors cursor-pointer"
            >
              {role === 'host' ? 'End Session' : 'Leave Session'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
