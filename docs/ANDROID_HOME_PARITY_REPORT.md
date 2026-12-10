# Eclune — Android Home Parity & Discovery Quality Report

**Date**: 2026-12-10
**Repositories**:
- Desktop: `D:\Music\Eclune` (commit `43ddc89`)
- Android: `D:\Music\Eclune-Android` (commit `e798ecb`)

---

## 1. Desktop Features Ported to Android

Implemented full Desktop Home discovery parity in [homeDiscoveryService.ts](file:///D:/Music/Eclune-Android/src/services/music/homeDiscoveryService.ts), [HomeScreen.tsx](file:///D:/Music/Eclune-Android/src/screens/HomeScreen.tsx), [navigationStore.ts](file:///D:/Music/Eclune-Android/src/stores/navigationStore.ts), and [DetailModals.tsx](file:///D:/Music/Eclune-Android/src/components/DetailModals.tsx):

- **Sticky Language Filter Chips**: `All`, `Tamil`, `English`, `Hindi`, `Telugu`, `Malayalam`, `Punjabi`, `K-Pop`, `Spanish` with persisted selection (`AsyncStorage`) and `stickyHeaderIndices={[1]}` so chips remain accessible while scrolling.
- **Chart Discovery**:
  - **Top 50 Hits** (`Apple Music US` source attribution, `#1`–`#20` rank badges in carousel, `View all 50` opening full ranked detail view).
  - **Top 150 Hits** (multi-region US/India/UK Apple Music RSS + JioSaavn trending, cross-resolved to playable streams with canonical deduplication).
- **Language-Based Trending Carousels**: `Trending in Tamil`, `English`, `Hindi`, `Telugu`, `Malayalam`, `Punjabi`, `K-Pop`, and `Spanish`, each with `View all`.
- **Browse by Genre & Genre Detail Pages**: `Pop`, `Hip-Hop / Rap`, `Melody & Romantic`, `Indie`, `Lo-Fi / Chill`, `Electronic`, `Rock`, and `Classical / Instrumental`, each opening `DiscoverDetailContent` with **Play All**, **Shuffle**, **Smart Mix** integration, and per-track three-dot context menus (`Play Next`, `Add to Queue`, `Add to Playlist`, `Like Song`).
- **Performance & Offline Behaviour**:
  - 30-minute TTL `AsyncStorage` discovery cache (`eclune:android-home-discovery:v2`), in-flight request deduplication, bounded concurrency (`4`), skeleton loading cards, pull-to-refresh (`RefreshControl`), and offline preservation of local playlists & Recently Played.

---

## 2. Discovery Quality, Chart Attribution & Artwork Fixes (Desktop & Android)

- **Accurate Chart Attribution**: Replaced misleading `Billboard Top 50` UI labels with **Top 50 Hits** (`Apple Music US`) in [HomePage.tsx](file:///D:/Music/Eclune/src/components/pages/HomePage.tsx) and [HomeScreen.tsx](file:///D:/Music/Eclune-Android/src/screens/HomeScreen.tsx) to match the actual `rss.applemarketingtools.com` / `itunes.apple.com` data source.
- **Genre Discovery Quality Fix** ([libraryDiscovery.ts](file:///D:/Music/Eclune/src/services/music/libraryDiscovery.ts), [itunesProvider.ts](file:///D:/Music/Eclune/src/services/music/itunesProvider.ts), [homeDiscoveryService.ts](file:///D:/Music/Eclune-Android/src/services/music/homeDiscoveryService.ts)):
  - Replaced generic song-title keyword searches (`"Hip Hop Rap Hits"`, `"Pop Hits"`) with verified **iTunes Genre RSS** feeds (`genre=14` Pop, `genre=18` Hip-Hop/Rap, `genre=20` Indie, `genre=15` Chill, `genre=17` Electronic, `genre=21` Rock, `genre=5` Classical) cross-resolved to playable JioSaavn streams, plus curated JioSaavn playlist expansion and a strict title-spam filter (`isGenericGenreTitleSpam`).
  - Live iTunes genre feed verification returned authentic tracks (`["Babydoll","Love is Blind",...]` for Pop; `["O Mighty Sea, Carry Me","Gangsta's Paradise (feat. L.V.)","Freedom"]` for Hip-Hop/Rap).
- **Compilation Artwork Enrichment**: Added `enrichCompilationArtwork` to resolve genuine single/album artwork via iTunes track search (cached) when JioSaavn returns generic compilation covers (`Best of 2025`, `Top Hits`, `Superhits`, etc.).

---

## 3. Pre-Publication Checks

- Desktop TypeScript (`npx tsc --noEmit`): **PASS**
- Desktop Vite build (`npx vite build`) & NSIS package (`Eclune Setup 0.2.1.exe`): **PASS**
- Android TypeScript (`npx tsc --noEmit`): **PASS**
- Android Release APK (`.\gradlew.bat assembleRelease --no-daemon`): **PASS**
- Unit tests (`tests/updates_and_diagnostics.test.mjs`): **PASS**
