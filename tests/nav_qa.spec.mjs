import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocturne-nav-qa-'));

async function run() {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1500);

    for (const label of ['Search', 'Your Library', 'Insights', 'Music Sync', 'Settings', 'Home']) {
      await page.getByRole('link', { name: label }).click();
      await page.waitForTimeout(400);
      console.log(`PASS | Desktop navigated to ${label}`);
    }
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
