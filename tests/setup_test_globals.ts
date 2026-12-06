export const testGlobals = {
  storageMap: new Map<string, string>(),
  listeners: new Map<string, Array<(ev?: unknown) => void>>(),
  mediaSessionState: {
    metadata: null as unknown,
    playbackState: 'none',
    handlers: {} as Record<string, (...args: unknown[]) => void>,
    positionCleared: false,
  },
  audioPaused: false,
  audioHasSrc: false,
  audioCurrentTime: 42.5,
};

const fakeLocalStorage = {
  getItem: (k: string) => testGlobals.storageMap.get(k) ?? null,
  setItem: (k: string, v: string) => {
    testGlobals.storageMap.set(k, String(v));
  },
  removeItem: (k: string) => {
    testGlobals.storageMap.delete(k);
  },
  clear: () => testGlobals.storageMap.clear(),
};

class FakeAudio {
  crossOrigin = '';
  preload = '';
  volume = 1;
  playbackRate = 1;
  readyState = 4;
  error: { message: string } | null = null;
  private evs = new Map<string, Array<() => void>>();

  get paused() {
    return testGlobals.audioPaused;
  }
  get currentTime() {
    return testGlobals.audioCurrentTime;
  }
  set currentTime(v: number) {
    testGlobals.audioCurrentTime = v;
  }
  get duration() {
    return 200;
  }
  get src() {
    return testGlobals.audioHasSrc ? 'https://example.com/song.mp4' : '';
  }
  set src(v: string) {
    testGlobals.audioHasSrc = Boolean(v);
  }
  hasAttribute(name: string) {
    return name === 'src' ? testGlobals.audioHasSrc : false;
  }
  removeAttribute(name: string) {
    if (name === 'src') testGlobals.audioHasSrc = false;
  }
  load() {}
  async play() {
    testGlobals.audioPaused = false;
  }
  pause() {
    testGlobals.audioPaused = true;
  }
  addEventListener(type: string, fn: () => void) {
    const arr = this.evs.get(type) ?? [];
    arr.push(fn);
    this.evs.set(type, arr);
  }
}

Object.defineProperty(globalThis, 'localStorage', {
  value: fakeLocalStorage,
  configurable: true,
});
Object.defineProperty(globalThis, 'Audio', {
  value: FakeAudio,
  configurable: true,
});
Object.defineProperty(globalThis, 'MediaMetadata', {
  value: class {
    title: string;
    artist: string;
    album: string;
    artwork: unknown[];
    constructor(init: { title: string; artist: string; album: string; artwork: unknown[] }) {
      this.title = init.title;
      this.artist = init.artist;
      this.album = init.album;
      this.artwork = init.artwork;
    }
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'navigator', {
  value: {
    mediaSession: {
      get metadata() {
        return testGlobals.mediaSessionState.metadata;
      },
      set metadata(v: unknown) {
        testGlobals.mediaSessionState.metadata = v;
      },
      get playbackState() {
        return testGlobals.mediaSessionState.playbackState;
      },
      set playbackState(v: string) {
        testGlobals.mediaSessionState.playbackState = v;
      },
      setActionHandler(action: string, handler: (...args: unknown[]) => void) {
        testGlobals.mediaSessionState.handlers[action] = handler;
      },
      setPositionState(state?: unknown) {
        if (!state) testGlobals.mediaSessionState.positionCleared = true;
      },
    },
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'window', {
  value: {
    addEventListener(type: string, fn: (ev?: unknown) => void) {
      const arr = testGlobals.listeners.get(type) ?? [];
      arr.push(fn);
      testGlobals.listeners.set(type, arr);
    },
    removeEventListener() {},
  },
  configurable: true,
});
