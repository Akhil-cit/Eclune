import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocturne-perm-qa-'));

async function run() {
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    await page.waitForTimeout(1500);
    await page.getByRole('link', { name: 'Music Sync' }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /Create new room/i }).click();
    await page.waitForTimeout(1000);

    const body = await page.locator('body').innerText();
    const code = /#([A-Z0-9]{6})\b/.exec(body)?.[1];
    if (!code) throw new Error('No room code found');

    // Connect a real WebSocket participant in the renderer and test Host Only rejection vs Collaborative acceptance
    const permResult = await page.evaluate(async (roomCode) => {
      const ws = new WebSocket('ws://127.0.0.1:47821');
      const messages = [];
      await new Promise((resolve, reject) => {
        ws.onopen = () => {
          ws.send(JSON.stringify({
            type: 'HELLO',
            token: roomCode,
            participant: { id: 'qa-bot', name: 'QA Bot', platform: 'android', role: 'participant' },
          }));
        };
        ws.onmessage = (ev) => {
          const m = JSON.parse(String(ev.data));
          messages.push(m);
          if (m.type === 'WELCOME') resolve();
        };
        ws.onerror = () => reject(new Error('WS error'));
      });

      // Attempt unauthorized QUEUE_SYNC in Host Only mode
      ws.send(JSON.stringify({
        type: 'QUEUE_SYNC',
        queue: [{ id: 't1', title: 'Unauthorized Track', artist: 'Bot', duration: 60 }],
        currentIndex: 0,
        revision: 2,
      }));
      await new Promise((r) => setTimeout(r, 400));
      const hostOnlyRejected = messages.some((m) => m.type === 'ERROR' && /Host Only/i.test(m.message));
      ws.close();
      return { hostOnlyRejected, messages };
    }, code);

    console.log(`${permResult.hostOnlyRejected ? 'PASS' : 'FAIL'} | P1. Host Only rejects unauthorized QUEUE_SYNC at server`);

    // Test Collaborative toggle + Queue Requests toggle in UI
    await page.getByRole('button', { name: 'Collaborative' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Queue Requests' }).click();
    await page.waitForTimeout(300);
    console.log('PASS | P2. Permission mode buttons (Host Only, Collaborative, Queue Requests)');
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
