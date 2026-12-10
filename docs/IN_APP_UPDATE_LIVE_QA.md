# Eclune — Live In-App Update QA Report (v0.2.3 → v0.2.4)

**Date**: 2026-12-11
**Target Release**: `v0.2.4` (`versionCode=6`)

## 1. Direct-to-Latest Version Selection Algorithm

Both Desktop (`electron/updater.ts`) and Android (`src/stores/updateStore.ts`) fetch `https://api.github.com/repos/Akhil-cit/Eclune/releases?per_page=20` and run `selectBestCompatibleRelease(releases, currentVersion, platform, 'stable')`:
1. Excludes `draft: true` and `prerelease: true` on the `stable` channel.
2. Parses semantic versions (`0.2.9 < 0.2.10`, `0.9.0 < 0.10.0`, `0.9.9 < 1.0.0`, `1.0.0-beta < 1.0.0`) and filters to `version > currentVersion`.
3. Requires a valid platform asset (`.apk` on Android, `.exe` on Windows) hosted on an HTTPS trusted GitHub domain.
4. Selects the highest semantic version regardless of publication order, and aggregates cumulative release notes across all skipped versions via `buildCumulativeReleaseNotes`.

## 2. Post-Update Notification Lifecycle

- `LAST_VERSION_KEY` tracks the last launched `versionCode`; `ACK_UPDATED_KEY` persists acknowledgement of the completed upgrade.
- On first launch after an upgrade, a one-time `Updated to Eclune v0.2.x` banner displays, auto-dismisses after **6 seconds**, and persists acknowledgement on auto-dismiss, manual `X`, or tapping `View` (which opens `SoftwareUpdateScreen` showing What's New for the installed version).

## 3. Data Preservation & Skipped-Version Migrations

- Android retains `com.nocturne.music` internal `applicationId` and `AsyncStorage` keys (`eclune:*`, `nocturne:*`), preserving Liked Songs, playlists (including 850-track playlists), listening history, Insights, Smart Mix, queue, and Music Sync settings across skipped-version upgrades.
- Primary device remains on `v0.2.3` (`versionCode=5`) so the user can verify the `v0.2.3 → v0.2.4` in-app update notification directly.
