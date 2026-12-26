import type { SyncTransportMode } from './syncProtocol';

const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;

export const INVITE_PROTOCOL_VERSION = 1;
export const INVITE_SCHEME = 'eclune:';
export const INVITE_HOST = 'sync';
export const INVITE_PATH = '/join';

const ALLOWED_QUERY_KEYS = new Set(['code', 'mode', 'v']);

export interface ParsedSyncInvite {
  ok: true;
  code: string;
  mode: SyncTransportMode;
  version: number;
  url: string;
}

export interface RejectedSyncInvite {
  ok: false;
  error:
    | 'empty'
    | 'not-eclune'
    | 'invalid-path'
    | 'unsupported-version'
    | 'invalid-code'
    | 'invalid-mode'
    | 'unexpected-param'
    | 'malformed';
  message: string;
}

export type SyncInviteParseResult = ParsedSyncInvite | RejectedSyncInvite;

/**
 * Builds the canonical, minimal, versioned Eclune room invitation link.
 * Never embeds host tokens, credentials, stream URLs, or arbitrary server URLs.
 */
export function buildSyncInviteUrl(code: string, mode: SyncTransportMode): string {
  const cleanCode = code.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(cleanCode)) {
    throw new Error('Invalid room code format.');
  }
  const cleanMode: SyncTransportMode = mode === 'lan' ? 'lan' : 'worldwide';
  return `eclune://sync/join?code=${cleanCode}&mode=${cleanMode}&v=${INVITE_PROTOCOL_VERSION}`;
}

/**
 * Strictly validates an Eclune invitation deep link or QR payload.
 * Rejects non-Eclune QR codes, unsupported versions, invalid room codes,
 * unexpected/untrusted query parameters (e.g., server URLs or tokens), and malformed strings.
 */
export function parseSyncInvite(rawInput: string): SyncInviteParseResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'empty', message: 'Invitation link is empty.' };
  }

  let scheme = '';
  let authority = '';
  let path = '';
  let search = '';

  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'not-eclune',
      message: 'This QR code or link is not a valid Eclune room invitation.',
    };
  }

  scheme = match[1].toLowerCase();
  authority = match[2].toLowerCase();
  path = match[3].replace(/\/+$/, '') || '/';
  search = match[4] || '';

  if (scheme !== INVITE_SCHEME) {
    return {
      ok: false,
      error: 'not-eclune',
      message: 'Unsupported link scheme. Scan an Eclune room QR code.',
    };
  }

  if (authority !== INVITE_HOST || path !== INVITE_PATH) {
    return {
      ok: false,
      error: 'invalid-path',
      message: 'Unsupported Eclune invitation link format.',
    };
  }

  const params = new Map<string, string>();
  if (search) {
    for (const pair of search.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      if (eq < 0) {
        return { ok: false, error: 'malformed', message: 'Malformed invitation parameters.' };
      }
      let key: string;
      let val: string;
      try {
        key = decodeURIComponent(pair.slice(0, eq)).toLowerCase();
        val = decodeURIComponent(pair.slice(eq + 1));
      } catch {
        return { ok: false, error: 'malformed', message: 'Malformed invitation encoding.' };
      }
      if (!ALLOWED_QUERY_KEYS.has(key)) {
        return {
          ok: false,
          error: 'unexpected-param',
          message: 'Invitation contains unexpected or untrusted parameters.',
        };
      }
      if (params.has(key)) {
        return { ok: false, error: 'malformed', message: 'Duplicate invitation parameter.' };
      }
      params.set(key, val);
    }
  }

  const versionRaw = params.get('v');
  if (versionRaw !== String(INVITE_PROTOCOL_VERSION)) {
    return {
      ok: false,
      error: 'unsupported-version',
      message: 'This invitation version is not supported. Update Eclune and try again.',
    };
  }

  const code = (params.get('code') || '').trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(code)) {
    return {
      ok: false,
      error: 'invalid-code',
      message: 'Invalid room code in invitation.',
    };
  }

  const modeRaw = (params.get('mode') || '').trim().toLowerCase();
  if (modeRaw !== 'worldwide' && modeRaw !== 'lan') {
    return {
      ok: false,
      error: 'invalid-mode',
      message: 'Invalid room mode in invitation.',
    };
  }

  const mode: SyncTransportMode = modeRaw;
  return {
    ok: true,
    code,
    mode,
    version: INVITE_PROTOCOL_VERSION,
    url: buildSyncInviteUrl(code, mode),
  };
}
