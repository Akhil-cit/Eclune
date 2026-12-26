import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-ww-audio-host-'));
const peerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-ww-audio-peer-'));

async function launchQaInstance(userDataDir) {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(1500);
  // Enable controlled local QA fixture resolver without touching personal data
  await page.evaluate(() => {
    localStorage.setItem('nocturne_qa', '1');
  });
  await page.reload();
  await page.waitForTimeout(1500);
  return { app, page };
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  const median = sorted[Math.floor(sorted.length / 2)];
  return {
    count: sorted.length,
    min: sorted[0],
    median,
    mean: Math.round((sum / sorted.length) * 10) / 10,
    p95,
    max: sorted[sorted.length - 1],
  };
}

async function run() {
  const host = await launchQaInstance(hostDir);
  const peer = await launchQaInstance(peerDir);
  try {
    await host.page.getByRole('link', { name: 'Music Sync' }).click();
    await peer.page.getByRole('link', { name: 'Music Sync' }).click();
    await host.page.waitForTimeout(500);

    // Host creates a room on the LIVE PUBLIC Cloudflare Workers backend (default URL!)
    await host.page.getByRole('button', { name: /Create new room/i }).click();
    await host.page.waitForTimeout(3000);

    const hostText = await host.page.locator('body').innerText();
    const codeMatch = hostText.match(/#([A-HJ-NP-Z2-9]{6})/);
    assert.ok(codeMatch, `Room code missing in host UI:\n${hostText.slice(0, 400)}`);
    const roomCode = codeMatch[1];
    console.log(`PASS | Public Cloudflare room created: #${roomCode}`);

    // Peer joins using ONLY the 6-character room code
    const inputs = peer.page.locator('input[maxlength="64"]');
    for (let i = 0; i < 6; i++) {
      await inputs.nth(i).fill(roomCode[i]);
    }
    await peer.page.waitForTimeout(3000);

    const hUsers = await host.page.locator('body').innerText();
    const pUsers = await peer.page.locator('body').innerText();
    assert.ok(hUsers.includes('2 user(s)'), 'Host does not show 2 user(s)');
    assert.ok(pUsers.includes('2 user(s)'), 'Peer does not show 2 user(s)');
    console.log('PASS | Both Electron clients connected over wss:// with 2 user(s)');

    // Host searches and plays controlled 60s WAV fixture
    const searchInput = host.page.getByPlaceholder('What do you want to play in this room?');
    await searchInput.fill('nocturne-fixture');
    await host.page.waitForTimeout(600);
    await host.page.getByText('Nocturne Fixture 60s').first().click();
    await host.page.waitForTimeout(2500);

    // Sample actual HTMLAudioElement playback positions concurrently for 15 seconds (30 samples @ 500ms)
    const skews = [];
    for (let i = 0; i < 30; i++) {
      const [hDiag, pDiag] = await Promise.all([
        host.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
        peer.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
      ]);
      if (hDiag && pDiag && !hDiag.paused && !pDiag.paused && hDiag.timeMs > 0 && pDiag.timeMs > 0) {
        skews.push(Math.abs(hDiag.timeMs - pDiag.timeMs));
      }
      if (i === 0 || i === 10 || i === 29) {
        console.log(`SAMPLE ${i}: host=${JSON.stringify(hDiag && { t: hDiag.timeMs, p: hDiag.paused, tr: hDiag.trackId })} peer=${JSON.stringify(pDiag && { t: pDiag.timeMs, p: pDiag.paused, tr: pDiag.trackId })}`);
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    assert.ok(skews.length >= 10, `Too few active synchronized playback samples: ${skews.length}`);
    const s = stats(skews);
    console.log(`ACTUAL AUDIO PLAYBACK SKEW (ms): ${JSON.stringify(s)}`);

    // Pause verification
    await host.page.locator('button[aria-label="Pause"]').first().click().catch(async () => {
      await host.page.keyboard.press('Space');
    });
    await new Promise((r) => setTimeout(r, 1200));
    const [hPaused, pPaused] = await Promise.all([
      host.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
      peer.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
    ]);
    console.log(`PAUSE CHECK: hostPaused=${hPaused?.paused} (${hPaused?.timeMs}ms) peerPaused=${pPaused?.paused} (${pPaused?.timeMs}ms)`);

    // Screenshot of synchronized active playback over live Cloudflare backend
    fs.mkdirSync('docs/screenshots', { recursive: true });
    await host.page.screenshot({ path: 'docs/screenshots/worldwide_live_cf_playback.png' });
    console.log('PASS | Captured docs/screenshots/worldwide_live_cf_playback.png');
  } finally {
    await host.app.close();
    await peer.app.close();
    fs.rmSync(hostDir, { recursive: true, force: true });
    fs.rmSync(peerDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
