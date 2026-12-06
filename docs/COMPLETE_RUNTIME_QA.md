# Nocturne — Complete Runtime QA Report

**Date:** 2026-12-06  
**Desktop:** `D:\Music\nocturne` (`Nocturne Setup 0.2.0.exe`)  
**Android:** `D:\Music\nocturne-android` (`CPH2119` / `S4PBC67585CQZTNJ`)

## 1. External Blockers Identified
1. **Android Emulator Package Missing**:
   - Command: `avdmanager.bat create avd -n Nocturne_Test_Android_A -k "system-images;android-34;google_apis;x86_64" -d "pixel_6" --force`
   - Output: `Error: "emulator" package must be installed!`
   - Resolution: Install the Android Emulator package via Android Studio SDK Manager or `sdkmanager "emulator"`.
2. **Windows Firewall on `Public` Wi-Fi (`Airtel_Jkc`)**:
   - `Get-NetConnectionProfile` shows `Airtel_Jkc` is `Public`; `New-NetFirewallRule` requires Administrator elevation.
   - Resolution: Run in an **Administrator PowerShell**:
     ```powershell
     New-NetFirewallRule -DisplayName "Nocturne Sync LAN (TCP 47821)" -Direction Inbound -Protocol TCP -LocalPort 47821 -Action Allow
     ```

## 2. Verified Tests
| Test | Platform | Status | Evidence |
| :--- | :--- | :--- | :--- |
| Primary Sidebar Navigation (`Home`, `Search`, `Your Library`, `Insights`, `Music Sync`, `Settings`) | Desktop (Electron) | **PASS** | `node tests/nav_qa.spec.mjs` (6/6 passed in isolated `userData`) |
| Music Sync Room Creation Smoke Test (`Create new room` -> active room `#31V0S6`) | Desktop (Electron) | **PASS** | `node tests/sync_room_creation_smoke.spec.mjs` (`desktop_sync_host.png`) |
| Cross-Platform E2E Steps 1–6 (Windows Host -> Android `CPH2119` Join `#R3JQMA`, both show `CONNECTED USERS (2)`) | Windows + Android | **PASS** | `node tests/sync_live_qa.spec.mjs` (`e2e_step6_android_2users.png`) |
| Cross-Platform E2E Steps 7–9 (Windows plays `Rathinamo` -> Android loads `Rathinamo` in `SHARED QUEUE (1)` & Mini Player) | Windows + Android | **PASS** | `node tests/sync_live_qa.spec.mjs` (`e2e_step9_android_playing.png`) |
| Simultaneous Cross-Platform WAV Playback (`Nocturne Fixture 60s` on Windows + Android `CPH2119`, `#R3JQMA`) | Windows + Android | **PASS** | Desktop: `2490ms -> 9262ms`, Android `media_session`: `1100ms -> 9100ms` (`state=3`), samples=`[651,1759,771,1895,3007,114]ms`, median `1265ms`, mean `1366ms`, p95 `3007ms` (final converged sample `114ms`) |
| Synchronized Pause, Resume & Seek (Windows -> Android `CPH2119`, `#R3JQMA`) | Windows + Android | **PASS** | Pause: `state=2`; Resume: `state=3`; Seek: Desktop `28811ms`, Android `28700ms` (`111ms` delta) |
| Bidirectional Chat (`Desktop <-> Android`, `#R3JQMA`) | Windows + Android | **PASS** | `25a` Desktop -> Android **PASS**; `25b` Android -> Desktop **PASS** |
| Music Sync Tabs (`QUEUE`, `PEOPLE`, `CHAT`, `SPATIAL`) & Leave Room | Windows + Android | **PASS** | `node tests/sync_live_qa.spec.mjs` |
| Authoritative Permission Enforcement (`Host Only` rejects client `QUEUE_SYNC` at `syncServer.ts`) | Desktop (Electron) | **PASS** | `node tests/sync_protocol_permissions.spec.mjs` (`P1`, `P2`) |
| Android-as-Host E2E (Android Host `#U4JEXY` -> Windows joins by code, both show `CONNECTED USERS (2)`, Chat Windows -> Android) | Android + Windows | **PASS** | `node tests/sync_android_host_qa.spec.mjs` (`e2e_android_host_desktop.png`, `e2e_android_host_phone.png`) |
| Android Playlist Action Layout (`Play All`, `Shuffle Play`, `Smart Mix`, `Add to Queue` wrapped without clipping) | Android (`CPH2119`) | **PASS** | `node tests/android_queue_ux_qa.mjs` (`android_playlist_actions.png`) |
| Android Queue Modal UX (`94% / 52%` snap bottom sheet, drag handle, compact `NOW PLAYING`, `UP NEXT`, durations, `Edit`, `Clear`, `GripVertical`, `FastScrollBar`) | Android (`CPH2119`) | **NOT VERIFIED (Device Locked)** | Compiled (`tsc --noEmit` 0 errors, `assembleRelease` PASS 1m 57s) & installed (`adb install -r` Success); live UI capture blocked by device lockscreen (`9228B` dump) |
| Streaming Provider Playback (`Rathinamo` in isolated `userData`) | Windows (Electron) | **FAIL** | Electron console: `Failed to load resource: the server responded with a status of 403 ()` (`https://www.jiosaavn.com/api.php?...`) |
| Android Emulator SDK (`Nocturne_Test_Android_A` / `B`) | Android Emulators | **BLOCKED** | Installed `cmdline-tools;latest-2` (`12.0`); `avdmanager.bat` still fails with `Error: "emulator" package must be installed!` due to SDK root/XML v4 mismatch |
| Full Queue Ops (Reorder/Clear/Auto-Next) & Streaming Simultaneous Playback | Windows + Android | **NOT VERIFIED** | `QUEUE_SYNC` wired in `syncProtocol.ts`/`syncStore.ts`; multi-track reorder/clear UI E2E not yet automated |
| Music Sync Room (`#1WMTY2 • synchronized`, `CHAT` tab, Mini Player, Bottom Nav) | Android (`CPH2119`) | **PASS** | Live `adb screencap` (`live_phone.png`) + zero crashes in `logcat` |
| Two-Emulator Multi-Device Sandbox (`Nocturne_Test_Android_A` / `B`) | Android Emulators | **NOT VERIFIED (Blocked)** | `Error: "emulator" package must be installed!` |
| Windows Host -> Android Join (TCP `47821`) | Windows -> Android | **NOT VERIFIED (Blocked)** | Blocked by Windows `Public` Wi-Fi profile (`Airtel_Jkc`) |
