import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const outDir = path.join(process.cwd(), 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eclune-shots-'));

async function run() {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1800);

    await page.screenshot({ path: path.join(outDir, 'eclune_home.png') });

    const nav = [
      ['Search', 'eclune_search.png'],
      ['Your Library', 'eclune_library.png'],
      ['Insights', 'eclune_insights.png'],
      ['Music Sync', 'eclune_sync.png'],
      ['Settings', 'eclune_settings.png'],
    ];
    for (const [label, file] of nav) {
      await page.getByRole('link', { name: label }).click();
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(outDir, file) });
    }
    console.log('PASS | Captured 6 Eclune Desktop screenshots');
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
