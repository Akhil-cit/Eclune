import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-sync-engine-test-'));
const outfile = path.join(tmpDir, 'syncEngine.mjs');
await esbuild.build({
  entryPoints: ['src/services/sync/syncEngine.ts'],
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  target: 'es2022',
  outfile,
});

const {
  ClockSynchronizer,
  SmoothDriftController,
  buildWsUrlFromHttp,
  computeDriftAction,
  verifySameRecording,
} = await import(pathToFileURL(outfile).href);

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ClockSynchronizer rejects high-RTT outliers and locks offset', () => {
  const sync = new ClockSynchronizer();
  const baseServer = 1_700_000_000_000;
  for (let i = 0; i < 6; i++) {
    const t0 = 1000 + i * 200;
    const t1 = baseServer + t0 + 10;
    const t2 = t1 + 1;
    const t3 = t0 + 21;
    sync.recordPong(t0, t1, t2, t3);
  }
  sync.recordPong(5000, baseServer + 5400, baseServer + 5401, 5500);

  assert.equal(sync.isLocked(), true);
  assert.ok(Math.abs(sync.getOffsetMs() - baseServer) < 5, `Unexpected offset: ${sync.getOffsetMs()}`);
  assert.ok(sync.getRttMs() < 30, `Outlier polluted RTT: ${sync.getRttMs()}`);
});

test('computeDriftAction uses stutter-free dead zone and gentle rate band', () => {
  assert.equal(computeDriftAction(10_045, 10_000).kind, 'none');
  const ahead = computeDriftAction(10_180, 10_000);
  assert.equal(ahead.kind, 'rate');
  assert.ok(ahead.rate >= 0.985 && ahead.rate < 1.0, `Unexpected ahead rate: ${ahead.rate}`);
  const behind = computeDriftAction(9_820, 10_000);
  assert.equal(behind.kind, 'rate');
  assert.ok(behind.rate <= 1.015 && behind.rate > 1.0, `Unexpected behind rate: ${behind.rate}`);
  assert.equal(computeDriftAction(10_900, 10_000).kind, 'seek');
  assert.equal(computeDriftAction(15_000, 10_000).kind, 'reconcile');
});

test('SmoothDriftController filters single-tick jitter, uses hysteresis, and enforces seek cooldown', () => {
  const ctrl = new SmoothDriftController();

  // Single 900ms jitter spike must NOT cause a hard seek
  assert.notEqual(ctrl.evaluate(10_900, 10_000, 1000).kind, 'seek');
  // Drops back to normal -> no seek
  assert.equal(ctrl.evaluate(10_020, 10_000, 2000).kind, 'none');
  assert.equal(ctrl.evaluate(10_010, 10_000, 3000).kind, 'none');

  // Sustained 120ms drift enters gentle rate on 2nd tick, stays in rate at 50ms (hysteresis), exits at 20ms
  ctrl.reset();
  assert.equal(ctrl.evaluate(10_120, 10_000, 4000).kind, 'none');
  const enter = ctrl.evaluate(10_120, 10_000, 5000);
  assert.equal(enter.kind, 'rate');
  assert.ok(enter.rate >= 0.985 && enter.rate < 1.0);
  // Hysteresis keeps rate active at 45ms (> 35ms exit)
  assert.equal(ctrl.evaluate(10_045, 10_000, 6000).kind, 'rate');
  // Drops to 20ms (< 35ms) -> exits smoothly to none
  ctrl.evaluate(10_020, 10_000, 7000);
  assert.equal(ctrl.evaluate(10_015, 10_000, 8000).kind, 'none');

  // Sustained 1000ms drift seeks on 3rd tick, then enforces 8s cooldown
  ctrl.reset();
  assert.equal(ctrl.evaluate(11_000, 10_000, 10_000).kind, 'none');
  assert.equal(ctrl.evaluate(11_000, 10_000, 11_000).kind, 'rate');
  assert.equal(ctrl.evaluate(11_000, 10_000, 12_000).kind, 'seek');
  // Immediately after seek, another 1000ms drift MUST be blocked by 8s cooldown (smoothly waits/nudges rate, NEVER seeks)
  assert.equal(ctrl.evaluate(11_000, 10_000, 13_000).kind, 'none');
  assert.equal(ctrl.evaluate(11_000, 10_000, 14_000).kind, 'rate');
  assert.equal(ctrl.evaluate(11_000, 10_000, 15_000).kind, 'rate');
});

test('verifySameRecording accepts exact/ISRC/metadata matches and rejects remixes/live/previews', () => {
  const hostTrack = {
    id: 'h1',
    title: 'Midnight Echo',
    artist: 'Luna Ray',
    duration: 210,
    provider: 'jiosaavn',
    isrc: 'USABC1234567',
  };

  assert.equal(verifySameRecording(hostTrack, { ...hostTrack }).confidence, 'exact-id');
  assert.equal(verifySameRecording(hostTrack, { id: 'bad-remix', title: 'Midnight Echo (Remix)', artist: 'Luna Ray', duration: 210 }).matched, false);
  assert.equal(verifySameRecording(hostTrack, { id: 'bad-live', title: 'Midnight Echo (Live)', artist: 'Luna Ray', duration: 210 }).matched, false);
  assert.equal(verifySameRecording(hostTrack, { id: 'bad-preview', title: 'Midnight Echo', artist: 'Luna Ray', duration: 30 }).matched, false);
});

test('buildWsUrlFromHttp converts http/https cleanly', () => {
  assert.equal(buildWsUrlFromHttp('https://sync.example.workers.dev/', 'ab23cd'), 'wss://sync.example.workers.dev/ws/AB23CD');
  assert.equal(buildWsUrlFromHttp('http://127.0.0.1:8787', 'ab23cd'), 'ws://127.0.0.1:8787/ws/AB23CD');
});
