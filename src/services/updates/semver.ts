export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '').split('+')[0];
  const [core, pre] = cleaned.split('-', 2);
  const parts = core.split('.');
  if (parts.length < 2 || parts.length > 3) return null;
  const major = Number(parts[0]);
  const minor = Number(parts[1]);
  const patch = parts.length === 3 ? Number(parts[2]) : 0;
  if (![major, minor, patch].every((n) => Number.isInteger(n) && n >= 0)) {
    return null;
  }
  const prerelease = pre ? pre.split('.').filter(Boolean) : [];
  return { major, minor, patch, prerelease };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ai = pa.prerelease[i];
    const bi = pb.prerelease[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const an = /^\d+$/.test(ai) ? Number(ai) : null;
    const bn = /^\d+$/.test(bi) ? Number(bi) : null;
    if (an !== null && bn !== null) {
      if (an !== bn) return an > bn ? 1 : -1;
    } else if (an !== null) {
      return -1;
    } else if (bn !== null) {
      return 1;
    } else if (ai !== bi) {
      return ai > bi ? 1 : -1;
    }
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareSemver(candidate, current) > 0;
}

const TRUSTED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

export function isTrustedReleaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && TRUSTED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export interface GithubReleaseAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
}

export interface GithubReleaseRecord {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  body?: string;
  html_url?: string;
  assets?: GithubReleaseAsset[];
}

export function selectBestCompatibleRelease(
  releases: GithubReleaseRecord[],
  currentVersion: string,
  platform: 'windows' | 'android',
  channel: 'stable' | 'beta' = 'stable'
): { release: GithubReleaseRecord; version: string; asset: GithubReleaseAsset } | null {
  let best: { release: GithubReleaseRecord; version: string; asset: GithubReleaseAsset } | null = null;

  for (const rel of releases) {
    if (rel.draft) continue;
    if (channel === 'stable' && rel.prerelease) continue;
    const rawTag = (rel.tag_name ?? '').trim();
    const parsed = parseSemver(rawTag);
    if (!parsed) continue;
    const version = rawTag.replace(/^v/i, '');
    if (!isNewerVersion(version, currentVersion)) continue;

    const asset = (rel.assets ?? []).find((a) => {
      const name = (a.name ?? '').toLowerCase();
      if (platform === 'android') return name.endsWith('.apk');
      return name.endsWith('.exe') && !name.includes('__uninstaller');
    });
    if (!asset?.browser_download_url || !isTrustedReleaseUrl(asset.browser_download_url)) {
      continue;
    }

    if (!best || compareSemver(version, best.version) > 0) {
      best = { release: rel, version, asset };
    }
  }

  return best;
}

export function buildCumulativeReleaseNotes(
  releases: GithubReleaseRecord[],
  fromVersion: string,
  toVersion: string,
  channel: 'stable' | 'beta' = 'stable'
): string {
  const relevant = releases
    .filter((r) => {
      if (r.draft) return false;
      if (channel === 'stable' && r.prerelease) return false;
      const v = (r.tag_name ?? '').replace(/^v/i, '');
      if (!parseSemver(v)) return false;
      return compareSemver(v, fromVersion) > 0 && compareSemver(v, toVersion) <= 0;
    })
    .sort((a, b) => {
      const va = (a.tag_name ?? '').replace(/^v/i, '');
      const vb = (b.tag_name ?? '').replace(/^v/i, '');
      return compareSemver(vb, va);
    });

  if (relevant.length <= 1) {
    return relevant[0]?.body ?? '';
  }

  return relevant
    .map((r) => {
      const tag = r.tag_name ?? '';
      return `### ${tag}\n${(r.body ?? '').trim()}`;
    })
    .join('\n\n');
}
