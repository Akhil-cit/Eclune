import assert from 'node:assert/strict';

// Inline mirror/import checks using Node's native test assertions
// Run via: node --experimental-strip-types tests/updates_and_diagnostics.test.mjs

import {
  buildCumulativeReleaseNotes,
  compareSemver,
  isNewerVersion,
  isTrustedReleaseUrl,
  selectBestCompatibleRelease,
} from '../src/services/updates/semver.ts';
import { classifyError, redactObject, redactSensitiveText } from '../src/services/diagnostics/redaction.ts';

// 1. Semver comparison & downgrade rejection
assert.equal(compareSemver('0.2.1', '0.2.0'), 1);
assert.equal(compareSemver('0.2.10', '0.2.9'), 1);
assert.equal(compareSemver('0.10.0', '0.9.0'), 1);
assert.equal(compareSemver('1.0.0', '0.9.9'), 1);
assert.equal(compareSemver('1.0.0-beta', '1.0.0'), -1);
assert.equal(compareSemver('v0.2.0', '0.2.0'), 0);
assert.equal(compareSemver('0.2.0', '0.2.1'), -1);
assert.equal(compareSemver('0.2.0-beta.1', '0.2.0'), -1);
assert.equal(compareSemver('0.2.0-beta.2', '0.2.0-beta.1'), 1);
assert.equal(isNewerVersion('0.2.1', '0.2.0'), true);
assert.equal(isNewerVersion('0.1.9', '0.2.0'), false);
assert.equal(isNewerVersion('invalid', '0.2.0'), false);

// 1b. Direct-to-latest & skipped-version release selection
const mockReleases = [
  {
    tag_name: 'v0.2.5',
    draft: false,
    prerelease: false,
    body: 'Release 0.2.5',
    assets: [{ name: 'Eclune-Android-0.2.5.apk', browser_download_url: 'https://github.com/Akhil-cit/Eclune/releases/download/v0.2.5/Eclune-Android-0.2.5.apk', size: 100 }],
  },
  {
    tag_name: 'v0.2.9',
    draft: false,
    prerelease: true,
    body: 'Beta 0.2.9',
    assets: [{ name: 'Eclune-Android-0.2.9.apk', browser_download_url: 'https://github.com/Akhil-cit/Eclune/releases/download/v0.2.9/Eclune-Android-0.2.9.apk', size: 100 }],
  },
  {
    tag_name: 'v0.2.10',
    draft: false,
    prerelease: false,
    body: 'Release 0.2.10',
    assets: [{ name: 'Eclune-Android-0.2.10.apk', browser_download_url: 'https://github.com/Akhil-cit/Eclune/releases/download/v0.2.10/Eclune-Android-0.2.10.apk', size: 100 }],
  },
  {
    tag_name: 'v0.2.8',
    draft: false,
    prerelease: false,
    body: 'Release 0.2.8',
    assets: [{ name: 'Eclune.Setup.0.2.8.exe', browser_download_url: 'https://github.com/Akhil-cit/Eclune/releases/download/v0.2.8/Eclune.Setup.0.2.8.exe', size: 200 }],
  },
  {
    tag_name: 'v0.3.0',
    draft: true,
    prerelease: false,
    body: 'Draft 0.3.0',
    assets: [{ name: 'Eclune-Android-0.3.0.apk', browser_download_url: 'https://github.com/Akhil-cit/Eclune/releases/download/v0.3.0/Eclune-Android-0.3.0.apk', size: 100 }],
  },
];

// Out-of-order releases + prerelease/draft exclusion + skipped versions: 0.2.0 -> 0.2.10 directly
const bestAndroid = selectBestCompatibleRelease(mockReleases, '0.2.0', 'android', 'stable');
assert.equal(bestAndroid?.version, '0.2.10');
// Windows skips 0.2.10 (no .exe) and picks 0.2.8
const bestWin = selectBestCompatibleRelease(mockReleases, '0.2.0', 'windows', 'stable');
assert.equal(bestWin?.version, '0.2.8');
// Already on latest or newer -> null
assert.equal(selectBestCompatibleRelease(mockReleases, '0.2.10', 'android', 'stable'), null);
assert.equal(selectBestCompatibleRelease(mockReleases, '0.9.0', 'android', 'stable'), null);
// Cumulative notes across skipped versions
const cumNotes = buildCumulativeReleaseNotes(mockReleases, '0.2.0', '0.2.10', 'stable');
assert.equal(cumNotes.includes('0.2.10'), true);
assert.equal(cumNotes.includes('0.2.5'), true);
assert.equal(cumNotes.includes('0.2.9'), false);

// 2. Trusted release URL enforcement (anti-tamper / HTTPS-only)
assert.equal(isTrustedReleaseUrl('https://github.com/Akhil-cit/Eclune/releases/download/v0.2.1/Eclune.Setup.0.2.1.exe'), true);
assert.equal(isTrustedReleaseUrl('https://objects.githubusercontent.com/github-production-release-asset/foo.apk'), true);
assert.equal(isTrustedReleaseUrl('http://github.com/Akhil-cit/Eclune/releases'), false);
assert.equal(isTrustedReleaseUrl('https://evil.example.com/Eclune.exe'), false);
assert.equal(isTrustedReleaseUrl('not-a-url'), false);

// 3. Redaction & PII stripping
const dirty = 'Authorization: Bearer secretToken12345 user=C:\\Users\\akhil\\Music\\song.mp3 email=test@example.com cookie=abc123';
const clean = redactSensitiveText(dirty);
assert.equal(clean.includes('secretToken12345'), false);
assert.equal(clean.includes('akhil'), false);
assert.equal(clean.includes('test@example.com'), false);
assert.equal(clean.includes('abc123'), false);

const redactedObj = redactObject({
  token: 'my-secret',
  nested: { path: 'C:\\Users\\dell\\Desktop\\file.json', ok: true },
});
assert.equal(redactedObj.token, '[REDACTED]');
assert.equal(redactedObj.nested.path.includes('dell'), false);
assert.equal(redactedObj.nested.ok, true);

// 4. Error classification
assert.equal(classifyError(new Error('HTTP 503 Service Unavailable')), 'network');
assert.equal(classifyError(new Error('ExoPlayer decode failed')), 'audio-playback');
assert.equal(classifyError(new Error('SHA256 mismatch on APK')), 'update');

console.log('ALL_UPDATE_AND_DIAGNOSTICS_UNIT_TESTS_PASSED');
