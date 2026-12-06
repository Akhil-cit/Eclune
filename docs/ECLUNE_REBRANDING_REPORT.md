# Nocturne → Eclune Rebranding & Migration Report

**Date:** 2026-12-07  
**Brand Identity:** **Eclune** (`eclune` / `eclune.` — *Sound beyond the ordinary.*)  
**Version:** `0.2.0`

---

## 1. Directories & GitHub Repositories

| Component | Previous | Current | Status |
| :--- | :--- | :--- | :--- |
| Desktop Directory | `D:\Music\nocturne` | `D:\Music\Eclune` | Renamed |
| Android Directory | `D:\Music\nocturne-android` | `D:\Music\Eclune-Android` | Copied via `robocopy` (`D:\Music\nocturne-android` locked by host file watcher; rollback branch `backup-pre-eclune` preserved) |
| Desktop GitHub Repo | `https://github.com/Akhil-cit/Nocturne` | `https://github.com/Akhil-cit/Eclune` | Renamed via GitHub REST API (`200 OK`); `origin` remote updated |
| Android GitHub Repo | `https://github.com/Akhil-cit/Nocturne-Android` | `https://github.com/Akhil-cit/Eclune-Android` (Target) | API `PATCH` returned `404 Not Found` (private/unscoped credential) |

---

## 2. Branding, Assets & Identifiers

- **Logo Assets Created:**
  - [eclune-logo.svg](file:///D:/Music/Eclune/public/eclune-logo.svg) & [icon.svg](file:///D:/Music/Eclune/assets/icon.svg): Minimal geometric eclipse crescent with emerald (`#34d399`) and indigo (`#818cf8`) sound-wave arcs on `#08080b`.
  - Updated [manifest.webmanifest](file:///D:/Music/Eclune/public/manifest.webmanifest) and [index.html](file:///D:/Music/Eclune/index.html) (`<title>Eclune</title>`, `/eclune-logo.svg`).
- **Desktop Configuration & UI:**
  - [package.json](file:///D:/Music/Eclune/package.json): `name: "eclune"`, `description: "Eclune — Sound beyond the ordinary."`, `repository`/`homepage` -> `Akhil-cit/Eclune`.
  - [electron-builder.yml](file:///D:/Music/Eclune/electron-builder.yml): `appId: com.eclune.app`, `productName: Eclune`, `publish.repo: Eclune`.
  - [electron/main.ts](file:///D:/Music/Eclune/electron/main.ts): `app.setAppUserModelId('com.eclune.app')`, tray label `Show Eclune`, tooltip `Eclune`.
  - UI components (`Titlebar.tsx`, `HomePage.tsx`, `InsightsPage.tsx`, `PlaylistDetailPage.tsx`, `SearchPage.tsx`, `SettingsPage.tsx`, `SyncPage.tsx`, `SyncModal.tsx`, `ImmersiveView.tsx`, `PlayerBar.tsx`, `MiniPlayerApp.tsx`, `syncStore.ts`) updated to **Eclune** / **Eclune Sync** / **Eclune Wrapped** / **Eclune v0.2.0** / `Akhil-cit/Eclune`.
- **Music Sync Protocol Compatibility:**
  - Both Desktop ([syncServer.ts](file:///D:/Music/Eclune/electron/syncServer.ts)) and Android ([SyncServerModule.kt](file:///D:/Music/Eclune-Android/android/app/src/main/java/com/nocturne/music/SyncServerModule.kt)) emit `ECLUNE_ROOM_BEACON` and accept both `ECLUNE_ROOM_BEACON` and `NOCTURNE_ROOM_BEACON` on UDP port `47822` / TCP port `47821`.

---

## 3. User-Data Preservation & Legacy Identifiers Retained

- **Desktop `userData` Migration** ([electron/main.ts](file:///D:/Music/Eclune/electron/main.ts)):
  - `getStorageFilePath()` writes to `eclune-storage.json` and automatically copies `nocturne-storage.json` from `userData`, `%APPDATA%\Nocturne\`, or `%APPDATA%\nocturne\` if `eclune-storage.json` does not yet exist (idempotent, non-destructive).
  - Existing `localStorage` keys (`nocturne:library`, `nocturne-analytics-events-v1`, `nocturne-recommendation-prefs-v1`, etc.) and `.nocturne-backup` import support are intentionally retained so all existing libraries, playlists, insights, and preferences load seamlessly.
- **Android Package Identity Exception:**
  - User-facing launcher label (`strings.xml` -> `Eclune`), `HomeScreen` (`ECLUNE`), `InsightsScreen` (`ECLUNE WRAPPED`), `SettingsScreen` (`About Eclune`, `Eclune Android v0.2.0`), `SyncScreen` (`Join an Eclune Room`), and `SyncModal` (`Eclune Sync`) are rebranded.
  - Internal Android `applicationId` (`com.nocturne.music`), native module names (`NocturneAudio`, `NocturneSync`), and `AsyncStorage` keys are intentionally retained to guarantee safe in-place APK upgrades without losing existing Liked Songs, 850-track playlists, or listening history.

---

## 4. Build & Verification Results

| Target | Check / Artifact | Status | Output |
| :--- | :--- | :--- | :--- |
| Desktop (`D:\Music\Eclune`) | `npx tsc --noEmit` & `npx vite build` | **PASS** | Exit code `0` |
| Desktop (`D:\Music\Eclune`) | `npx electron-builder --win` | **PASS** | `D:\Music\Eclune\release-current\Eclune.exe` & `Eclune Setup 0.2.0.exe` |
| Desktop (`D:\Music\Eclune`) | Playwright E2E (`nav_qa`, `sync_room_creation_smoke`, `sync_protocol_permissions`) | **PASS** | 6/6 nav + room smoke + `Host Only` server rejection (`P1`, `P2`) |
| Android (`D:\Music\Eclune-Android`) | `npx tsc --noEmit` & `.\gradlew.bat assembleRelease` | **PASS** | `BUILD SUCCESSFUL in 8m 19s` -> `D:\Music\Eclune-Android\android\app\build\outputs\apk\release\Eclune-0.2.0.apk` |
| Android Physical (`CPH2119`) | `adb -s S4PBC67585CQZTNJ install -r` | **NOT VERIFIED (Unplugged)** | Device disconnected during final install step (`device not found`) |

---

## 5. Rollback Instructions
- **Desktop:** `git -C D:\Music\Eclune checkout backup-pre-eclune` (pre-rebrand patch saved at `desktop_pre_eclune.patch`); previous binaries preserved in `D:\Music\Eclune\release-backup`.
- **Android:** `git -C D:\Music\Eclune-Android checkout backup-pre-eclune` (pre-rebrand patch saved at `android_pre_eclune.patch`).
