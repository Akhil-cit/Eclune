<p align="center">
  <img src="public/eclune-logo.svg" alt="Eclune" width="96" height="96" />
</p>

<h1 align="center">eclune.</h1>

<p align="center">
  <strong>Sound beyond the ordinary.</strong>
</p>

<p align="center">
  A minimalist, local-first cross-platform music player with synchronized lyrics, Music Sync (Worldwide & Local Wi-Fi), Listening Insights, and unified design for Windows and Android.
</p>

<p align="center">
  <a href="https://github.com/Akhil-cit/Eclune/releases">
    <img src="https://img.shields.io/badge/version-0.3.0-ffffff?style=flat-square&labelColor=0d0d12" alt="Version 0.3.0" />
  </a>
  <a href="https://github.com/Akhil-cit/Eclune/releases">
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Android-d4d4d8?style=flat-square&labelColor=0d0d12" alt="Platforms" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-Apache%202.0-a1a1aa?style=flat-square&labelColor=0d0d12" alt="Apache 2.0 License" />
  </a>
</p>

---

## Overview

**Eclune** is a dark, distraction-free music player built with Electron, React, TypeScript, and React Native. Your playlists, liked songs, listening history, and settings are stored locally with zero mandatory accounts or cloud lock-in.

## Implemented Features

### Playback & Discovery
- **Universal Search & Category Discovery**: Multi-provider search (`Tracks`, `JioSaavn`, `iTunes`, `Local Files`, `Wikimedia Commons`) with canonical track deduplication and dedicated Browse Category discovery pages.
- **Cross-Provider Playback Resolution**: Automatic resolution of metadata-only catalog results (`tracks:*`, `itunes:*`) to authorized playable recordings.
- **Floating Mini Player (Desktop)** & **Background Playback / OS Media Controls** on Windows and Android.
- **Branded Lunar Loading Experience**: Responsive crescent-moon loading indicator across asynchronous views and actions.

### Synchronized Lyrics & Visualizations
- **LRCLIB & Plain-Lyrics Fallback**: Strict duration-gated LRC lookup plus Unicode/multilingual support.
- **English Lyrics Translation & Offset Calibration**: One-tap English translation with a single status indicator and per-track `-5.0s` to `+5.0s` offset adjustment.
- **Visualization Modes**: Constellation (expanded spatial layout), Floating, Karaoke, Minimal, Brat, Glow Rain Drop, Messages, Particle, Wave, and Spotify-style scrolling lyrics.

### Library, Queue & Insights
- **Library & Playlists**: Custom playlists, Liked Songs, personalized **On Repeat** playlists, virtualized track lists, and playlist importing (Spotify, Apple Music, YouTube/YT Music, JioSaavn, M3U/CSV/JSON).
- **Queue Management**: Separated **Now Playing** and **Up Next**, individual removal, Clear Queue (preserving active playback), reordering, and interactive fast scrolling on Android.
- **Listening Insights**: Local analytics and `Eclune Wrapped` summaries.
- **Backup & Restore**: Local `.eclune-backup` export and backward-compatible `.nocturne-backup` / `.json` import.

### Eclune Music Sync (Worldwide & Local Wi-Fi)
- **Worldwide Sync**: Internet-wide room coordination powered by Cloudflare Workers and SQLite-backed Durable Objects with WebSocket Hibernation, room-level isolation, and zero audio streaming through the server.
- **Local Wi-Fi Sync**: LAN room discovery and embedded WebSocket hosting for same-network sessions.
- **QR Code Invitations & Deep Links**: Generate and scan `eclune://sync/join` QR codes locally (no third-party QR generators).
- **Global Shared Playback**: While in a room, playback selections from Home, Search, Library, Playlists, Albums, Artists, Queue, and Mini Player route through the shared room and enforce `Host Only`, `Collaborative`, and `Queue Requests` permissions server-side.
- **Authoritative Queue & Lifecycle**: Automatic late-join playback synchronization, explicit `LEAVE` cleanup with host transfer, bounded 200-track shared room queue, manual local-only **Resync**, bidirectional chat, adaptive heartbeats (`25s` active / `50s` paused), and zero-SQLite-write transient telemetry.

### In-App Updates
- Automatic startup and manual update checks via GitHub Releases, dedicated Software Update screen, download progress tracking, and SHA-256 checksum verification.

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
Prebuilt Windows installers (`Eclune.Setup.0.3.0.exe` with `latest.yml` and `.blockmap`) and checksums (`SHA256SUMS.txt`) are published on the [GitHub Releases](https://github.com/Akhil-cit/Eclune/releases) page.

> **Android Release Status (`v0.3.0`):** Publication of the Android APK for `v0.3.0` is held pending production signing-key migration and Google Play Protect review (see [docs/SECURITY_AUDIT_ANDROID_PLAY_PROTECT.md](docs/SECURITY_AUDIT_ANDROID_PLAY_PROTECT.md)). Windows `v0.3.0` is released independently.

### Build from Source (Desktop)
```bash
git clone https://github.com/Akhil-cit/Eclune.git
cd Eclune
npm install
npm run electron:dev
```

Production build:
```bash
npx tsc --noEmit
npx vite build
npx electron-builder --win
```

### Upgrading from Earlier Versions
- **Windows**: Preserves existing user data, playlists, Liked Songs, and settings automatically.
- **Android**: Existing releases retain the `com.nocturne.music` package ID for data preservation.

---

## Privacy & Security
- **Local-First Storage**: Playlists, Liked Songs, Listening Insights, settings, and backups are stored locally on your device. No account or advertising tracker is required.
- **Network Requests**: When using online discovery, lyrics, translation, updates, or Worldwide Sync, requests are sent directly to the respective music metadata/streaming providers, LRCLIB, translation APIs, GitHub Releases (update checks), and the Eclune Sync coordination server (room state, track metadata, chat, and clock-sync pings only — never audio files or stream URLs).
- **Camera Permission (Android)**: Requested only when opening the QR code room scanner.
- **In-App Updater**: Downloads updates exclusively over HTTPS from `github.com/Akhil-cit/Eclune/releases`, verifies integrity, and requires explicit user confirmation before installation.

## License
Licensed under the [Apache License 2.0](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for open-source acknowledgements.
