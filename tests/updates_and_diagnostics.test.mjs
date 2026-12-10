import assert from 'node:assert/strict';

// Inline mirror/import checks using Node's native test assertions
// Run via: node --experimental-strip-types tests/updates_and_diagnostics.test.mjs

import { compareSemver, isNewerVersion, isTrustedReleaseUrl } from '../src/services/updates/semver.ts';
import { classifyError, redactObject, redactSensitiveText } from '../src/services/diagnostics/redaction.ts';

// 1. Semver comparison & downgrade rejection
assert.equal(compareSemver('0.2.1', '0.2.0'), 1);
assert.equal(compareSemver('v0.2.0', '0.2.0'), 0);
assert.equal(compareSemver('0.2.0', '0.2.1'), -1);
assert.equal(compareSemver('0.2.0-beta.1', '0.2.0'), -1);
assert.equal(compareSemver('0.2.0-beta.2', '0.2.0-beta.1'), 1);
assert.equal(isNewerVersion('0.2.1', '0.2.0'), true);
assert.equal(isNewerVersion('0.1.9', '0.2.0'), false);
assert.equal(isNewerVersion('invalid', '0.2.0'), false);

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
