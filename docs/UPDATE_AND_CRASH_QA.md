# Update & Crash Reporting QA Report

**Date**: 2026-12-10
**Scope**: Desktop (`D:\Music\Eclune`) and Android (`D:\Music\Eclune-Android`)

## Automated Verification Results

| Check | Command | Result |
| --- | --- | --- |
| Desktop TypeScript | `npx tsc --noEmit` | **PASS** (0 errors) |
| Desktop Vite + Electron build | `npx vite build` | **PASS** (renderer, main, preload built) |
| Android TypeScript | `npx tsc --noEmit` | **PASS** (0 errors) |
| Semver, URL security, Redaction & Taxonomy unit tests | `node --experimental-strip-types tests/updates_and_diagnostics.test.mjs` | **PASS** |
| Android Release APK (`EcluneDiagnosticsModule`, `EcluneUpdaterModule`, `FileProvider`, `AndroidManifest.xml`) | `.\gradlew.bat assembleRelease --no-daemon` | **PASS** (`BUILD SUCCESSFUL in 1m 29s`) |

## Implemented & Verified Capabilities

- **In-App Updates**:
  - Semantic version comparison & downgrade rejection (`src/services/updates/semver.ts`).
  - HTTPS-only trusted GitHub release host validation.
  - Desktop `electron-updater` lifecycle + GitHub Releases fallback with ETag caching (`electron/updater.ts`).
  - Android native APK streaming downloader, SHA-256 verification, package/versionCode/signing-certificate validation, `REQUEST_INSTALL_PACKAGES` check, and `FileProvider` `PackageInstaller` launch (`EcluneUpdaterModule.kt`).
  - Settings → About & Updates UI, header/banner notifications, and navigation badge indicators on both platforms.
- **Crash Reporting & Diagnostics**:
  - Electron `crashReporter` (local minidumps, `uploadToServer: false`), `uncaughtException`, `unhandledRejection`, `render-process-gone`, `child-process-gone`, rotating logs, and previous-session crash marker (`electron/diagnostics.ts`).
  - Android `Thread.setDefaultUncaughtExceptionHandler`, `ApplicationExitInfo` (`REASON_CRASH` / `REASON_CRASH_NATIVE` / `REASON_ANR`), rotating logs, and `ErrorUtils` global handler (`EcluneDiagnosticsModule.kt`).
  - `RootErrorBoundary`, `CrashRecoveryBanner`, `ReportProblemModal` / `DiagnosticsModal` with redacted bundle preview, copy, save-to-file, and share/export.
  - Privacy consent controls (`ask`, `always`, `never`) and one-click local diagnostic clearing.
