import { useEffect, useState } from 'react';
import { AlertTriangle, Bug, Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import { useDiagnosticsStore } from '@/stores/diagnosticsStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { ErrorCategory } from '@/services/diagnostics/redaction';
import type { DiagnosticReportPayload } from '@/services/diagnostics/diagnosticsService';

const CATEGORIES: { value: ErrorCategory; label: string }[] = [
  { value: 'audio-playback', label: 'Audio Playback' },
  { value: 'music-provider', label: 'Search / Music Provider' },
  { value: 'sync-session', label: 'Music Sync' },
  { value: 'update', label: 'App Updates' },
  { value: 'storage-backup', label: 'Library / Backup' },
  { value: 'ui-render', label: 'UI / Navigation' },
  { value: 'native-crash', label: 'Crash / Freeze' },
  { value: 'network', label: 'Network' },
  { value: 'unknown', label: 'Other' },
];

export function CrashRecoveryBanner() {
  const previousCrash = useDiagnosticsStore((s) => s.previousCrash);
  const crashPromptDismissed = useDiagnosticsStore((s) => s.crashPromptDismissed);
  const dismissCrashPrompt = useDiagnosticsStore((s) => s.dismissCrashPrompt);
  const openReportModal = useDiagnosticsStore((s) => s.openReportModal);

  if (!previousCrash?.detected || crashPromptDismissed) return null;

  return (
    <div
      data-testid="crash-recovery-banner"
      className="mx-4 mt-3 mb-1 rounded-2xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 flex items-center justify-between gap-4"
    >
      <div className="flex items-center gap-3 min-w-0">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <div className="min-w-0">
          <p className="text-xs font-medium text-white">
            Eclune closed unexpectedly during the previous session
          </p>
          <p className="text-[11px] text-white/60 truncate">
            {previousCrash.reason}
            {previousCrash.minidumpCount > 0 ? ` • ${previousCrash.minidumpCount} local minidump(s)` : ''}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            openReportModal({
              category: 'native-crash',
              title: `Unexpected shutdown: ${previousCrash.reason}`,
            });
          }}
          className="px-3 py-1.5 rounded-lg bg-white text-[#0a0a0a] text-xs font-medium hover:bg-white/90 transition-colors cursor-pointer"
        >
          Review &amp; Report
        </button>
        <button
          type="button"
          onClick={() => void dismissCrashPrompt()}
          className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Dismiss crash notice"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function ReportProblemModal() {
  const open = useDiagnosticsStore((s) => s.reportModalOpen);
  const presetCategory = useDiagnosticsStore((s) => s.reportPresetCategory);
  const presetTitle = useDiagnosticsStore((s) => s.reportPresetTitle);
  const previousCrash = useDiagnosticsStore((s) => s.previousCrash);
  const closeReportModal = useDiagnosticsStore((s) => s.closeReportModal);
  const createAndQueueReport = useDiagnosticsStore((s) => s.createAndQueueReport);
  const markReportExported = useDiagnosticsStore((s) => s.markReportExported);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [category, setCategory] = useState<ErrorCategory>(presetCategory);
  const [title, setTitle] = useState(presetTitle);
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [generated, setGenerated] = useState<DiagnosticReportPayload | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCategory(presetCategory);
      setTitle(presetTitle);
      setGenerated(null);
      setSavedName(null);
      setCopied(false);
    }
  }, [open, presetCategory, presetTitle]);

  if (!open) return null;

  const handleGenerate = async () => {
    const bundle = await createAndQueueReport({
      category,
      severity: category === 'native-crash' ? 'error' : 'feedback',
      title: title.trim() || `Problem report (${category})`,
      description: description.trim() || 'User-submitted diagnostic report.',
      stepsToReproduce: steps.trim() || undefined,
      error: previousCrash?.detected
        ? {
            name: previousCrash.processType ?? 'Crash',
            message: previousCrash.message ?? previousCrash.reason,
            stack: previousCrash.stack,
          }
        : undefined,
      playbackContext: {
        hasTrack: Boolean(currentTrack),
        isPlaying,
      },
    });
    setGenerated(bundle);
  };

  const handleExportFile = async () => {
    if (!generated) return;
    const api = window.electronAPI as
      | (typeof window.electronAPI & { saveDiagnosticBundle?: (json: string) => Promise<string | null> })
      | undefined;
    const fileName = await api?.saveDiagnosticBundle?.(JSON.stringify(generated, null, 2));
    if (fileName) {
      markReportExported(generated.id);
      setSavedName(fileName);
    }
  };

  const handleCopy = async () => {
    if (!generated) return;
    await navigator.clipboard.writeText(JSON.stringify(generated, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenGithubIssue = () => {
    const issueTitle = encodeURIComponent(title.trim() || `[Bug] ${category}`);
    const issueBody = encodeURIComponent(
      `### Description\n${description.trim() || 'N/A'}\n\n### Steps to Reproduce\n${steps.trim() || 'N/A'}\n\n### Environment\n- App: Eclune Desktop\n- Category: ${category}\n`
    );
    const url = `https://github.com/Akhil-cit/Eclune/issues/new?title=${issueTitle}&body=${issueBody}`;
    void window.electronAPI?.openExternal?.(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
      <div
        data-testid="report-problem-modal"
        className="w-full max-w-xl rounded-2xl bg-[#111114] border border-white/10 p-6 space-y-4 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Bug className="w-5 h-5 text-white/80" />
            <h2 className="text-base font-semibold text-white">Report a Problem</h2>
          </div>
          <button
            type="button"
            onClick={closeReportModal}
            className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close report modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-white/55">
          Reports are redacted to remove tokens, user paths, and personal audio file paths before export.
        </p>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-white/60 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ErrorCategory)}
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value} className="bg-[#111114]">
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-white/60 mb-1">Summary</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short summary of what happened"
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-white/60 mb-1">What happened?</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the issue..."
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none resize-none"
            />
          </div>

          <div>
            <label className="block text-xs text-white/60 mb-1">Steps to reproduce (optional)</label>
            <textarea
              rows={2}
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              placeholder="1. Open... 2. Click..."
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none resize-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            className="px-4 py-2 rounded-xl bg-white text-[#0a0a0a] text-xs font-medium hover:bg-white/90 cursor-pointer"
          >
            Generate Redacted Bundle
          </button>
          <button
            type="button"
            onClick={handleOpenGithubIssue}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white/85 hover:bg-white/10 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            GitHub Issue
          </button>
          {generated && (
            <button
              type="button"
              onClick={() => setShowPreview((p) => !p)}
              className="px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white/75 hover:bg-white/10 cursor-pointer"
            >
              {showPreview ? 'Hide Preview' : 'Preview Bundle'}
            </button>
          )}
        </div>

        {generated && (
          <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-emerald-400 font-medium">
                Bundle ready ({generated.id})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 text-xs text-white hover:bg-white/15 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportFile()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 text-xs text-white hover:bg-white/15 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save JSON
                </button>
              </div>
            </div>
            {savedName && (
              <p className="text-[11px] text-emerald-400/90">Saved diagnostic bundle: {savedName}</p>
            )}
            {showPreview && (
              <pre className="text-[11px] font-mono text-white/70 bg-black/40 rounded-lg p-2.5 max-h-44 overflow-auto">
                {JSON.stringify(generated, null, 2)}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
