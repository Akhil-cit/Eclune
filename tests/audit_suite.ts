import { testGlobals } from './setup_test_globals';
import assert from 'node:assert/strict';

import {
  canonicalizeTrackTitle,
  collapseArtistTracks,
  stripLatinDiacritics,
} from '../src/services/music/trackMatcher';
import {
  applyArtistCooldownGuard,
  buildSmartMixQueue,
} from '../src/services/music/recommendationService';
import { fetchLyrics } from '../src/services/lyrics/lrclib';
import {
  clearLyricsCache,
  getTrackLyricsOffset,
  setTrackLyricsOffset,
} from '../src/services/lyrics/cache';
import { buildPlainLyrics, parseLRC } from '../src/services/lyrics/parser';
import { LyricSyncEngine } from '../src/services/lyrics/sync';
import { detectTextScript } from '../src/services/translation/languageDetector';
import { buildMediaSessionArtwork } from '../src/services/music/artworkResolver';
import { getDiscoverPlaylistById } from '../src/services/music/libraryDiscovery';
import { playbackEngine } from '../src/services/playback/engine';
import { initSessionPersistence } from '../src/services/playback/sessionPersistence';
import { useRecommendationStore } from '../src/stores/recommendationStore';
import { usePlayerStore } from '../src/stores/playerStore';
import { isElectron } from '../src/utils/platform';
import type { Track } from '../src/services/music/types';

function makeTrack(overrides: Partial<Track>): Track {
  return {
    id: 't1',
    title: 'Munbe Vaa',
    artist: 'A.R. Rahman',
    artists: [{ id: 'a1', name: 'A.R. Rahman' }],
    album: { id: 'al1', title: 'Sillunu Oru Kaadhal', cover: '' },
    duration: 356,
    cover: '',
    provider: 'jiosaavn',
    availability: 'full',
    ...overrides,
  };
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function main() {
  await test('B1: Canonical fingerprinting preserves Tamil script & collapses ±3s duplicates', () => {
    assert.equal(stripLatinDiacritics('Café'), 'Cafe');
    assert.equal(stripLatinDiacritics('முன்பே வா'), 'முன்பே வா');
    assert.equal(
      canonicalizeTrackTitle('Munbe Vaa (From "Sillunu Oru Kaadhal") - Remastered 2022'),
      'munbe vaa'
    );
    const itunes = makeTrack({ id: 'itunes:1', duration: 355, provider: 'itunes', availability: 'preview' });
    const saavn = makeTrack({
      id: 'jiosaavn:1',
      title: 'Munbe Vaa (From "Sillunu Oru Kaadhal")',
      duration: 357,
      provider: 'jiosaavn',
      availability: 'full',
      cover: 'https://img.example/500x500.jpg',
    });
    const commons = makeTrack({ id: 'commons:1', duration: 356, provider: 'commons', availability: 'full' });
    const { canonical, alternates } = collapseArtistTracks([itunes, commons, saavn], 3);
    assert.equal(canonical.length, 1);
    assert.equal(canonical[0].id, 'jiosaavn:1');
    assert.equal(alternates.length, 2);
  });

  await test('B1: Artist cooldown guard prevents duplicate fingerprints and back-to-back repeats', () => {
    const tracks = [
      makeTrack({ id: '1', title: 'Song A', artist: 'Anirudh', artists: [{ id: 'a', name: 'Anirudh' }] }),
      makeTrack({ id: '2', title: 'Song B', artist: 'Anirudh', artists: [{ id: 'a', name: 'Anirudh' }] }),
      makeTrack({ id: '3', title: 'Song A (From "Movie")', artist: 'Anirudh', artists: [{ id: 'a', name: 'Anirudh' }] }),
      makeTrack({ id: '4', title: 'Song C', artist: 'Rahman', artists: [{ id: 'r', name: 'Rahman' }] }),
      makeTrack({ id: '5', title: 'Song D', artist: 'Yuvan', artists: [{ id: 'y', name: 'Yuvan' }] }),
    ];
    const guarded = applyArtistCooldownGuard(tracks, 2);
    assert.equal(guarded.length, 4);
    for (let i = 1; i < guarded.length; i++) {
      assert.notEqual(guarded[i].artist, guarded[i - 1].artist);
    }
    const mix = buildSmartMixQueue(tracks, 2);
    assert.equal(mix.length, 4);
  });

  await test('B2: LRC parser, sync engine lookahead, script detection & clamped per-track offsets', async () => {
    const lrc = '[offset:+500]\n[00:01.25]First\n[00:04.500]Second\n[00:08:250]Third';
    const parsed = parseLRC(lrc);
    assert.equal(parsed.length, 3);
    assert.ok(Math.abs(parsed[0].time - 1.75) < 0.001);
    assert.ok(Math.abs(parsed[2].time - 8.75) < 0.001);

    const plain = buildPlainLyrics('Line 1\nLine 2', 'lrclib');
    assert.equal(plain?.isSynced, false);
    const engine = new LyricSyncEngine(plain);
    assert.equal(engine.getCurrentState(3).lineIndex, -1);

    assert.equal(detectTextScript('முன்பே வா'), 'tamil-unicode');
    assert.equal(detectTextScript('Munbe Vaa'), 'tamil-romanized');

    await setTrackLyricsOffset('track-tamil-1', 7200);
    assert.equal(await getTrackLyricsOffset('track-tamil-1'), 5000);
    await setTrackLyricsOffset('track-tamil-1', -7200);
    assert.equal(await getTrackLyricsOffset('track-tamil-1'), -5000);
  });

  await test('B2: LRCLIB strict >4s duration gate rejects mismatched synced lyrics and falls back to plain', async () => {
    await clearLyricsCache();
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/get')) {
        return new Response(
          JSON.stringify({
            duration: 210,
            syncedLyrics: '[00:05.00]Wrong timing line',
            plainLyrics: 'Unakke nizhalaanen\nUyire',
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify([
          {
            trackName: 'Unakke Nizhalaanen',
            artistName: 'Santhosh Narayanan',
            duration: 215,
            syncedLyrics: '[00:02.00]Still off',
            plainLyrics: 'Unakke nizhalaanen\nUyire',
          },
        ]),
        { status: 200 }
      );
    }) as typeof fetch;

    try {
      const result = await fetchLyrics(
        'Unakke Nizhalaanen (From "Movie")',
        'Santhosh Narayanan, Pradeep Kumar',
        'Movie',
        228
      );
      assert.ok(result);
      assert.equal(result.isSynced, false);
      assert.equal(result.lines[0].text, 'Unakke nizhalaanen');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('B3: Deterministic pagehide/beforeunload teardown saves session & clears MediaSession', () => {
    const track = makeTrack({ id: 'jiosaavn:99', title: 'Vaseegara', duration: 290 });
    usePlayerStore.getState().setQueue([track], 0);
    testGlobals.audioHasSrc = true;
    testGlobals.audioPaused = false;
    testGlobals.audioCurrentTime = 64.2;
    testGlobals.mediaSessionState.playbackState = 'playing';
    testGlobals.mediaSessionState.metadata = { title: 'Vaseegara' };

    initSessionPersistence();
    const pagehideHandlers = testGlobals.listeners.get('pagehide') ?? [];
    assert.ok(pagehideHandlers.length > 0, 'Expected pagehide listener');
    for (const h of pagehideHandlers) h();

    assert.equal(testGlobals.audioPaused, true);
    assert.equal(testGlobals.audioHasSrc, false);
    assert.equal(testGlobals.mediaSessionState.playbackState, 'none');
    assert.equal(testGlobals.mediaSessionState.metadata, null);
    assert.equal(playbackEngine.getStatus(), 'idle');
    const savedRaw = testGlobals.storageMap.get('nocturne-playback-session-v1');
    assert.ok(savedRaw && savedRaw.includes('64.2'));
  });

  await test('B4: Smart Mix activates, expires after 4h TTL, and dismisses cleanly on setQueue', () => {
    const t1 = makeTrack({ id: 'm1', title: 'Track 1', artist: 'Artist 1' });
    const t2 = makeTrack({ id: 'm2', title: 'Track 2', artist: 'Artist 2' });
    useRecommendationStore.getState().activateSmartMix([t1, t2], { title: 'Test Mix' });
    assert.equal(useRecommendationStore.getState().smartMix?.active, true);

    usePlayerStore.getState().setQueue([t1], 0);
    assert.equal(useRecommendationStore.getState().smartMix, null);

    useRecommendationStore.getState().activateSmartMix([t1, t2], { title: 'Expiring Mix' });
    useRecommendationStore.setState((s) => ({
      smartMix: s.smartMix ? { ...s.smartMix, expiresAt: Date.now() - 1000 } : null,
    }));
    const expired = useRecommendationStore.getState().pruneExpiredSmartMix();
    assert.equal(expired, true);
    assert.equal(useRecommendationStore.getState().smartMix, null);
  });

  await test('F1: Discovery charts build Billboard Top 50 virtual playlist with JioSaavn cross-resolution', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('rss.applemarketingtools.com')) {
        return new Response(
          JSON.stringify({
            feed: {
              results: Array.from({ length: 10 }, (_, i) => ({
                id: String(1000 + i),
                name: `Chart Song ${i + 1}`,
                artistName: `Chart Artist ${i + 1}`,
                artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
              })),
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('jiosaavn.com')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'js1',
                title: 'Chart Song 1',
                image: 'https://c.saavncdn.com/150x150.jpg',
                more_info: {
                  duration: '200',
                  artistMap: { primary_artists: [{ id: 'a1', name: 'Chart Artist 1' }] },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      const billboard = await getDiscoverPlaylistById('chart:billboard-top-50');
      assert.ok(billboard);
      assert.equal(billboard.title, 'Billboard Top 50');
      assert.ok(billboard.tracks.length >= 10);
      assert.equal(billboard.tracks[0].provider, 'jiosaavn');
      assert.ok(billboard.tracks[0].cover.includes('600x600bb'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('F2: Platform guard isElectron() returns false in browser and artwork sizes span 96..512', () => {
    assert.equal(isElectron(), false);
    const imgs = buildMediaSessionArtwork('https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg');
    assert.equal(imgs.length, 6);
    assert.equal(imgs[0].sizes, '96x96');
    assert.equal(imgs[5].sizes, '512x512');
  });

  console.log(`\nAll ${passed} integration & audit tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
