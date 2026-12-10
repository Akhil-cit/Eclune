import { app, BrowserWindow, Notification } from 'electron';
import { existsSync } from 'fs';
import { join } from 'path';
import { autoUpdater, type UpdateInfo, type ProgressInfo } from 'electron-updater';
import { writeMainLog } from './diagnostics';
import { isNewerVersion, isTrustedReleaseUrl } from '../src/services/updates/semver';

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

const GITHUB_LATEST_RELEASE_URL = 'https://api.github.com/repos/Akhil-cit/Eclune/releases/latest';
const CHECK_THROTTLE_MS = 10 * 60 * 1000;
const PERIODIC_CHECK_MS = 6 * 60 * 60 * 1000;

let state: DesktopUpdateState = {
  status: 'idle',
  currentVersion: app.getVersion(),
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
};

let checkInFlight: Promise<DesktopUpdateState> | null = null;
let lastCheckMs = 0;
let cachedEtag: string | null = null;
let autoDownloadPref = false;
let notificationsEnabledPref = true;
let backoffFailures = 0;
let periodicTimer: NodeJS.Timeout | null = null;
let targetWindowGetter: () => BrowserWindow | null = () => null;

function emitState(): void {
  const win = targetWindowGetter();
  if (win && !win.isDestroyed()) {
    win.webContents.send('update:state', state);
  }
}

function setState(patch: Partial<DesktopUpdateState>): DesktopUpdateState {
  state = { ...state, ...patch };
  emitState();
  return state;
}

function hasNativeUpdaterConfig(): boolean {
  if (!app.isPackaged) return false;
  return existsSync(join(process.resourcesPath, 'app-update.yml'));
}

function normalizeReleaseNotes(notes: UpdateInfo['releaseNotes']): string | null {
  if (!notes) return null;
  if (typeof notes === 'string') return notes;
  if (Array.isArray(notes)) {
    return notes.map((n) => (typeof n === 'string' ? n : n.note ?? '')).filter(Boolean).join('\n\n');
  }
  return null;
}

function notifyUpdateAvailable(version: string): void {
  if (!notificationsEnabledPref || !Notification.isSupported()) return;
  try {
    const n = new Notification({
      title: 'Eclune Update Available',
      body: `Eclune v${version} is ready to download in Settings → About & Updates.`,
    });
    n.show();
  } catch {
    // ignore OS notification failure
  }
}

export function getDesktopUpdateState(): DesktopUpdateState {
  return state;
}

export function setUpdaterPreferences(opts: { autoDownload?: boolean; notificationsEnabled?: boolean }): void {
  if (typeof opts.autoDownload === 'boolean') {
    autoDownloadPref = opts.autoDownload;
    autoUpdater.autoDownload = opts.autoDownload;
  }
  if (typeof opts.notificationsEnabled === 'boolean') {
    notificationsEnabledPref = opts.notificationsEnabled;
  }
}

export function initDesktopUpdater(getWindow: () => BrowserWindow | null): void {
  targetWindowGetter = getWindow;
  const nativeAvailable = hasNativeUpdaterConfig();
  setState({
    currentVersion: app.getVersion(),
    nativeUpdaterAvailable: nativeAvailable,
  });

  autoUpdater.autoDownload = autoDownloadPref;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    setState({ status: 'checking', errorMessage: null });
  });

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    const size = info.files?.reduce((acc, f) => acc + (f.size ?? 0), 0) || null;
    setState({
      status: 'available',
      latestVersion: info.version,
      releaseDate: info.releaseDate ?? null,
      releaseNotes: normalizeReleaseNotes(info.releaseNotes),
      downloadSizeBytes: size,
      lastCheckedAt: new Date().toISOString(),
      errorMessage: null,
    });
    notifyUpdateAvailable(info.version);
  });

  autoUpdater.on('update-not-available', (info: UpdateInfo) => {
    setState({
      status: 'up-to-date',
      latestVersion: info.version ?? app.getVersion(),
      lastCheckedAt: new Date().toISOString(),
      errorMessage: null,
    });
  });

  autoUpdater.on('download-progress', (progress: ProgressInfo) => {
    const remaining = Math.max(0, progress.total - progress.transferred);
    const eta = progress.bytesPerSecond > 0 ? Math.round(remaining / progress.bytesPerSecond) : null;
    setState({
      status: 'downloading',
      downloadedBytes: progress.transferred,
      downloadSizeBytes: progress.total || state.downloadSizeBytes,
      bytesPerSecond: progress.bytesPerSecond,
      percent: Math.round(progress.percent * 10) / 10,
      etaSeconds: eta,
    });
  });

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    setState({
      status: 'ready',
      latestVersion: info.version,
      percent: 100,
      bytesPerSecond: 0,
      etaSeconds: 0,
      errorMessage: null,
    });
  });

  autoUpdater.on('error', (err) => {
    writeMainLog('WARN', 'updater', 'electron-updater error', err);
    setState({
      status: 'error',
      errorMessage: err?.message || 'Update check failed.',
      lastCheckedAt: new Date().toISOString(),
    });
  });

  // Non-blocking startup check (3s after ready) + periodic 6h check
  setTimeout(() => {
    void checkForDesktopUpdates(false);
  }, 3000);

  if (periodicTimer) clearInterval(periodicTimer);
  periodicTimer = setInterval(() => {
    void checkForDesktopUpdates(false);
  }, PERIODIC_CHECK_MS);
}

async function checkViaGithubApi(manual: boolean): Promise<DesktopUpdateState> {
  const now = Date.now();
  const minDelay = manual ? 0 : CHECK_THROTTLE_MS * Math.pow(2, Math.min(backoffFailures, 4));
  if (!manual && now - lastCheckMs < minDelay) {
    return state;
  }

  setState({ status: 'checking', errorMessage: null });
  lastCheckMs = now;

  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `Eclune/${app.getVersion()}`,
    };
    if (cachedEtag) {
      headers['If-None-Match'] = cachedEtag;
    }

    const res = await fetch(GITHUB_LATEST_RELEASE_URL, { headers });
    if (res.status === 304) {
      backoffFailures = 0;
      return setState({
        status: state.latestVersion && isNewerVersion(state.latestVersion, app.getVersion()) ? 'available' : 'up-to-date',
        lastCheckedAt: new Date().toISOString(),
        errorMessage: null,
      });
    }

    if (res.status === 404) {
      backoffFailures = 0;
      return setState({
        status: 'up-to-date',
        latestVersion: app.getVersion(),
        lastCheckedAt: new Date().toISOString(),
        errorMessage: null,
      });
    }

    if (!res.ok) {
      throw new Error(`GitHub Releases returned HTTP ${res.status}`);
    }

    const etag = res.headers.get('etag');
    if (etag) cachedEtag = etag;
    backoffFailures = 0;

    const data = (await res.json()) as {
      tag_name?: string;
      published_at?: string;
      body?: string;
      html_url?: string;
      assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
    };

    const tag = (data.tag_name ?? '').replace(/^v/i, '');
    const exeAsset = data.assets?.find((a) => a.name?.toLowerCase().endsWith('.exe'));
    const trustedUrl =
      exeAsset?.browser_download_url && isTrustedReleaseUrl(exeAsset.browser_download_url)
        ? exeAsset.browser_download_url
        : data.html_url && isTrustedReleaseUrl(data.html_url)
          ? data.html_url
          : null;

    if (tag && isNewerVersion(tag, app.getVersion())) {
      const next = setState({
        status: 'available',
        latestVersion: tag,
        releaseDate: data.published_at ?? null,
        releaseNotes: data.body ?? null,
        downloadSizeBytes: exeAsset?.size ?? null,
        releaseUrl: trustedUrl,
        lastCheckedAt: new Date().toISOString(),
        errorMessage: null,
      });
      notifyUpdateAvailable(tag);
      return next;
    }

    return setState({
      status: 'up-to-date',
      latestVersion: tag || app.getVersion(),
      releaseDate: data.published_at ?? null,
      releaseNotes: data.body ?? null,
      releaseUrl: trustedUrl,
      lastCheckedAt: new Date().toISOString(),
      errorMessage: null,
    });
  } catch (err) {
    backoffFailures += 1;
    writeMainLog('WARN', 'updater', 'GitHub release check failed', err);
    return setState({
      status: 'error',
      errorMessage: err instanceof Error ? err.message : 'Unable to check for updates.',
      lastCheckedAt: new Date().toISOString(),
    });
  }
}

export async function checkForDesktopUpdates(manual = true): Promise<DesktopUpdateState> {
  if (checkInFlight) return checkInFlight;
  checkInFlight = (async () => {
    try {
      if (hasNativeUpdaterConfig()) {
        await autoUpdater.checkForUpdates();
        return state;
      }
      return await checkViaGithubApi(manual);
    } finally {
      checkInFlight = null;
    }
  })();
  return checkInFlight;
}

export async function downloadDesktopUpdate(): Promise<DesktopUpdateState> {
  if (!hasNativeUpdaterConfig()) {
    return setState({
      status: 'error',
      errorMessage: 'In-app NSIS download requires a packaged Eclune release build.',
    });
  }
  try {
    setState({ status: 'downloading', percent: 0, downloadedBytes: 0, errorMessage: null });
    await autoUpdater.downloadUpdate();
    return state;
  } catch (err) {
    return setState({
      status: 'error',
      errorMessage: err instanceof Error ? err.message : 'Update download failed.',
    });
  }
}

export function installDesktopUpdateAndRestart(): boolean {
  if (state.status !== 'ready') return false;
  setState({ status: 'installing' });
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return true;
}
