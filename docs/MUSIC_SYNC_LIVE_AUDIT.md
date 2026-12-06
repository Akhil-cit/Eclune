# Nocturne Music Sync — Live Physical Device Audit & Bug Register

**Date:** 2026-12-06  
**Desktop:** `D:\Music\nocturne`  
**Android:** `D:\Music\nocturne-android` (`CPH2119` / `S4PBC67585CQZTNJ`)

## 1. Bug Register

| ID | Severity | Platform | Issue | Root Cause | Fix & Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | P0 | Android | `Could not connect to host` when joining Windows room | `usesCleartextTraffic="${usesCleartextTraffic}"` evaluated to `false` in release APK; Windows Wi-Fi `Airtel_Jkc` set to `Public` | **Fixed** `usesCleartextTraffic="true"` in `AndroidManifest.xml`; Windows `Public` Wi-Fi firewall rule requires Admin/Private profile |
| **BUG-02** | P0 | Android | Host UI showed `Connected Users (1)` & `ready` when Windows joined | `SyncServerModule.kt` sent `WELCOME` to Windows but never emitted `SyncParticipantsUpdated` to React Native | **Fixed** in `SyncServerModule.kt` & `syncStore.ts` |
| **BUG-03** | P0 | Both | Playing a song on one device did not play on the other | `SyncServerModule.kt` didn't emit `SyncRemoteEvent`; Desktop `SyncPage.tsx` didn't call `sendSyncEvent` | **Fixed** in `SyncServerModule.kt`, `syncStore.ts`, `SyncPage.tsx`, `playerStore.ts` |
| **BUG-04** | P2 | Android | Username missing beside `You'll join as` | Nested `<Text>` collapsed on ColorOS | **Fixed** using sibling `<Text>` in `SyncScreen.tsx` |

## 2. Final Builds
- **Desktop**: `D:\Music\nocturne\release\Nocturne Setup 0.2.0.exe` (`tsc` & `vite build` passed)
- **Android**: `D:\Music\nocturne-android\android\app\build\outputs\apk\release\app-release.apk` (installed on `CPH2119`)
