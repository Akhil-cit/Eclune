import { create } from 'zustand';
import {
  buildDiagnosticBundle,
  clearBreadcrumbs,
  type DiagnosticReportPayload,
} from '@/services/diagnostics/diagnosticsService';
import type { ErrorCategory } from '@/services/diagnostics/redaction';

export type CrashConsentMode = 'ask' | 'always' | 'never';

export interface PreviousCrashInfo {
  detected: boolean;
  reason: string;
  timestamp: string;
  processType?: string;
  message?: string;
  stack?: string;
  minidumpCount: number;
}

interface DiagnosticsState {
  consentMode: CrashConsentMode;
  includeDeviceInfo: boolean;
  includeRecentLogs: boolean;
  includePlaybackState: boolean;
  previousCrash: PreviousCrashInfo | null;
  crashPromptDismissed: boolean;
  pendingReports: DiagnosticReportPayload[];
  reportModalOpen: boolean;
  reportPresetCategory: ErrorCategory;
  reportPresetTitle: string;

  hydrate: () => Promise<void>;
  setConsentMode: (mode: CrashConsentMode) => void;
  setIncludeDeviceInfo: (v: boolean) => void;
  setIncludeRecentLogs: (v: boolean) => void;
  setIncludePlaybackState: (v: boolean) => void;
  dismissCrashPrompt: () => Promise<void>;
  openReportModal: (preset?: { category?: ErrorCategory; title?: string }) => void;
  closeReportModal: () => void;
  createAndQueueReport: (input: {
    category: ErrorCategory;
    severity: 'error' | 'warning' | 'feedback';
    title: string;
    description: string;
    stepsToReproduce?: string;
    error?: { name?: string; message?: string; stack?: string };
    playbackContext?: Record<string, unknown>;
  }) => Promise<DiagnosticReportPayload>;
  markReportExported: (id: string) => void;
  removePendingReport: (id: string) => void;
  clearAllDiagnostics: () => Promise<void>;
}

const STORAGE_KEY = 'eclune:diagnostics-prefs:v1';

function loadLocalPrefs(): Partial<DiagnosticsState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<DiagnosticsState>;
  } catch {
    return {};
  }
}

function saveLocalPrefs(state: DiagnosticsState): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        consentMode: state.consentMode,
        includeDeviceInfo: state.includeDeviceInfo,
        includeRecentLogs: state.includeRecentLogs,
        includePlaybackState: state.includePlaybackState,
        pendingReports: state.pendingReports.slice(-20),
      })
    );
  } catch {
    // ignore storage errors
  }
}

const initial = loadLocalPrefs();

export const useDiagnosticsStore = create<DiagnosticsState>((set, get) => ({
  consentMode: initial.consentMode ?? 'ask',
  includeDeviceInfo: initial.includeDeviceInfo ?? true,
  includeRecentLogs: initial.includeRecentLogs ?? true,
  includePlaybackState: initial.includePlaybackState ?? true,
  previousCrash: null,
  crashPromptDismissed: false,
  pendingReports: Array.isArray(initial.pendingReports) ? initial.pendingReports : [],
  reportModalOpen: false,
  reportPresetCategory: 'unknown',
  reportPresetTitle: '',

  hydrate: async () => {
    const api = window.electronAPI as
      | (typeof window.electronAPI & {
          getPreviousCrash?: () => Promise<PreviousCrashInfo | null>;
        })
      | undefined;
    if (!api?.getPreviousCrash) return;
    try {
      const crash = await api.getPreviousCrash();
      if (crash?.detected) {
        set({ previousCrash: crash, crashPromptDismissed: false });
      }
    } catch {
      // ignore
    }
  },

  setConsentMode: (consentMode) => {
    set({ consentMode });
    saveLocalPrefs(get());
  },

  setIncludeDeviceInfo: (includeDeviceInfo) => {
    set({ includeDeviceInfo });
    saveLocalPrefs(get());
  },

  setIncludeRecentLogs: (includeRecentLogs) => {
    set({ includeRecentLogs });
    saveLocalPrefs(get());
  },

  setIncludePlaybackState: (includePlaybackState) => {
    set({ includePlaybackState });
    saveLocalPrefs(get());
  },

  dismissCrashPrompt: async () => {
    set({ crashPromptDismissed: true, previousCrash: null });
    const api = window.electronAPI as
      | (typeof window.electronAPI & { clearPreviousCrash?: () => Promise<void> })
      | undefined;
    await api?.clearPreviousCrash?.().catch(() => {});
  },

  openReportModal: (preset) => {
    set({
      reportModalOpen: true,
      reportPresetCategory: preset?.category ?? 'unknown',
      reportPresetTitle: preset?.title ?? '',
    });
  },

  closeReportModal: () => set({ reportModalOpen: false }),

  createAndQueueReport: async (input) => {
    const s = get();
    const bundle = await buildDiagnosticBundle({
      ...input,
      includeDeviceInfo: s.includeDeviceInfo,
      includeRecentLogs: s.includeRecentLogs,
      includePlaybackState: s.includePlaybackState,
    });
    const next = [...s.pendingReports.slice(-19), bundle];
    set({ pendingReports: next });
    saveLocalPrefs(get());
    return bundle;
  },

  markReportExported: (id) => {
    set((s) => ({
      pendingReports: s.pendingReports.map((r) => (r.id === id ? { ...r, status: 'exported' } : r)),
    }));
    saveLocalPrefs(get());
  },

  removePendingReport: (id) => {
    set((s) => ({
      pendingReports: s.pendingReports.filter((r) => r.id !== id),
    }));
    saveLocalPrefs(get());
  },

  clearAllDiagnostics: async () => {
    clearBreadcrumbs();
    set({ pendingReports: [], previousCrash: null, crashPromptDismissed: true });
    saveLocalPrefs(get());
    const api = window.electronAPI as
      | (typeof window.electronAPI & { clearDiagnostics?: () => Promise<void> })
      | undefined;
    await api?.clearDiagnostics?.().catch(() => {});
  },
}));
