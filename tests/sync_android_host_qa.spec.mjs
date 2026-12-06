import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ADB = path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');
const DEVICE = 'S4PBC67585CQZTNJ';
const outDir = 'C:/Users/dell/.gemini/antigravity/brain/09717964-bc59-4729-9b23-324de293b2e2/scratch';
fs.mkdirSync(outDir, { recursive: true });
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocturne-ahost-e2e-'));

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
  const localPath = path.join(outDir, 'android_host_dump.xml');
  adb(['pull', '/sdcard/window_dump.xml', localPath]);
  return fs.readFileSync(localPath, 'utf8');
}

function findNodeBounds(xml, { text, contentDesc }) {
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
    const b = getAttr('bounds');
    if (text && t !== text) continue;
    if (contentDesc && cd !== contentDesc) continue;
    const bm = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(b);
    if (!bm) continue;
    if (bm[1] === '0' && bm[2] === '0' && bm[3] === '0' && bm[4] === '0') continue;
    return {
      x: Math.round((Number(bm[1]) + Number(bm[3])) / 2),
      y: Math.round((Number(bm[2]) + Number(bm[4])) / 2),
      text: t || cd,
    };
  }
  return null;
}

function tapAndroid(node) {
  if (!node) throw new Error('Cannot tap null Android node');
  adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
}

async function run() {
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

  const createBtn = findNodeBounds(xml, { text: 'Create new room' }) || findNodeBounds(xml, { contentDesc: 'Create new room' });
  if (!createBtn) throw new Error('Could not find Create new room on Android');
  tapAndroid(createBtn);
  await new Promise((r) => setTimeout(r, 2000));
  xml = androidDumpXml();

  const codeMatch = /#([A-Z0-9]{6})\b/.exec(xml);
  if (!codeMatch) throw new Error('Could not extract Android host room code');
  const roomCode = codeMatch[1];
  console.log('PASS | A1. Android created host room —', roomCode);

  const app = await electron.launch({
    args: ['dist-electron/main.js', `--user-data-dir=${userDataDir}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1500);
    await page.getByRole('link', { name: 'Music Sync' }).click();
    await page.waitForTimeout(2500); // wait for UDP beacon from Android

    const cells = page.locator('input[maxlength="1"]');
    await cells.first().click();
    await page.keyboard.type(roomCode, { delay: 80 });
    await page.waitForTimeout(3500);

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

    await page.screenshot({ path: path.join(outDir, 'e2e_android_host_desktop.png') });
    adb(['shell', 'screencap', '-p', '/sdcard/e2e_android_host_phone.png']);
    adb(['pull', '/sdcard/e2e_android_host_phone.png', path.join(outDir, 'e2e_android_host_phone.png')]);

    console.log(
      `${desktopHas2 && androidHas2 ? 'PASS' : 'FAIL'} | A2. Android-as-Host 2 participants — desktopHas2=${desktopHas2}, androidHas2=${androidHas2}`
    );

    if (desktopHas2) {
      const chatInput = page.locator('[data-testid="sync-chat-input"]');
      await chatInput.fill('Hello_Android_Host');
      await chatInput.press('Enter');
      await new Promise((r) => setTimeout(r, 1200));
      xml = androidDumpXml();
      const chatTab = findNodeBounds(xml, { text: 'CHAT' });
      if (chatTab) {
        tapAndroid(chatTab);
        await new Promise((r) => setTimeout(r, 1000));
        xml = androidDumpXml();
      }
      console.log(`${/Hello_Android_Host/i.test(xml) ? 'PASS' : 'FAIL'} | A3. Chat Windows -> Android Host`);
    }

    const endBtn = findNodeBounds(androidDumpXml(), { text: 'End' });
    if (endBtn) tapAndroid(endBtn);
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
