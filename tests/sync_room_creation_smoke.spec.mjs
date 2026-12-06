import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const outDir = 'C:/Users/dell/.gemini/antigravity/brain/09717964-bc59-4729-9b23-324de293b2e2/scratch';
fs.mkdirSync(outDir, { recursive: true });
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocturne-sync-qa-'));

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

    await page.getByRole('button', { name: /Create new room/i }).click();
    await page.waitForTimeout(1000);

    await page.screenshot({ path: path.join(outDir, 'desktop_sync_host.png') });
    console.log('PASS | Desktop created Music Sync room and captured desktop_sync_host.png');
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
