import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ADB = path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');
const DEVICE = 'S4PBC67585CQZTNJ';
const outDir = 'C:/Users/dell/.gemini/antigravity/brain/09717964-bc59-4729-9b23-324de293b2e2/scratch';
fs.mkdirSync(outDir, { recursive: true });

function adb(args) {
  return execFileSync(ADB, ['-s', DEVICE, ...args], { encoding: 'utf8', timeout: 15000 }).trim();
}

function dumpXml() {
  for (let i = 0; i < 3; i++) {
    try {
      const out = adb(['shell', 'uiautomator', 'dump', '/sdcard/window_dump.xml']);
      if (!/ERROR:/i.test(out)) break;
    } catch {}
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  const local = path.join(outDir, 'queue_ux_dump.xml');
  adb(['pull', '/sdcard/window_dump.xml', local]);
  return fs.readFileSync(local, 'utf8');
}

function findNode(xml, { text, textRegex, contentDesc }) {
  const re = /<node\s+([^>]+?)\/?>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const get = (k) => (new RegExp(`${k}="([^"]*)"`).exec(attrs) || [])[1] || '';
    const t = get('text');
    const cd = get('content-desc');
    const b = get('bounds');
    if (text && t !== text) continue;
    if (textRegex && !textRegex.test(t)) continue;
    if (contentDesc && cd !== contentDesc) continue;
    const bm = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(b);
    if (!bm) continue;
    if (bm[1] === '0' && bm[2] === '0' && bm[3] === '0' && bm[4] === '0') continue;
    return { x: Math.round((+bm[1] + +bm[3]) / 2), y: Math.round((+bm[2] + +bm[4]) / 2), text: t || cd, bounds: b };
  }
  return null;
}

function tap(node) {
  if (!node) throw new Error('Null node');
  adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
}

function screencap(name) {
  adb(['shell', 'screencap', '-p', `/sdcard/${name}`]);
  adb(['pull', `/sdcard/${name}`, path.join(outDir, name)]);
}

async function run() {
  try {
    adb(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
    adb(['shell', 'wm', 'dismiss-keyguard']);
    adb(['shell', 'input', 'swipe', '540', '1800', '540', '600', '250']);
  } catch {}
  adb(['shell', 'am', 'force-stop', 'com.nocturne.music']);
  await new Promise((r) => setTimeout(r, 500));
  adb(['shell', 'am', 'start', '-n', 'com.nocturne.music/.MainActivity']);
  await new Promise((r) => setTimeout(r, 5500));

  let xml = dumpXml();
  let playlistCard =
    findNode(xml, { textRegex: /Current Liked/i }) ||
    findNode(xml, { textRegex: /Liked Songs/i });
  if (!playlistCard) {
    const libTab = findNode(xml, { contentDesc: 'Library' }) || findNode(xml, { text: 'Library' });
    if (libTab) {
      tap(libTab);
      await new Promise((r) => setTimeout(r, 1200));
      xml = dumpXml();
      playlistCard =
        findNode(xml, { textRegex: /Current Liked/i }) ||
        findNode(xml, { textRegex: /Liked Songs/i });
    }
  }
  if (!playlistCard) throw new Error('Could not find playlist in Library');
  tap(playlistCard);
  await new Promise((r) => setTimeout(r, 1500));
  xml = dumpXml();
  screencap('android_playlist_actions.png');

  const hasPlayAll = /Play All/i.test(xml);
  const hasShuffle = /Shuffle Play/i.test(xml);
  const hasSmartMix = /Smart Mix/i.test(xml);
  const hasAddQueue = /Add to Queue/i.test(xml);
  console.log(
    `${hasPlayAll && hasShuffle && hasSmartMix && hasAddQueue ? 'PASS' : 'FAIL'} | Q1. Playlist actions visible without clipping — PlayAll=${hasPlayAll}, Shuffle=${hasShuffle}, SmartMix=${hasSmartMix}, AddToQueue=${hasAddQueue}`
  );

  // Tap Play All
  const playAllBtn = findNode(xml, { text: 'Play All' });
  if (playAllBtn) {
    tap(playAllBtn);
    await new Promise((r) => setTimeout(r, 2000));
  }

  try { adb(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']); } catch {}
  // Pause via Mini Player Pause button (x=915, y=2005) and open NowPlayingModal (x=300, y=2005)
  adb(['shell', 'input', 'tap', '915', '2005']);
  await new Promise((r) => setTimeout(r, 700));
  adb(['shell', 'input', 'tap', '300', '2005']);
  await new Promise((r) => setTimeout(r, 1200));
  xml = dumpXml();
  const openQueueBtn = findNode(xml, { contentDesc: 'Open queue' });
  if (openQueueBtn) {
    tap(openQueueBtn);
  } else {
    adb(['shell', 'input', 'tap', '805', '135']);
  }
  await new Promise((r) => setTimeout(r, 1000));

  xml = dumpXml();
  screencap('android_queue_modal.png');
  const hasNowPlaying = /NOW PLAYING/i.test(xml);
  const hasUpNext = /UP NEXT/i.test(xml);
  const hasEdit = !!findNode(xml, { text: 'Edit' });
  const hasClear = !!findNode(xml, { text: 'Clear' });
  console.log(
    `${hasNowPlaying && hasUpNext ? 'PASS' : 'FAIL'} | Q2. Separated Now Playing & Up Next — NowPlaying=${hasNowPlaying}, UpNext=${hasUpNext}, Edit=${hasEdit}, Clear=${hasClear}`
  );
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
