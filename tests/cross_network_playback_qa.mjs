import { _electron as electron } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ADB = 'C:\\Users\\dell\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe';
const SERIAL = 'S4PBC67585CQZTNJ';
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-xnet-pb-'));

function adb(...args) {
  return execFileSync(ADB, ['-s', SERIAL, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function stats(arr) {
  if (arr.length === 0) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return {
    count: s.length,
    min: Math.round(s[0] * 10) / 10,
    median: Math.round(s[Math.floor(s.length / 2)] * 10) / 10,
    mean: Math.round(mean * 10) / 10,
    p95: Math.round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] * 10) / 10,
    max: Math.round(s[s.length - 1] * 10) / 10,
  };
}

function computeNormalizedSkews(winSamples, andSamples) {
  // Compare each Android sample against the linearly projected Windows position at the exact same server_ts_ms
  const skews = [];
  for (const a of andSamples) {
    if (a.event_type !== 'progress' || a.playback_position_ms <= 0) continue;
    let best = null;
    for (const w of winSamples) {
      if (w.event_type !== 'progress' || w.song_id !== a.song_id || w.playback_position_ms <= 0) continue;
      const dt = Math.abs(a.server_ts_ms - w.server_ts_ms);
      if (dt <= 1200 && (!best || dt < best.dt)) {
        best = { w, dt };
      }
    }
    if (best) {
      // Project Windows position to Android's exact server_ts_ms
      const wPosAtA = best.w.playback_position_ms + (a.server_ts_ms - best.w.server_ts_ms);
      skews.push(Math.abs(a.playback_position_ms - wPosAtA));
    }
  }
  return skews;
}

async function run() {
  const winTelemetry = [];
  const andTelemetry = [];
  let logcatProc = null;
  let app = null;

  try {
    // 1. Force Android to Jio LTE only (Wi-Fi OFF)
    adb('shell', 'svc', 'wifi', 'disable');
    await new Promise((r) => setTimeout(r, 3000));
    adb('logcat', '-c');

    logcatProc = spawn(ADB, ['-s', SERIAL, 'logcat', '-s', 'ReactNativeJS:V'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let logBuf = '';
    logcatProc.stdout.on('data', (chunk) => {
      logBuf += chunk.toString('utf8');
      const lines = logBuf.split(/\r?\n/);
      logBuf = lines.pop() || '';
      for (const line of lines) {
        const idx = line.indexOf('[ECLUNE_SYNC_TELEMETRY] ');
        if (idx >= 0) {
          try {
            andTelemetry.push(JSON.parse(line.slice(idx + 24)));
          } catch {}
        }
      }
    });

    // 2. Launch Windows Electron (Airtel Wi-Fi)
    app = await electron.launch({
      args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
      cwd: process.cwd(),
    });
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => localStorage.setItem('nocturne_qa', '1'));
    await page.reload();
    await page.waitForTimeout(1800);

    page.on('console', (msg) => {
      const text = msg.text();
      const idx = text.indexOf('[ECLUNE_SYNC_TELEMETRY] ');
      if (idx >= 0) {
        try {
          winTelemetry.push(JSON.parse(text.slice(idx + 24)));
        } catch {}
      }
    });

    // 3. Create worldwide room on Windows Host
    await page.getByRole('link', { name: 'Music Sync' }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Create new room/i }).click();
    await page.waitForTimeout(3000);

    const hostText = await page.locator('body').innerText();
    const match = hostText.match(/#([A-HJ-NP-Z2-9]{6})/);
    assert.ok(match, `No room code found in Windows UI:\n${hostText.slice(0, 300)}`);
    const roomCode = match[1];
    console.log(`PASS | Windows (Airtel Wi-Fi) created worldwide room #${roomCode}`);

    // 4. Open Eclune on Android (Jio LTE) and join using ONLY the 6-char room code
    adb('shell', 'am', 'start', '-n', 'com.nocturne.music/.MainActivity');
    await new Promise((r) => setTimeout(r, 3500));
    adb('shell', 'input', 'tap', '630', '2325'); // Sync tab
    await new Promise((r) => setTimeout(r, 2000));

    // Read code cell bounds from UI dump
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui_xnet_cells.xml');
    const xmlStr = adb('shell', 'cat', '/sdcard/ui_xnet_cells.xml');
    const editMatches = [...xmlStr.matchAll(/class="android\.widget\.EditText"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)];
    assert.ok(editMatches.length >= 6, `Expected 6 code cells on Android, found ${editMatches.length}`);
    for (let i = 0; i < 6; i++) {
      const x = Math.round((Number(editMatches[i][1]) + Number(editMatches[i][3])) / 2);
      const y = Math.round((Number(editMatches[i][2]) + Number(editMatches[i][4])) / 2);
      adb('shell', 'input', 'tap', String(x), String(y));
      adb('shell', 'input', 'text', roomCode[i]);
      await new Promise((r) => setTimeout(r, 150));
    }
    await new Promise((r) => setTimeout(r, 4500));

    const hostAfterJoin = await page.locator('body').innerText();
    assert.ok(hostAfterJoin.includes('2 user(s)'), `Windows did not see Android join #${roomCode}:\n${hostAfterJoin.slice(0, 300)}`);
    console.log(`PASS | Android (Jio LTE) joined Windows (Airtel Wi-Fi) #${roomCode}`);

    // 5. Select & play controlled 60s WAV fixture (identical SHA-256 on both devices!)
    const searchInput = page.getByPlaceholder('What do you want to play in this room?');
    await searchInput.fill('nocturne-fixture');
    await page.waitForTimeout(500);
    await page.getByText('Nocturne Fixture 60s').first().click();
    await page.waitForTimeout(2500);

    console.log('Collecting 25s of normalized steady-state playback telemetry across Jio LTE <-> Airtel Wi-Fi...');
    await new Promise((r) => setTimeout(r, 25_000));

    // 6. Test pause/resume & capture screenshot
    await page.locator('button[aria-label="Pause"]').first().click().catch(async () => {
      await page.keyboard.press('Space');
    });
    await new Promise((r) => setTimeout(r, 2500));

    const skews = computeNormalizedSkews(winTelemetry, andTelemetry);
    console.log(`WIN_SAMPLES=${winTelemetry.length} AND_SAMPLES=${andTelemetry.length}`);
    console.log(`CROSS-NETWORK NORMALIZED SKEW (ms): ${JSON.stringify(stats(skews))}`);
    if (winTelemetry.length > 0) console.log('WIN_SAMPLE_LAST:', JSON.stringify(winTelemetry[winTelemetry.length - 1]));
    if (andTelemetry.length > 0) console.log('AND_SAMPLE_LAST:', JSON.stringify(andTelemetry[andTelemetry.length - 1]));

    fs.mkdirSync('docs/screenshots', { recursive: true });
    await page.screenshot({ path: 'docs/screenshots/cross_network_playback_qa.png' });

    // Cleanly save telemetry summary (zero personal identifiers!) to scratch dir
    const outPath = path.join(os.tmpdir(), 'eclune_xnet_telemetry.json');
    fs.writeFileSync(outPath, JSON.stringify({ roomCode, skewStats: stats(skews), winCount: winTelemetry.length, andCount: andTelemetry.length }, null, 2));
    console.log(`SAVED TELEMETRY SUMMARY: ${outPath}`);
  } finally {
    if (logcatProc) logcatProc.kill();
    if (app) await app.close();
    try { adb('shell', 'svc', 'wifi', 'enable'); } catch {}
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
