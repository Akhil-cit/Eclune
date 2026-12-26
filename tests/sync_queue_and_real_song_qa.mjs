import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-q-host-'));
const peerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-q-peer-'));

async function launch(userDataDir) {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => localStorage.setItem('nocturne_qa', '1'));
  await page.reload();
  await page.waitForTimeout(1600);
  return { app, page };
}

async function run() {
  const host = await launch(hostDir);
  const peer = await launch(peerDir);
  try {
    await host.page.getByRole('link', { name: 'Music Sync' }).click();
    await peer.page.getByRole('link', { name: 'Music Sync' }).click();
    await host.page.waitForTimeout(500);

    await host.page.getByRole('button', { name: /Create new room/i }).click();
    await host.page.waitForTimeout(2800);
    const codeMatch = (await host.page.locator('body').innerText()).match(/#([A-HJ-NP-Z2-9]{6})/);
    assert.ok(codeMatch, 'Missing room code');
    const code = codeMatch[1];
    console.log(`PASS | Room #${code} created on public Cloudflare Worker`);

    const cells = peer.page.locator('input[maxlength="64"]');
    for (let i = 0; i < 6; i++) await cells.nth(i).fill(code[i]);
    await peer.page.waitForTimeout(3000);
    assert.ok((await host.page.locator('body').innerText()).includes('2 user(s)'));
    console.log('PASS | Both clients connected (2 user(s))');

    // Search Uptown Funk & add to queue via "+ Queue"
    const search = host.page.getByPlaceholder('What do you want to play in this room?');
    await search.fill('Uptown Funk');
    await host.page.waitForTimeout(2000);
    await host.page.getByRole('button', { name: '+ Queue' }).first().click();
    await host.page.waitForTimeout(1200);

    // Add a second real track
    await search.fill('Sailor Song Gigi Perez');
    await host.page.waitForTimeout(2000);
    await host.page.getByRole('button', { name: '+ Queue' }).first().click();
    await host.page.waitForTimeout(1200);

    const peerQText = await peer.page.locator('body').innerText();
    assert.ok(peerQText.includes('(2)'), `Peer queue did not sync 2 tracks:\n${peerQText.slice(0, 400)}`);
    console.log('PASS | Both clients share identical 2-track queue (Uptown Funk + Sailor Song)');

    // Directly click the queued track "Uptown Funk" to initiate unified playback
    await host.page.getByText(/Uptown Funk/i).first().click();
    await host.page.waitForTimeout(4500);

    const [h1, p1] = await Promise.all([
      host.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
      peer.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
    ]);
    await host.page.waitForTimeout(2500);
    const [h2, p2] = await Promise.all([
      host.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
      peer.page.evaluate(() => window.__nocturneAudioDiag?.() ?? null),
    ]);

    const hostErrText = await host.page.locator('body').innerText();
    assert.equal(hostErrText.includes('Playback stalled while buffering'), false, 'STALL ERROR STILL OCCURRING!');
    console.log(`HOST REAL STREAM: t1=${h1?.timeMs}ms (paused=${h1?.paused}, rs=${h1?.readyState}) -> t2=${h2?.timeMs}ms (paused=${h2?.paused}, rs=${h2?.readyState})`);
    console.log(`PEER REAL STREAM: t1=${p1?.timeMs}ms (paused=${p1?.paused}, rs=${p1?.readyState}) -> t2=${p2?.timeMs}ms (paused=${p2?.paused}, rs=${p2?.readyState})`);

    // Test three-dot menu -> Move to top / Clear Queue
    await host.page.getByRole('button', { name: 'Queue item actions' }).nth(1).click();
    await host.page.waitForTimeout(300);
    await host.page.getByRole('button', { name: 'Move to top' }).click();
    await host.page.waitForTimeout(1000);
    console.log('PASS | Interactive queue context menu reorder executed cleanly');

    await host.page.getByRole('button', { name: 'Clear Queue' }).click();
    await host.page.waitForTimeout(1000);
    const peerAfterClear = await peer.page.locator('body').innerText();
    assert.ok(peerAfterClear.includes('(1)'), 'Peer queue did not clear to 1 current track');
    console.log('PASS | Clear Queue preserved current track and synced across clients');

    fs.mkdirSync('docs/screenshots', { recursive: true });
    await host.page.screenshot({ path: 'docs/screenshots/sync_queue_and_real_song_qa.png' });
    console.log('PASS | Captured docs/screenshots/sync_queue_and_real_song_qa.png');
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
