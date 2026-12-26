import { contextBridge, ipcRenderer } from 'electron';
import type {
  MiniPlayerAction,
  MiniPlayerStatePayload,
} from './miniPlayer';
import type {
  OverlayAudioFramePayload,
  OverlayWindowConfig,
} from './overlay';

export interface LrcDialogResult {
  filePath: string;
  content: string;
}

export interface PlaylistFileDialogResult {
  filePath: string;
  name: string;
  ext: string;
  content: string;
}

export interface FetchUrlOptions {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface FetchUrlResult {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  text: string;
}

export interface DisplayInfo {
  id: number;
  index: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  workArea: { x: number; y: number; width: number; height: number };
  primary: boolean;
}

const electronAPI = {
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized') as Promise<boolean>,
  setFullscreen: (fullscreen: boolean) =>
    ipcRenderer.invoke('window:setFullscreen', fullscreen) as Promise<boolean>,
  getDisplays: () =>
    ipcRenderer.invoke('display:list') as Promise<DisplayInfo[]>,
  openAudioFiles: () =>
    ipcRenderer.invoke('dialog:openAudioFiles') as Promise<string[]>,
  openAppleSong: (id: string, catalogUrl?: string) =>
    ipcRenderer.invoke('music:openAppleSong', id, catalogUrl) as Promise<boolean>,
  searchOfficialPlayer: (service: 'jiosaavn' | 'youtube', query: string) =>
    ipcRenderer.invoke('music:officialSearch', service, query) as Promise<boolean>,
  importLocalPlaylist: () =>
    ipcRenderer.invoke('dialog:importPlaylist') as Promise<{ name: string; paths: string[]; skipped: number } | null>,
  openPlaylistFile: () =>
    ipcRenderer.invoke('dialog:openPlaylistFile') as Promise<PlaylistFileDialogResult | null>,
  fetchUrl: (options: FetchUrlOptions) =>
    ipcRenderer.invoke('import:fetchUrl', options) as Promise<FetchUrlResult>,
  readLyricsSidecar: (audioPath: string) =>
    ipcRenderer.invoke('lyrics:readSidecar', audioPath) as Promise<string | null>,
  openLrcFile: () =>
    ipcRenderer.invoke('dialog:openLrcFile') as Promise<LrcDialogResult | null>,
  storageGet: <T = unknown>(key: string) =>
    ipcRenderer.invoke('storage:get', key) as Promise<T | null>,
  storageSet: (key: string, value: unknown) =>
    ipcRenderer.invoke('storage:set', key, value) as Promise<boolean>,
  openExternal: (url: string) =>
    ipcRenderer.invoke('shell:openExternal', url) as Promise<boolean>,

  // Overlay
  toggleOverlay: (enabled?: boolean, config?: Partial<OverlayWindowConfig>) =>
    ipcRenderer.invoke('overlay:toggle', enabled, config) as Promise<boolean>,
  setOverlayConfig: (config: Partial<OverlayWindowConfig>) =>
    ipcRenderer.invoke('overlay:setConfig', config) as Promise<boolean>,
  sendOverlayFrame: (frame: OverlayAudioFramePayload) => {
    ipcRenderer.send('overlay:sendAudioFrame', frame);
  },
  onOverlayFrame: (callback: (frame: OverlayAudioFramePayload) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      frame: OverlayAudioFramePayload
    ) => callback(frame);
    ipcRenderer.on('overlay:frame', handler);
    return () => {
      ipcRenderer.removeListener('overlay:frame', handler);
    };
  },
  onOverlayConfig: (callback: (config: OverlayWindowConfig) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      config: OverlayWindowConfig
    ) => callback(config);
    ipcRenderer.on('overlay:config', handler);
    return () => {
      ipcRenderer.removeListener('overlay:config', handler);
    };
  },
  onOverlayRecovery: (callback: (clickThrough: boolean) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      clickThrough: boolean
    ) => callback(clickThrough);
    ipcRenderer.on('overlay:recovery', handler);
    return () => {
      ipcRenderer.removeListener('overlay:recovery', handler);
    };
  },

  // Mini Player
  toggleMiniPlayer: (enabled?: boolean) =>
    ipcRenderer.invoke('mini:toggle', enabled) as Promise<boolean>,
  setMiniPlayerOpacity: (opacity: number) =>
    ipcRenderer.invoke('mini:setOpacity', opacity) as Promise<boolean>,
  sendMiniPlayerState: (state: MiniPlayerStatePayload) => {
    ipcRenderer.send('mini:sendState', state);
  },
  onMiniPlayerState: (callback: (state: MiniPlayerStatePayload) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      state: MiniPlayerStatePayload
    ) => callback(state);
    ipcRenderer.on('mini:state', handler);
    return () => {
      ipcRenderer.removeListener('mini:state', handler);
    };
  },
  sendMiniPlayerAction: (action: MiniPlayerAction) => {
    ipcRenderer.send('mini:action', action);
  },
  onMiniPlayerAction: (callback: (action: MiniPlayerAction) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      action: MiniPlayerAction
    ) => callback(action);
    ipcRenderer.on('mini:action', handler);
    return () => {
      ipcRenderer.removeListener('mini:action', handler);
    };
  },

  onMaximizeChange: (callback: (maximized: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, maximized: boolean) =>
      callback(maximized);
    ipcRenderer.on('maximize-change', handler);
    return () => {
      ipcRenderer.removeListener('maximize-change', handler);
    };
  },
  setThumbarPlaybackState: (isPlaying: boolean) =>
    ipcRenderer.send('thumbar-playback-state', isPlaying),
  onMediaKey: (callback: (key: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, key: string) =>
      callback(key);
    ipcRenderer.on('media-key', handler);
    return () => {
      ipcRenderer.removeListener('media-key', handler);
    };
  },
  platform: process.platform,
  startSyncHost: (opts: { code: string; name: string; isPrivate: boolean; permissionMode: string }) =>
    ipcRenderer.invoke('sync:start-host', opts),
  stopSyncHost: () => ipcRenderer.invoke('sync:stop-host'),
  broadcastSyncEvent: (json: string) => ipcRenderer.invoke('sync:broadcast', json),
  onSyncParticipantsUpdated: (cb: (participants: unknown[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, participants: unknown[]) => cb(participants);
    ipcRenderer.on('sync:participants-updated', handler);
    return () => ipcRenderer.removeListener('sync:participants-updated', handler);
  },
  onSyncRemoteEvent: (cb: (json: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, json: string) => cb(json);
    ipcRenderer.on('sync:remote-event', handler);
    return () => ipcRenderer.removeListener('sync:remote-event', handler);
  },
  getSyncRooms: () => ipcRenderer.invoke('sync:get-rooms'),
  onSyncRoomsUpdated: (cb: (rooms: unknown[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, rooms: unknown[]) => cb(rooms);
    ipcRenderer.on('sync:rooms-updated', handler);
    return () => ipcRenderer.removeListener('sync:rooms-updated', handler);
  },
  consumePendingSyncInvite: () => ipcRenderer.invoke('sync:consumePendingInvite') as Promise<string | null>,
  onSyncDeepLink: (cb: (url: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, url: string) => cb(url);
    ipcRenderer.on('sync:deepLink', handler);
    return () => ipcRenderer.removeListener('sync:deepLink', handler);
  },

  // Updates
  getUpdateState: () => ipcRenderer.invoke('update:getState'),
  checkForUpdates: (manual = true) => ipcRenderer.invoke('update:check', manual),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  setUpdatePrefs: (opts: { autoDownload?: boolean; notificationsEnabled?: boolean }) =>
    ipcRenderer.invoke('update:setPrefs', opts),
  onUpdateState: (cb: (state: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: unknown) => cb(state);
    ipcRenderer.on('update:state', handler);
    return () => ipcRenderer.removeListener('update:state', handler);
  },

  // Diagnostics & Crash Reporting
  logDiagnostic: (level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string, detail?: string) => {
    ipcRenderer.send('diag:log', level, scope, message, detail);
  },
  getPreviousCrash: () => ipcRenderer.invoke('diag:getPreviousCrash'),
  clearPreviousCrash: () => ipcRenderer.invoke('diag:clearPreviousCrash'),
  getDiagnosticSnapshot: () => ipcRenderer.invoke('diag:getSnapshot'),
  saveDiagnosticBundle: (json: string) => ipcRenderer.invoke('diag:saveBundle', json),
  clearDiagnostics: () => ipcRenderer.invoke('diag:clear'),
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

export type ElectronAPI = typeof electronAPI;
