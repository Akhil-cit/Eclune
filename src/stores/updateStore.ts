import { create } from 'zustand';
import { addBreadcrumb } from '@/services/diagnostics/diagnosticsService';

export type UpdateLifecycleStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'ready'
  | 'installing'
  | 'restart-required'
  | 'error';

export interface DesktopUpdateState {
  status: UpdateLifecycleStatus;
  currentVersion: string;
  latestVersion: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  downloadSizeBytes: number | null;
  downloadedBytes: number;
  bytesPerSecond: number;
  percent: number;
  etaSeconds: number | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
  nativeUpdaterAvailable: boolean;
  releaseUrl: string | null;
}

interface UpdateStoreState extends DesktopUpdateState {
  autoDownload: boolean;
  notificationsEnabled: boolean;
  skippedVersion: string | null;
  snoozedUntil: number | null;
  sessionPromptDismissed: boolean;

  hydrate: () => Promise<void>;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installAndRestart: () => Promise<void>;
  setAutoDownload: (v: boolean) => void;
  setNotificationsEnabled: (v: boolean) => void;
  skipVersion: (version: string) => void;
  snoozeUpdate: (hours?: number) => void;
  dismissSessionPrompt: () => void;
}

const PREFS_KEY = 'eclune:update-prefs:v1';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as {
      autoDownload?: boolean;
      notificationsEnabled?: boolean;
      skippedVersion?: string | null;
      snoozedUntil?: number | null;
    };
  } catch {
    return {};
  }
}

function savePrefs(s: UpdateStoreState) {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        autoDownload: s.autoDownload,
        notificationsEnabled: s.notificationsEnabled,
        skippedVersion: s.skippedVersion,
        snoozedUntil: s.snoozedUntil,
      })
    );
  } catch {
    // ignore
  }
}

const saved = loadPrefs();
let unsubscribe: (() => void) | null = null;

export const useUpdateStore = create<UpdateStoreState>((set, get) => ({
  status: 'idle',
  currentVersion: '0.2.0',
  latestVersion: null,
  releaseDate: null,
  releaseNotes: null,
  downloadSizeBytes: null,
  downloadedBytes: 0,
  bytesPerSecond: 0,
  percent: 0,
  etaSeconds: null,
  lastCheckedAt: null,
  errorMessage: null,
  nativeUpdaterAvailable: false,
  releaseUrl: null,
  autoDownload: saved.autoDownload ?? false,
  notificationsEnabled: saved.notificationsEnabled ?? true,
  skippedVersion: saved.skippedVersion ?? null,
  snoozedUntil: saved.snoozedUntil ?? null,
  sessionPromptDismissed: false,

  hydrate: async () => {
    const api = window.electronAPI as
      | (typeof window.electronAPI & {
          getUpdateState?: () => Promise<DesktopUpdateState>;
          setUpdatePrefs?: (opts: { autoDownload?: boolean; notificationsEnabled?: boolean }) => Promise<boolean>;
          onUpdateState?: (cb: (s: DesktopUpdateState) => void) => () => void;
        })
      | undefined;

    if (!api) return;
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (api.onUpdateState) {
      unsubscribe = api.onUpdateState((next) => {
        if (next && typeof next === 'object') {
          set((prev) => ({ ...prev, ...(next as Partial<DesktopUpdateState>) }));
        }
      });
    }
    const s = get();
    await api.setUpdatePrefs?.({
      autoDownload: s.autoDownload,
      notificationsEnabled: s.notificationsEnabled,
    }).catch(() => {});

    if (api.getUpdateState) {
      try {
        const current = (await api.getUpdateState()) as Partial<DesktopUpdateState> | null;
        if (current && typeof current === 'object') {
          set((prev) => ({ ...prev, ...current }));
        }
      } catch {
        // ignore
      }
    }
  },

  checkForUpdates: async (manual = true) => {
    addBreadcrumb('update', `Checking for updates (manual=${manual})`);
    const api = window.electronAPI as
      | (typeof window.electronAPI & { checkForUpdates?: (manual: boolean) => Promise<DesktopUpdateState> })
      | undefined;
    if (!api?.checkForUpdates) return;
    set({ status: 'checking', errorMessage: null });
    const next = await api.checkForUpdates(manual);
    set((prev) => ({ ...prev, ...next }));
  },

  downloadUpdate: async () => {
    addBreadcrumb('update', 'Starting update download');
    const api = window.electronAPI as
      | (typeof window.electronAPI & { downloadUpdate?: () => Promise<DesktopUpdateState> })
      | undefined;
    if (!api?.downloadUpdate) return;
    const next = await api.downloadUpdate();
    set((prev) => ({ ...prev, ...next }));
  },

  installAndRestart: async () => {
    addBreadcrumb('update', 'Installing update and restarting');
    const api = window.electronAPI as
      | (typeof window.electronAPI & { installUpdate?: () => Promise<boolean> })
      | undefined;
    await api?.installUpdate?.();
  },

  setAutoDownload: (autoDownload) => {
    set({ autoDownload });
    savePrefs(get());
    const api = window.electronAPI as
      | (typeof window.electronAPI & {
          setUpdatePrefs?: (opts: { autoDownload?: boolean; notificationsEnabled?: boolean }) => Promise<boolean>;
        })
      | undefined;
    void api?.setUpdatePrefs?.({ autoDownload });
  },

  setNotificationsEnabled: (notificationsEnabled) => {
    set({ notificationsEnabled });
    savePrefs(get());
    const api = window.electronAPI as
      | (typeof window.electronAPI & {
          setUpdatePrefs?: (opts: { autoDownload?: boolean; notificationsEnabled?: boolean }) => Promise<boolean>;
        })
      | undefined;
    void api?.setUpdatePrefs?.({ notificationsEnabled });
  },

  skipVersion: (version) => {
    set({ skippedVersion: version, sessionPromptDismissed: true });
    savePrefs(get());
  },

  snoozeUpdate: (hours = 24) => {
    set({ snoozedUntil: Date.now() + hours * 3600 * 1000, sessionPromptDismissed: true });
    savePrefs(get());
  },

  dismissSessionPrompt: () => set({ sessionPromptDismissed: true }),
}));
