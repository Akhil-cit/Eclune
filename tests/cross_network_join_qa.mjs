import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOM_CODE = process.env.ROOM_CODE;
assert.ok(ROOM_CODE && ROOM_CODE.length === 6, 'Set ROOM_CODE');

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-xnet-win-'));

async function run() {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1500);
    await page.getByRole('link', { name: 'Music Sync' }).click();
    await page.waitForTimeout(500);

    // Join Android-hosted worldwide room using ONLY the 6-char room code
    const inputs = page.locator('input[maxlength="1"]');
    for (let i = 0; i < 6; i++) {
      await inputs.nth(i).fill(ROOM_CODE[i]);
    }
    await page.waitForTimeout(4000);

    const text = await page.locator('body').innerText();
    assert.ok(text.includes(`#${ROOM_CODE}`), `Windows did not join #${ROOM_CODE}:\n${text.slice(0, 400)}`);
    assert.ok(text.includes('2 user(s)'), `Windows does not see 2 users:\n${text.slice(0, 400)}`);
    assert.ok(text.includes('silent-fox'), `Windows does not see Android host silent-fox`);
    console.log(`PASS | Windows (Airtel Wi-Fi) joined Android host (Jio LTE) #${ROOM_CODE} — 2 user(s) recognized!`);

    // Send cross-network chat from Windows -> Android (Jio LTE)
    await page.getByTestId('sync-chat-input').fill('Cross-network hello from Windows Wi-Fi!');
    await page.getByTestId('sync-chat-input').press('Enter');
    await page.waitForTimeout(1500);

    fs.mkdirSync('docs/screenshots', { recursive: true });
    await page.screenshot({ path: 'docs/screenshots/cross_network_windows_joined_lte.png' });
    console.log('PASS | Captured docs/screenshots/cross_network_windows_joined_lte.png');
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
