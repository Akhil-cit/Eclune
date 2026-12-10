# Eclune — Live In-App Update UX & Lifecycle QA Report

**Date**: 2026-12-10
**Device**: `CPH2119` (`S4PBC67585CQZTNJ`)

---

## 1. Root-Cause Findings from `v0.2.0` Live Test

1. **Incorrect `View` Navigation**:
   - **Root cause**: Tapping `View` on the `Eclune v0.2.1 available` banner in `App.tsx` called `switchTab('settings')`, which scrolled to the top of `SettingsScreen` (5-Band Equalizer) instead of a dedicated Software Update screen.
   - **Fix**: Added `{ type: 'software-update' }` (`openSoftwareUpdate()`) to `navigationStore.ts` and `SoftwareUpdateScreen.tsx` in `DetailModals.tsx` (Android) and `/updates` (`SoftwareUpdatePage.tsx`) on Desktop. All update entry points (banner `View`, global progress pill, Android notification tap, Settings → `Open Software Update`) now navigate directly to the dedicated Software Update screen with a functional Back button.
2. **Disappearing Download Button on 4G / Mobile Data**:
   - **Root cause**: When `wifiOnly` was `true` and the device was on 4G, `downloadUpdate()` transitioned `status` to `'error'`. `SettingsScreen.tsx` only rendered `Download APK` when `status === 'available'`, hiding the download button completely.
   - **Fix**: Implemented a centralized persistent state machine (`idle`, `checking`, `up-to-date`, `available`, `waiting-for-wifi`, `preparing`, `downloading`, `paused`, `cancelled`, `verifying`, `ready`, `awaiting-permission`, `awaiting-confirmation`, `installing`, `restart-required`, `updated`, `download-failed`, `verification-failed`, `installation-failed`). On 4G with Wi-Fi-only enabled, the updater transitions to `waiting-for-wifi`, displays the actual download size, and offers **Download on Mobile Data Once** (without changing permanent preferences), **Disable Wi-Fi-Only & Download**, and **Wait for Wi-Fi / Cancel**.
3. **Raw Markdown & Truncated Release Notes**:
   - **Fix**: Added a custom Markdown renderer (`###` headings, `**bold**`, `` `code` ``, `- ` bullets) with **Read More / Show Less** on both Android and Desktop.
4. **Background Download & Notification Lifecycle**:
   - **Fix**: `EcluneUpdaterModule.kt` now checks available internal cache storage (`StatFs`), posts live progress notifications (`eclune_updates` channel, percentage, MB downloaded, Cancel action, tap-to-open Software Update), updates to `Verifying Eclune...`, then `Eclune update ready to install`, and persists verified APK metadata in `SharedPreferences` (`eclune_updater_state`) for recovery across process restarts.

---

## 2. Bootstrap Compatibility Analysis

- The previously installed `v0.2.0` (`versionCode 2`) APK on `CPH2119` contains the older `SettingsScreen` updater UI and cannot retroactively receive the new `SoftwareUpdateScreen` until upgraded.
- **Bootstrap Path**:
  - `Eclune-Android-0.2.2.apk` (`versionCode 4`) was built and staged locally in `D:\Music\Eclune\release\Eclune-Android-0.2.2.apk` (with the repaired updater). Because `CPH2119` was disconnected from USB (`adb` offline) during the final build step, `v0.2.2` could not be pushed via `adb install -r` automatically.
  - **Published Target Release**: **`v0.2.3`** (`versionCode 5`) is published on GitHub Releases (`https://github.com/Akhil-cit/Eclune/releases/tag/v0.2.3`).
  - If `CPH2119` is still on `v0.2.0`, either install `Eclune-Android-0.2.2.apk` once via USB (`adb install -r`) to test the full `v0.2.2 → v0.2.3` notification-driven experience, or update directly from `v0.2.0 → v0.2.3` (temporarily toggling Wi-Fi-only off if on 4G), after which `v0.2.3` contains the complete new Software Update lifecycle.

---

## 3. Published Release `v0.2.3` Verification

- **Release URL**: https://github.com/Akhil-cit/Eclune/releases/tag/v0.2.3
- **Android Version**: `0.2.3` (`versionCode=5`)
- **Signing Certificate SHA-256**: `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` (matches installed `0.2.0`)
- **Pre-Publication Checks**:
  - Desktop `npx tsc --noEmit` & `npx vite build` & `Eclune Setup 0.2.3.exe`: **PASS**
  - Android `npx tsc --noEmit` & `.\gradlew.bat assembleRelease --no-daemon`: **PASS**
  - Unit tests (`tests/updates_and_diagnostics.test.mjs`): **PASS**
