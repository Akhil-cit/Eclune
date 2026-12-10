export type ErrorCategory =
  | 'network'
  | 'audio-playback'
  | 'music-provider'
  | 'sync-session'
  | 'storage-backup'
  | 'update'
  | 'native-crash'
  | 'ui-render'
  | 'unknown';

export function redactSensitiveText(input: string): string {
  if (!input) return '';
  let out = input;
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._\-~+/]+=*/gi, '$1[REDACTED]');
  out = out.replace(
    /((?:authorization|cookie|set-cookie|token|access_token|refresh_token|api[_-]?key|secret|password|passwd)\s*[:=]\s*["']?)([^\s"',;}\r\n]+)/gi,
    '$1[REDACTED]'
  );
  out = out.replace(/([A-Za-z]:\\Users\\)([^\\\s"']+)/gi, '$1[USER]');
  out = out.replace(/(\/Users\/)([^/\s"']+)/g, '$1[USER]');
  out = out.replace(/(\/home\/)([^/\s"']+)/g, '$1[USER]');
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]');
  return out;
}

export function redactObject<T>(value: T): T {
  if (typeof value === 'string') {
    return redactSensitiveText(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      if (/^(token|password|secret|authorization|cookie|apiKey|accessToken|refreshToken)$/i.test(key)) {
        next[key] = '[REDACTED]';
      } else {
        next[key] = redactObject(val);
      }
    }
    return next as T;
  }
  return value;
}

export function classifyError(error: unknown, hint?: ErrorCategory): ErrorCategory {
  if (hint) return hint;
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (/network|fetch|timeout|econnrefused|enotfound|offline|http 5\d\d|http 4\d\d/.test(msg)) {
    return 'network';
  }
  if (/audio|media|decode|exoplayer|htmlmediaelement|playback|codec/.test(msg)) {
    return 'audio-playback';
  }
  if (/jiosaavn|youtube|itunes|lrclib|provider/.test(msg)) {
    return 'music-provider';
  }
  if (/sync|websocket|room|clock/.test(msg)) {
    return 'sync-session';
  }
  if (/storage|backup|json|quota|indexeddb|asyncstorage/.test(msg)) {
    return 'storage-backup';
  }
  if (/update|sha256|signature|installer|apk/.test(msg)) {
    return 'update';
  }
  if (/render|react|boundary|undefined is not/.test(msg)) {
    return 'ui-render';
  }
  return 'unknown';
}
