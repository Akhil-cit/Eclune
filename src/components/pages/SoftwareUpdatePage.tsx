import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import { useUpdateStore } from '@/stores/updateStore';

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="text-white font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="px-1 py-0.5 rounded bg-white/10 text-white font-mono text-[11px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function MarkdownNotes({ markdown }: { markdown: string }) {
  const [expanded, setExpanded] = useState(false);
  const lines = markdown.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const needsClamp = lines.length > 6;
  const visible = expanded || !needsClamp ? lines : lines.slice(0, 6);

  return (
    <div className="space-y-2 text-xs text-white/65 leading-relaxed">
      {visible.map((line, i) => {
        const trimmed = line.trim();
        if (/^#{1,3}\s+/.test(trimmed)) {
          return (
            <h3 key={i} className="text-sm font-semibold text-white pt-1">
              {trimmed.replace(/^#{1,3}\s+/, '')}
            </h3>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2">
              <span className="text-emerald-400 mt-0.5">•</span>
              <span>{renderInlineMarkdown(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(trimmed)}</p>;
      })}
      {needsClamp && (
        <button
          type="button"
          onClick={() => setExpanded((p) => !p)}
          className="text-xs font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer pt-1"
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}

export function SoftwareUpdatePage() {
  const navigate = useNavigate();
  const s = useUpdateStore();

  const isBusy = s.status === 'checking' || s.status === 'downloading' || s.status === 'verifying';

  return (
    <div className="min-h-full px-6 sm:px-8 py-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 text-xs text-white/65 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <span className="text-xs font-mono text-white/45">
          v{s.currentVersion} • stable
        </span>
      </div>

      {/* Hero Status Card */}
      <section className="rounded-2xl bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] p-6 space-y-5">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
            {s.status === 'up-to-date' ? (
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            ) : s.status === 'error' ? (
              <XCircle className="w-6 h-6 text-red-400" />
            ) : (
              <Sparkles className="w-6 h-6 text-indigo-300" />
            )}
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">
              {s.status === 'checking' && 'Checking for updates...'}
              {s.status === 'idle' && `Eclune v${s.currentVersion}`}
              {s.status === 'up-to-date' && 'Eclune is up to date'}
              {s.status === 'available' && `Eclune v${s.latestVersion ?? ''} is available`}
              {s.status === 'downloading' && `Downloading v${s.latestVersion ?? ''} (${s.percent}%)`}
              {s.status === 'verifying' && 'Verifying update...'}
              {s.status === 'ready' && `Ready to install v${s.latestVersion ?? ''}`}
              {s.status === 'installing' && 'Installing update and restarting...'}
              {s.status === 'error' && (s.errorMessage || 'Update check failed')}
            </h1>
            <p className="text-xs text-white/50 mt-0.5">
              {s.lastCheckedAt
                ? `Last checked: ${new Date(s.lastCheckedAt).toLocaleString()}`
                : 'Not checked yet this session'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
            <p className="text-white/45">Installed</p>
            <p className="text-white font-semibold mt-0.5">v{s.currentVersion}</p>
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
            <p className="text-white/45">Available</p>
            <p className="text-white font-semibold mt-0.5">
              {s.latestVersion ? `v${s.latestVersion}` : `v${s.currentVersion}`}
            </p>
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
            <p className="text-white/45">Download Size</p>
            <p className="text-white font-semibold mt-0.5">
              {s.downloadSizeBytes ? `${(s.downloadSizeBytes / (1024 * 1024)).toFixed(1)} MB` : '—'}
            </p>
          </div>
        </div>

        {s.status === 'downloading' && (
          <div className="space-y-2">
            <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all"
                style={{ width: `${Math.min(100, Math.max(2, s.percent))}%` }}
              />
            </div>
            <p className="text-xs text-white/55">
              {(s.downloadedBytes / (1024 * 1024)).toFixed(1)} MB
              {s.downloadSizeBytes ? ` / ${(s.downloadSizeBytes / (1024 * 1024)).toFixed(1)} MB` : ''}
              {s.bytesPerSecond > 0 ? ` • ${(s.bytesPerSecond / (1024 * 1024)).toFixed(2)} MB/s` : ''}
              {s.etaSeconds !== null ? ` • ~${s.etaSeconds}s left` : ''}
            </p>
          </div>
        )}

        {s.status === 'ready' && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 flex items-center gap-3 text-xs text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Update verified. Restart &amp; Update will apply the new version without affecting your library.</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void s.checkForUpdates(true)}
            disabled={isBusy}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${s.status === 'checking' ? 'animate-spin' : ''}`} />
            Check for Updates
          </Button>

          {(s.status === 'available' || s.status === 'error') && s.nativeUpdaterAvailable && (
            <Button size="sm" onClick={() => void s.downloadUpdate()}>
              <Download className="w-3.5 h-3.5" />
              {s.status === 'error' ? 'Retry Download' : 'Download Update'}
            </Button>
          )}

          {s.status === 'available' && !s.nativeUpdaterAvailable && s.releaseUrl && (
            <Button size="sm" onClick={() => void window.electronAPI?.openExternal?.(s.releaseUrl!)}>
              <Download className="w-3.5 h-3.5" />
              Open Release Page
            </Button>
          )}

          {s.status === 'ready' && (
            <Button size="sm" onClick={() => void s.installAndRestart()}>
              Restart &amp; Update
            </Button>
          )}
        </div>
      </section>

      {/* What's New */}
      {s.releaseNotes && (
        <section className="rounded-2xl bg-white/[0.04] backdrop-blur-xl border border-white/[0.08] p-6 space-y-3">
          <h2 className="text-sm font-semibold text-white">What&apos;s New</h2>
          <MarkdownNotes markdown={s.releaseNotes} />
        </section>
      )}
    </div>
  );
}

export default SoftwareUpdatePage;
