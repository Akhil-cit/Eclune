<p align="center">
  <img src="public/eclune-logo.svg" alt="Eclune" width="96" height="96" />
</p>

<h1 align="center">eclune.</h1>

<p align="center">
  <strong>Sound beyond the ordinary.</strong>
</p>

<p align="center">
  A minimalist, local-first cross-platform music player with synchronized lyrics, genre-aware Smart Mix discovery, and LAN Music Sync for Windows and Android.
</p>

<p align="center">
  <a href="https://github.com/Akhil-cit/Eclune/releases">
    <img src="https://img.shields.io/badge/version-0.2.0-10b981?style=flat-square" alt="Version 0.2.0" />
  </a>
  <a href="https://github.com/Akhil-cit/Eclune/releases">
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Android-6366f1?style=flat-square" alt="Platforms" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-Apache%202.0-white?style=flat-square" alt="Apache 2.0 License" />
  </a>
</p>

---

## Overview

**Eclune** is a dark, distraction-free music player built with Electron, React, TypeScript, and React Native. Your playlists, liked songs, listening history, and settings are stored locally with zero mandatory accounts or cloud lock-in.

## Implemented Features

### Playback & Audio Engine
- **Universal Search & Discovery**: Multi-provider search (`Tracks`, `JioSaavn`, `iTunes`, `Local Files`, `Wikimedia Commons`) with canonical track fingerprinting (`stripLatinDiacritics`, ±3s duration-bucket deduplication) and full-track preference (`Full tracks only` filter).
- **Genre-Based Smart Mix**: Contextual weighted recommendation model (Genre 35%, Mood 20%, Artist 15%, Language 15%, Listening Preference 10%, Diversity 5%) with automatic weight redistribution when metadata is absent, skipped-track filtering, and artist-cooldown spacing.
- **Floating Mini Player (Desktop)**: Compact always-on-top window with playback controls.
- **Background Playback & Media Controls**: OS media session integration on Windows and native foreground playback service on Android.

### Synchronized Lyrics & Visualizations
- **LRCLIB & Plain-Lyrics Fallback**: Strict duration-gated LRC lookup (`[offset:±ms]`, `.xxx` and `:xxx` timestamps, lookahead sync) plus Tamil/Unicode script-aware lookup.
- **Lyrics Translation & Calibration**: Toggleable translations and `-5.0s` to `+5.0s` per-track offset calibration.
- **Visualizations**: Normal Mode, Immersive Constellation Stage, Cinematic Lyrics, Glow Rain, and album-derived dynamic backgrounds.

### Library, Queue & Insights
- **Library & Playlists**: Custom playlists, Liked Songs, Recently Played, virtualized track tables for 850+ track libraries, and playlist importing (Spotify, Apple Music, YouTube/YT Music, JioSaavn, M3U/CSV/JSON).
- **Queue Management**: Separated **Now Playing** and **Up Next**, individual track removal, Clear Queue (preserving active playback), drag-and-drop / up-down reordering, multi-select Edit Mode, and interactive fast-scroll thumb (`FastScrollBar`) on Android.
- **Eclune Insights**: Local listening analytics and `Eclune Wrapped` summaries.
- **Backup & Restore**: Local `.eclune-backup` export and backward-compatible `.nocturne-backup` / `.json` import.

### Eclune Music Sync (Local LAN)
- **LAN Discovery & Code-Only Joining**: UDP broadcast discovery (`47822`) and 6-character room codes over embedded WebSocket (`47821`).
- **Verified Cross-Platform Capabilities**:
  - Windows-hosted and Android-hosted rooms with synchronized participant lists (`CONNECTED USERS`).
  - Shared track metadata, Pause/Resume/Seek propagation, monotonic-clock `SYNC_HEARTBEAT` drift correction, and bidirectional room Chat.
  - Authoritative server-side `Host Only` / `Queue Requests` permission enforcement.
- **Known Limitations**:
  - **Local LAN Only**: Worldwide internet relay is not implemented; devices must share a local subnet with Windows Firewall permitting TCP `47821` on `Private` networks.
  - **External Streaming in Isolated Test Profiles**: External streaming APIs may return HTTP `403` in unauthenticated/isolated test profiles; controlled local WAV fixtures are used for automated cross-platform playback verification.

---

## Screenshots

| Home | Music Sync |
| :---: | :---: |
| ![Eclune Home](docs/screenshots/eclune_home.png) | ![Eclune Sync](docs/screenshots/eclune_sync.png) |

| Search | Your Library |
| :---: | :---: |
| ![Eclune Search](docs/screenshots/eclune_search.png) | ![Eclune Library](docs/screenshots/eclune_library.png) |

| Insights | Settings |
| :---: | :---: |
| ![Eclune Insights](docs/screenshots/eclune_insights.png) | ![Eclune Settings](docs/screenshots/eclune_settings.png) |

---

## Getting Started

### Download Releases
Prebuilt Windows (`Eclune Setup 0.2.0.exe`, `Eclune.exe`) and Android (`Eclune-0.2.0.apk`) builds are published on the [GitHub Releases](https://github.com/Akhil-cit/Eclune/releases) page.

### Build from Source (Desktop)
```bash
git clone https://github.com/Akhil-cit/Eclune.git
cd Eclune
npm install
npm run electron:dev
```

To build production artifacts:
```bash
npx tsc --noEmit
npx vite build
npx electron-builder --win
```

### Upgrading from Nocturne
- **Windows**: On first launch, Eclune automatically copies `nocturne-storage.json` from `%APPDATA%\Nocturne\` into `eclune-storage.json` while preserving existing `localStorage` data.
- **Android**: `Eclune-0.2.0.apk` retains the `com.nocturne.music` internal package identity so installing over an existing build preserves all playlists, Liked Songs, and listening history.

---

## Privacy & License
- **Local-First**: All user libraries, playlists, listening stats, and backups stay on your device. No telemetry or tracking servers are used.
- **License**: Licensed under the [Apache License 2.0](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for open-source acknowledgements.
