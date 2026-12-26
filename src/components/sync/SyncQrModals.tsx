import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  Camera,
  Check,
  Copy,
  Download,
  ImageUp,
  Link2,
  Maximize2,
  Minimize2,
  Share2,
  X,
} from 'lucide-react';
import { buildSyncInviteUrl, parseSyncInvite, type ParsedSyncInvite } from '@/services/sync/syncInvite';
import type { SyncTransportMode } from '@/services/sync/syncProtocol';

interface SyncInviteModalProps {
  open: boolean;
  onClose: () => void;
  roomName: string;
  roomCode: string;
  mode: SyncTransportMode;
}

export function SyncInviteModal({ open, onClose, roomName, roomCode, mode }: SyncInviteModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [enlarged, setEnlarged] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  let inviteUrl = '';
  try {
    if (roomCode) inviteUrl = buildSyncInviteUrl(roomCode, mode);
  } catch {
    inviteUrl = '';
  }

  useEffect(() => {
    if (!open || !inviteUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(inviteUrl, {
      width: 560,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#0a0a0a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, inviteUrl]);

  if (!open) return null;

  const copyCode = () => {
    navigator.clipboard?.writeText(roomCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyLink = () => {
    if (!inviteUrl) return;
    navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const shareInvite = async () => {
    if (!inviteUrl) return;
    const text = `Join my Eclune room "${roomName}" (code: ${roomCode}): ${inviteUrl}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `Join ${roomName}`, text, url: inviteUrl });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    navigator.clipboard?.writeText(text).catch(() => {});
    setShareNote('Invitation copied to clipboard');
    setTimeout(() => setShareNote(null), 2000);
  };

  const saveQrImage = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `eclune-room-${roomCode}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${enlarged ? 'max-w-md' : 'max-w-sm'} rounded-2xl bg-[#111115] border border-white/10 p-6 space-y-5 shadow-2xl transition-all`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">Invite to Room</h2>
            <p className="text-xs text-white/50 truncate">{roomName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/55 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close invite dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center space-y-3">
          <button
            type="button"
            onClick={() => setEnlarged((v) => !v)}
            className="relative group rounded-2xl bg-white p-3 shadow-lg cursor-pointer"
            title={enlarged ? 'Shrink QR code' : 'Enlarge QR code'}
          >
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for Eclune room ${roomCode}`}
                className={`${enlarged ? 'w-72 h-72' : 'w-48 h-48'} block select-none`}
              />
            ) : (
              <div className={`${enlarged ? 'w-72 h-72' : 'w-48 h-48'} flex items-center justify-center text-xs text-neutral-500`}>
                Generating QR…
              </div>
            )}
            <span className="absolute bottom-2 right-2 p-1 rounded-md bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
              {enlarged ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </span>
          </button>

          <div className="flex items-center gap-2">
            <span className="font-mono text-lg font-bold tracking-[0.2em] text-white">{roomCode}</span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/10 text-white/70">
              {mode === 'lan' ? 'Local Wi-Fi' : 'Worldwide'}
            </span>
          </div>
          <p className="text-[11px] text-white/45 text-center">
            Scan with Eclune on Android or another PC. Joins as a participant only.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={copyCode}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/12 px-3 py-2 text-xs font-medium text-white cursor-pointer"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedCode ? 'Copied Code' : 'Copy Code'}
          </button>
          <button
            type="button"
            onClick={copyLink}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/12 px-3 py-2 text-xs font-medium text-white cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Link2 className="w-3.5 h-3.5" />}
            {copiedLink ? 'Copied Link' : 'Copy Link'}
          </button>
          <button
            type="button"
            onClick={() => void shareInvite()}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/12 px-3 py-2 text-xs font-medium text-white cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share
          </button>
          <button
            type="button"
            onClick={saveQrImage}
            disabled={!qrDataUrl}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-white text-[#0a0a0a] hover:bg-white/90 disabled:opacity-40 px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Save QR
          </button>
        </div>

        {shareNote && <p className="text-[11px] text-center text-emerald-400">{shareNote}</p>}
      </div>
    </div>
  );
}

interface SyncScannerModalProps {
  open: boolean;
  onClose: () => void;
  onInviteAccepted: (invite: ParsedSyncInvite) => void;
}

export function SyncScannerModal({ open, onClose, onInviteAccepted }: SyncScannerModalProps) {
  const [tab, setTab] = useState<'camera' | 'image' | 'link'>('camera');
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'unavailable'>('idle');
  const [linkInput, setLinkInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const handledRef = useRef(false);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const acceptRawPayload = useCallback(
    (raw: string) => {
      if (handledRef.current) return;
      const parsed = parseSyncInvite(raw);
      if (!parsed.ok) {
        setError(parsed.message);
        return;
      }
      handledRef.current = true;
      stopCamera();
      onInviteAccepted(parsed);
      onClose();
    },
    [onClose, onInviteAccepted, stopCamera]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      handledRef.current = false;
      setError(null);
      setCameraStatus('idle');
      setLinkInput('');
      return;
    }
    if (tab !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    handledRef.current = false;
    setError(null);
    setCameraStatus('starting');

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('unavailable');
      setError('Camera access is not available on this device. Use Image or Paste Link instead.');
      return;
    }

    const start = async () => {
      try {
        const constraints: MediaStreamConstraints = {
          video: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : { facingMode: 'environment' },
          audio: false,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraStatus('active');

        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const vids = devices.filter((d) => d.kind === 'videoinput');
        if (!cancelled) setCameras(vids);

        scanTimerRef.current = setInterval(() => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.readyState < 2) return;
          const w = video.videoWidth;
          const h = video.videoHeight;
          if (!w || !h) return;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h);
          const code = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
          if (code?.data) {
            acceptRawPayload(code.data);
          }
        }, 140);
      } catch (err) {
        if (cancelled) return;
        setCameraStatus('unavailable');
        const msg = err instanceof Error ? err.message : '';
        if (/denied|permission/i.test(msg)) {
          setError('Camera permission denied. Allow camera access or use Image / Paste Link.');
        } else {
          setError('No webcam available. Use Image upload or Paste Link instead.');
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, tab, selectedDeviceId, stopCamera, acceptRawPayload]);

  if (!open) return null;

  const handleImageSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setError('Could not read the selected image.');
        return;
      }
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const result = jsQR(img.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
      if (!result?.data) {
        setError('No QR code found in that image.');
        return;
      }
      acceptRawPayload(result.data);
    } catch {
      setError('Failed to decode the selected image.');
    }
  };

  const handleLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    acceptRawPayload(linkInput);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#111115] border border-white/10 p-6 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Join with QR or Invite Link</h2>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-white/55 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.04] p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg cursor-pointer ${tab === 'camera' ? 'bg-white text-[#0a0a0a] font-semibold' : 'text-white/65 hover:text-white'}`}
          >
            <Camera className="w-3.5 h-3.5" />
            Webcam
          </button>
          <button
            type="button"
            onClick={() => setTab('image')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg cursor-pointer ${tab === 'image' ? 'bg-white text-[#0a0a0a] font-semibold' : 'text-white/65 hover:text-white'}`}
          >
            <ImageUp className="w-3.5 h-3.5" />
            Image
          </button>
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg cursor-pointer ${tab === 'link' ? 'bg-white text-[#0a0a0a] font-semibold' : 'text-white/65 hover:text-white'}`}
          >
            <Link2 className="w-3.5 h-3.5" />
            Link
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        {tab === 'camera' && (
          <div className="space-y-3">
            <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black border border-white/10">
              <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              {cameraStatus === 'active' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-48 h-48 rounded-2xl border-2 border-emerald-400/80 shadow-[0_0_0_999px_rgba(0,0,0,0.4)]" />
                </div>
              )}
              {cameraStatus === 'starting' && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-white/60">
                  Starting camera…
                </div>
              )}
              {cameraStatus === 'unavailable' && (
                <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-white/50">
                  Camera unavailable. Switch to Image or Link above.
                </div>
              )}
            </div>
            {cameras.length > 1 && (
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="w-full rounded-lg bg-white/[0.06] border border-white/10 px-3 py-2 text-xs text-white"
              >
                <option value="">Default camera</option>
                {cameras.map((cam, i) => (
                  <option key={cam.deviceId} value={cam.deviceId} className="bg-[#111115]">
                    {cam.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {tab === 'image' && (
          <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/[0.03] hover:bg-white/[0.06] py-12 px-4 cursor-pointer text-center">
            <ImageUp className="w-6 h-6 text-white/70" />
            <span className="text-xs font-medium text-white">Select a QR code image or screenshot</span>
            <span className="text-[11px] text-white/45">Decoded locally — never uploaded</span>
            <input type="file" accept="image/*" onChange={(e) => void handleImageSelected(e)} className="hidden" />
          </label>
        )}

        {tab === 'link' && (
          <form onSubmit={handleLinkSubmit} className="space-y-3">
            <input
              type="text"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="eclune://sync/join?code=VRA8JQ&mode=worldwide&v=1"
              className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2.5 text-xs font-mono text-white placeholder:text-white/30 focus:outline-none focus:border-white/40"
              autoFocus
            />
            <button
              type="submit"
              className="w-full rounded-full bg-white text-[#0a0a0a] py-2 text-xs font-semibold hover:bg-white/90 cursor-pointer"
            >
              Join Room
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
