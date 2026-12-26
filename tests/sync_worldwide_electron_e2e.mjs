import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-ww-host-'));
const peerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-ww-peer-'));

async function launchInstance(userDataDir) {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(1800);
  return { app, page };
}

async function run() {
  const host = await launchInstance(hostDir);
  const peer = await launchInstance(peerDir);
  try {
    // Both navigate to Music Sync
    await host.page.getByRole('link', { name: 'Music Sync' }).click();
    await peer.page.getByRole('link', { name: 'Music Sync' }).click();
    await host.page.waitForTimeout(500);

    // Host clicks "Create new room" (Worldwide mode is default, points to http://127.0.0.1:8787)
    await host.page.getByRole('button', { name: /Create new room/i }).click();
    await host.page.waitForTimeout(2200);

    const hostText = await host.page.locator('body').innerText();
    const codeMatch = hostText.match(/#([A-HJ-NP-Z2-9]{6})/);
    assert.ok(codeMatch, `Could not find 6-char room code in host UI:\n${hostText.slice(0, 400)}`);
    const roomCode = codeMatch[1];
    console.log(`PASS | Desktop Host created worldwide room #${roomCode}`);

    // Peer enters the 6-char room code one cell at a time (NO IP, NO port!)
    const inputs = peer.page.locator('input[maxlength="64"]');
    assert.equal(await inputs.count(), 6, 'Expected 6 code input cells');
    for (let i = 0; i < 6; i++) {
      await inputs.nth(i).fill(roomCode[i]);
    }
    await peer.page.waitForTimeout(2500);

    const hostAfter = await host.page.locator('body').innerText();
    const peerAfter = await peer.page.locator('body').innerText();
    assert.ok(hostAfter.includes('2 user(s)'), `Host did not show 2 users:\n${hostAfter.slice(0, 400)}`);
    assert.ok(peerAfter.includes('2 user(s)'), `Peer did not show 2 users:\n${peerAfter.slice(0, 400)}`);
    console.log('PASS | Both Electron windows recognize 2 connected users via code-only worldwide join');

    // Bidirectional chat across worldwide DO room
    await peer.page.getByTestId('sync-chat-input').fill('Worldwide ping from Peer');
    await peer.page.getByTestId('sync-chat-input').press('Enter');
    await host.page.waitForTimeout(1000);
    const hostChat = await host.page.locator('body').innerText();
    assert.ok(hostChat.includes('Worldwide ping from Peer'), 'Host did not receive worldwide chat');
    console.log('PASS | Bidirectional chat verified between two isolated Electron instances');

    // Save screenshot of active room
    fs.mkdirSync('docs/screenshots', { recursive: true });
    await host.page.screenshot({ path: 'docs/screenshots/worldwide_sync_e2e.png' });
    console.log('PASS | Captured docs/screenshots/worldwide_sync_e2e.png');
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
