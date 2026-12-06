import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nocturne-diag-'));

async function run() {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${ud}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    await page.waitForTimeout(1500);
    await page.getByRole('link', { name: 'Music Sync' }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /Create new room/i }).click();
    await page.waitForTimeout(1000);
    const cnt = await page.locator('[data-testid="sync-chat-input"]').count();
    const inputs = await page.evaluate(() =>
      [...document.querySelectorAll('input,textarea')].map((e) => ({
        tag: e.tagName,
        ph: e.placeholder,
        tid: e.dataset.testid || null,
      }))
    );
    console.log('CHAT_COUNT:', cnt);
    console.log('INPUTS:', JSON.stringify(inputs));
    const wavResult = await page.evaluate(async () => {
      const a = new Audio('file:///D:/Music/nocturne/tests/fixtures/fixture_440hz_5s.wav');
      await a.play();
      const t1 = a.currentTime;
      await new Promise((r) => setTimeout(r, 1500));
      const t2 = a.currentTime;
      a.pause();
      return { t1, t2, duration: a.duration, paused: a.paused, err: a.error?.message || null };
    });
    console.log('WAV_FIXTURE_PLAYBACK:', JSON.stringify(wavResult));
  } finally {
    await app.close();
    fs.rmSync(ud, { recursive: true, force: true });
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
