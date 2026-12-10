# Eclune In-App Update Architecture

## Overview

Eclune implements an integrated update pipeline across Windows Desktop and Android without requiring users to manually browse GitHub Releases.

## 1. Windows Desktop (`D:\Music\Eclune`)

- **Main-Process Updater** (`electron/updater.ts`):
  - Uses `electron-updater` (`autoUpdater`) configured with `autoDownload: false`, `autoInstallOnAppQuit: true`, `allowDowngrade: false`.
  - Reads `app-update.yml` in packaged NSIS builds (`Akhil-cit/Eclune` on GitHub Releases).
  - In unpacked/dev builds, falls back to conditional GitHub Releases API checks (`If-None-Match` ETag caching + exponential backoff) without fabricating download/install progress.
  - Runs non-blocking checks 3 seconds after launch and every 6 hours while open.
- **IPC & Renderer Store** (`electron/preload.ts`, `src/stores/updateStore.ts`):
  - Exposes `update:getState`, `update:check`, `update:download`, `update:install`, `update:setPrefs`, and `update:state` events.
  - Persists user preferences (`autoDownload`, `notificationsEnabled`, `skippedVersion`, `snoozedUntil`) in `localStorage`.
- **UI**:
  - `Sidebar.tsx` renders an update dot on the Settings icon when status is `available` or `ready`.
  - `AppShell.tsx` shows a dismissible per-launch banner (respecting snooze/skip).
  - `SettingsPage.tsx` provides **About & Updates** with version, check timestamp, download progress, transfer speed, ETA, release notes, and action buttons.

## 2. Android (`D:\Music\Eclune-Android`)

- **Native Updater Module** (`EcluneUpdaterModule.kt`):
  - `getAppVersionInfo`, `isWifiConnected`, `canRequestPackageInstalls`, `openInstallPermissionSettings`, `downloadAndVerifyApk`, `cancelDownload`, and `installVerifiedApk`.
  - Retains internal `applicationId` `com.nocturne.music` so in-place APK upgrades preserve user playlists, Liked Songs, and listening history.
- **Security & Verification**:
  - Enforces `https://` URLs on trusted GitHub release hosts (`github.com`, `objects.githubusercontent.com`, `github-releases.githubusercontent.com`, `release-assets.githubusercontent.com`).
  - Streams APK to `cacheDir/updates/eclune-update.apk` with progress events (`EcluneUpdateProgress`).
  - Verifies SHA-256 against `SHA256SUMS.txt` when published.
  - Inspects `PackageManager.getPackageArchiveInfo(..., GET_SIGNING_CERTIFICATES)` to validate matching `packageName`, non-downgrade `versionCode`, and matching signing certificate SHA-256.
  - Launches Android's system `PackageInstaller` via `FileProvider` (`${applicationId}.fileprovider`) after checking `canRequestPackageInstalls()` (`REQUEST_INSTALL_PACKAGES`).
- **Lifecycle**:
  - `App.tsx` checks on launch and throttled `AppState` foreground transitions (15-minute cooldown + exponential backoff).
  - `SettingsScreen.tsx` exposes **About & Updates** with Wi-Fi-only toggle, progress bar, release notes, and permission handling.
