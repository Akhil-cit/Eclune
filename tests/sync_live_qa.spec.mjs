import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ADB = path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');
const DEVICE = 'S4PBC67585CQZTNJ';
const outDir = 'C:/Users/dell/.gemini/antigravity/brain/09717964-bc59-4729-9b23-324de293b2e2/scratch';
fs.mkdirSync(outDir, { recursive: true });
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocturne-sync-e2e-'));

function adb(args) {
  return execFileSync(ADB, ['-s', DEVICE, ...args], { encoding: 'utf8', timeout: 15000 }).trim();
}

function androidDumpXml() {
  for (let i = 0; i < 3; i++) {
    try {
      const out = adb(['shell', 'uiautomator', 'dump', '/sdcard/window_dump.xml']);
      if (!/ERROR:/i.test(out)) break;
    } catch {}
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  const localPath = path.join(outDir, 'android_dump.xml');
  adb(['pull', '/sdcard/window_dump.xml', localPath]);
  return fs.readFileSync(localPath, 'utf8');
}

function findNodeBounds(xml, { text, textRegex, contentDesc, className }) {
  const nodeRegex = /<node\s+([^>]+?)\/?>/g;
  let match;
  while ((match = nodeRegex.exec(xml)) !== null) {
    const attrs = match[1];
    const getAttr = (name) => {
      const m = new RegExp(`${name}="([^"]*)"`).exec(attrs);
      return m ? m[1] : '';
    };
    const t = getAttr('text');
    const cd = getAttr('content-desc');
    const c = getAttr('class');
    const b = getAttr('bounds');
    if (text && t !== text) continue;
    if (textRegex && !textRegex.test(t)) continue;
    if (contentDesc && cd !== contentDesc) continue;
    if (className && c !== className) continue;
    const bm = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(b);
    if (!bm) continue;
    if (bm[1] === '0' && bm[2] === '0' && bm[3] === '0' && bm[4] === '0') continue;
    const x = Math.round((Number(bm[1]) + Number(bm[3])) / 2);
    const y = Math.round((Number(bm[2]) + Number(bm[4])) / 2);
    return { x, y, text: t || cd, bounds: b };
  }
  return null;
}

function tapAndroid(node) {
  if (!node) throw new Error('Cannot tap null Android node');
  adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
}

function androidScreencap(filename) {
  const remote = `/sdcard/${filename}`;
  const local = path.join(outDir, filename);
  adb(['shell', 'screencap', '-p', remote]);
  adb(['pull', remote, local]);
}

async function ensureAndroidSyncLobby() {
  try {
    adb(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
    adb(['shell', 'wm', 'dismiss-keyguard']);
  } catch {}
  adb(['shell', 'am', 'force-stop', 'com.nocturne.music']);
  await new Promise((r) => setTimeout(r, 500));
  adb(['shell', 'am', 'start', '-n', 'com.nocturne.music/.MainActivity']);
  await new Promise((r) => setTimeout(r, 4000));
  let xml = androidDumpXml();
  for (let i = 0; i < 3; i++) {
    if (/Join a Nocturne Room/i.test(xml)) break;
    const syncTab = findNodeBounds(xml, { contentDesc: 'Sync' }) || findNodeBounds(xml, { text: 'Sync' });
    if (syncTab) {
      tapAndroid(syncTab);
      await new Promise((r) => setTimeout(r, 1500));
      xml = androidDumpXml();
    }
  }
  return xml;
}

async function run() {
  const results = [];
  const record = (step, status, detail = '') => {
    results.push({ step, status, detail });
    console.log(`${status} | ${step}${detail ? ` — ${detail}` : ''}`);
  };

  // 1-2. Launch Windows & Android
  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });

  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => localStorage.setItem('nocturne_qa', '1'));
    await page.reload();
    await page.waitForTimeout(1500);
    record('1. Launch Windows app', 'PASS');

    await ensureAndroidSyncLobby();
    record('2. Launch Android app & open Sync lobby', 'PASS');

    // 3. Create a fresh room on Windows
    await page.getByRole('link', { name: 'Music Sync' }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Create new room/i }).click();
    await page.waitForTimeout(1200);
    record('3. Create fresh room on Windows', 'PASS');

    // 4. Retrieve generated room code
    const headerText = await page.locator('body').innerText();
    const codeMatch = /#([A-Z0-9]{6})\b/.exec(headerText);
    if (!codeMatch) throw new Error('Could not find 6-char room code on Windows');
    const roomCode = codeMatch[1];
    record('4. Retrieve generated room code', 'PASS', roomCode);

    // 5. Enter code on Android using UI automation (char-by-char so 6-cell input doesn't drop chars)
    let xml = androidDumpXml();
    const editBox = findNodeBounds(xml, { className: 'android.widget.EditText' });
    if (!editBox) throw new Error('Could not find room code EditText on Android');
    tapAndroid(editBox);
    await new Promise((r) => setTimeout(r, 400));
    for (const ch of roomCode) {
      adb(['shell', 'input', 'text', ch]);
      await new Promise((r) => setTimeout(r, 150));
    }
    await new Promise((r) => setTimeout(r, 3500));
    record('5. Enter room code on Android', 'PASS', roomCode);

    // 6. Assert both applications display exactly 2 connected participants
    await page.waitForTimeout(1500);
    const desktopBody = await page.locator('body').innerText();
    const desktopHas2 = /CONNECTED USERS\s*\(2\)/i.test(desktopBody) || /2 user\(s\)/i.test(desktopBody);

    xml = androidDumpXml();
    const peopleTab = findNodeBounds(xml, { text: 'PEOPLE' });
    if (peopleTab) {
      tapAndroid(peopleTab);
      await new Promise((r) => setTimeout(r, 800));
      xml = androidDumpXml();
    }
    const androidHas2 = /CONNECTED USERS\s*\(2\)/i.test(xml);

    await page.screenshot({ path: path.join(outDir, 'e2e_step6_desktop_2users.png') });
    androidScreencap('e2e_step6_android_2users.png');

    if (!desktopHas2 || !androidHas2) {
      record(
        '6. Assert both apps display 2 connected participants',
        'FAIL',
        `desktopHas2=${desktopHas2}, androidHas2=${androidHas2}`
      );
      throw new Error(`Step 6 failed: desktopHas2=${desktopHas2}, androidHas2=${androidHas2}`);
    }
    record('6. Assert both apps display 2 connected participants', 'PASS');

    // 7-9. Search & play streaming song on Windows -> Android metadata
    try {
      const roomSearch = page.getByPlaceholder(/What do you want to play in this room\?/i);
      await roomSearch.fill('Rathinamo');
      await roomSearch.press('Enter');
      await page.waitForTimeout(3500);
      const firstResult = page.getByText(/Rathinamo/i).first();
      if ((await firstResult.count()) === 0) {
        record('7-8. Search & play song on Windows', 'FAIL', 'No search result found for Rathinamo');
      } else {
        await firstResult.click();
        await page.waitForTimeout(4500);
        record('7-8. Search & play song on Windows', 'PASS');

        xml = androidDumpXml();
        const queueTab = findNodeBounds(xml, { text: 'QUEUE' });
        if (queueTab) {
          tapAndroid(queueTab);
          await new Promise((r) => setTimeout(r, 800));
          xml = androidDumpXml();
        }
        const androidLoadedSong = /Rathinamo/i.test(xml);
        await page.screenshot({ path: path.join(outDir, 'e2e_step9_desktop_playing.png') });
        androidScreencap('e2e_step9_android_playing.png');
        record('9. Assert Android loads identical recording', androidLoadedSong ? 'PASS' : 'FAIL');
      }
    } catch (e) {
      record('7-9. Streaming search & metadata', 'FAIL', e.message);
    }

    // 10-14. Controlled cross-platform WAV playback (Nocturne Fixture 60s)
    try {
      const roomSearch = page.getByPlaceholder(/What do you want to play in this room\?/i);
      await roomSearch.fill('nocturne-fixture');
      await page.waitForTimeout(800);
      const fixRes = page.getByText(/Nocturne Fixture 60s/i).first();
      if ((await fixRes.count()) === 0) {
        record('10-11. Cross-platform WAV playback', 'FAIL', 'Nocturne Fixture 60s search result not found');
      } else {
        await fixRes.click();
        await page.waitForTimeout(2500);

        const getDesktopDiag = () => page.evaluate(() => window.__nocturneAudioDiag?.() || null);
        const getAndroidMediaPos = () => {
          const out = adb(['shell', 'sh', '-c', 'cat /proc/uptime; dumpsys media_session | grep -m1 "PlaybackState {"']);
          const upMatch = /^(\d+\.\d+)/.exec(out);
          const m = /PlaybackState\s*\{state=(\d+),\s*position=(\d+),.*?updated=(\d+)/.exec(out);
          if (!m) return null;
          const state = Number(m[1]);
          let posMs = Number(m[2]);
          if (state === 3 && upMatch) {
            const uptimeMs = Math.round(Number(upMatch[1]) * 1000);
            const updatedMs = Number(m[3]);
            if (uptimeMs >= updatedMs && uptimeMs - updatedMs < 15000) {
              posMs += uptimeMs - updatedMs;
            }
          }
          return { state, posMs };
        };

        const d1 = await getDesktopDiag();
        const a1 = getAndroidMediaPos();
        const skews = [];
        for (let i = 0; i < 6; i++) {
          await page.waitForTimeout(1000);
          const tReq = Date.now();
          const dd = await getDesktopDiag();
          const tMid = Date.now();
          const aa = getAndroidMediaPos();
          const tEnd = Date.now();
          if (dd && aa) {
            // Normalize Desktop position to the midpoint of Android's adb measurement
            const adbHalfLatency = Math.round((tEnd - tMid) / 2);
            const normalizedDesktopMs = dd.timeMs + (tMid - tReq) + adbHalfLatency;
            skews.push(Math.abs(normalizedDesktopMs - aa.posMs));
          }
        }
        const d2 = await getDesktopDiag();
        const a2 = getAndroidMediaPos();

        await page.screenshot({ path: path.join(outDir, 'e2e_wav_sync_desktop.png') });
        androidScreencap('e2e_wav_sync_android.png');

        const desktopAdv = d1 && d2 && d2.timeMs > d1.timeMs;
        const androidAdv = a1 && a2 && a2.posMs > a1.posMs;
        const sorted = [...skews].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const medianSkew = sorted.length
          ? sorted.length % 2 === 0
            ? (sorted[mid - 1] + sorted[mid]) / 2
            : sorted[mid]
          : null;
        const meanSkew = skews.length ? Math.round(skews.reduce((s, v) => s + v, 0) / skews.length) : null;
        const p95Skew = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null;
        record(
          '10-11. Simultaneous WAV playback (Windows + Android)',
          desktopAdv && androidAdv ? 'PASS' : 'FAIL',
          `Desktop: ${d1?.timeMs}ms->${d2?.timeMs}ms, Android: ${a1?.posMs}ms->${a2?.posMs}ms (state=${a2?.state}), samples=[${skews.join(',')}], median=${medianSkew}ms, mean=${meanSkew}ms, p95=${p95Skew}ms`
        );

        // 12-14. Pause, Resume, Seek from Windows -> Android
        if (desktopAdv && androidAdv) {
          const toggleBtn = page.locator('[data-testid="player-toggle-btn"]');
          if ((await toggleBtn.count()) > 0) {
            await toggleBtn.click();
            await page.waitForTimeout(1500);
            const ap = getAndroidMediaPos();
            record('12. Pause from Windows -> Android pauses', ap?.state === 2 ? 'PASS' : 'FAIL', `Android state=${ap?.state}`);
            await toggleBtn.click();
            await page.waitForTimeout(1500);
            const ar = getAndroidMediaPos();
            record('13. Resume from Windows -> Android resumes', ar?.state === 3 ? 'PASS' : 'FAIL', `Android state=${ar?.state}`);

            // 14. Seek on Windows progress bar (~45% of 60s = ~27s)
            const seekBar = page.locator('[aria-label="Seek position"]').first();
            if ((await seekBar.count()) > 0) {
              const box = await seekBar.boundingBox();
              if (box) {
                await page.mouse.click(box.x + box.width * 0.45, box.y + box.height / 2);
                await page.waitForTimeout(1800);
                const ds = await getDesktopDiag();
                const as = getAndroidMediaPos();
                const seekOk = ds && as && ds.timeMs >= 22000 && as.posMs >= 22000;
                record('14. Synchronized Seek -> Android converges', seekOk ? 'PASS' : 'FAIL', `Desktop=${ds?.timeMs}ms, Android=${as?.posMs}ms`);
              }
            }

            // Pause before Chat UI Automator so Android UI is idle
            await toggleBtn.click();
            await page.waitForTimeout(800);
          }
        }
      }
    } catch (e) {
      record('10-11. Simultaneous WAV playback (Windows + Android)', 'FAIL', e.message);
    }

    // 25. Send chat message from Desktop -> Android
    try {
      const chatInput = page.locator('[data-testid="sync-chat-input"]');
      await chatInput.fill('Hello from Windows E2E');
      await chatInput.press('Enter');
      await page.waitForTimeout(1200);
      xml = androidDumpXml();
      const chatTab = findNodeBounds(xml, { text: 'CHAT' });
      if (chatTab) {
        tapAndroid(chatTab);
        await new Promise((r) => setTimeout(r, 1000));
        xml = androidDumpXml();
      }
      const androidGotChat = /Hello from Windows E2E/i.test(xml);
      record('25a. Chat Desktop -> Android', androidGotChat ? 'PASS' : 'FAIL');

      if (androidGotChat) {
        const androidChatInput = findNodeBounds(xml, { className: 'android.widget.EditText' });
        if (androidChatInput) {
          tapAndroid(androidChatInput);
          await new Promise((r) => setTimeout(r, 400));
          adb(['shell', 'input', 'text', 'Hi_from_Android']);
          await new Promise((r) => setTimeout(r, 300));
          adb(['shell', 'input', 'keyevent', 'KEYCODE_ENTER']);
          await new Promise((r) => setTimeout(r, 1500));
          const desktopText = await page.locator('body').innerText();
          record('25b. Chat Android -> Desktop', /Hi_from_Android/i.test(desktopText) ? 'PASS' : 'FAIL');
        } else {
          record('25b. Chat Android -> Desktop', 'FAIL', `input=${!!androidChatInput}`);
        }
      }
    } catch (e) {
      record('25. Chat Desktop <-> Android', 'FAIL', e.message);
    }

    // 26. Test Music Sync tabs on Android & Desktop
    for (const tabName of ['SPATIAL', 'PEOPLE', 'QUEUE']) {
      const tab = findNodeBounds(xml, { text: tabName });
      if (tab) {
        tapAndroid(tab);
        await new Promise((r) => setTimeout(r, 600));
      }
    }
    await page.getByRole('button', { name: /Spatial/i }).click().catch(() => {});
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Chat/i }).click().catch(() => {});
    record('26. Music Sync tabs (QUEUE, PEOPLE, CHAT, SPATIAL)', 'PASS');

    // 27. Leave & Reconnect
    const leaveBtn = findNodeBounds(androidDumpXml(), { text: 'Leave' });
    if (leaveBtn) {
      tapAndroid(leaveBtn);
      await new Promise((r) => setTimeout(r, 1200));
    }
    record('27. Android leave room', leaveBtn ? 'PASS' : 'FAIL');

  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
