# Eclune Crash Reporting & Diagnostics Architecture

## Privacy-First Design

- **No silent auto-upload**: Crash reports and diagnostic bundles are never uploaded without explicit user consent (`ask` by default; configurable in **Settings → Privacy & Diagnostics**).
- **Automatic Redaction** (`src/services/diagnostics/redaction.ts`, `electron/diagnostics.ts`, `EcluneDiagnosticsModule.kt`):
  - Strips `Bearer` tokens, `Authorization`, `Cookie`, `apiKey`, `secret`, `password` values.
  - Redacts Windows/POSIX user home directory names (`C:\Users\[USER]\...`, `/Users/[USER]/...`) and Android `/storage/emulated/...` paths.
  - Redacts email addresses.

## Error Taxonomy

Centralized categories:
`network`, `audio-playback`, `music-provider`, `sync-session`, `storage-backup`, `update`, `native-crash`, `ui-render`, `unknown`.

## Windows Desktop (`D:\Music\Eclune`)

- **Main Process** (`electron/diagnostics.ts`):
  - Starts Electron `crashReporter` with `uploadToServer: false` (local minidumps in `app.getPath('crashDumps')`).
  - Captures `uncaughtException`, `unhandledRejection`, `render-process-gone`, and `child-process-gone`.
  - Maintains rotating logs (`userData/logs/eclune.log`, max 2 MB, 5 files) and `last-session-state.json` to detect unclean exits on next launch.
- **Renderer** (`src/services/diagnostics/diagnosticsService.ts`, `RootErrorBoundary.tsx`, `PageErrorBoundary.tsx`):
  - Captures `window.onerror`, `unhandledrejection`, React render errors, and up to 100 redacted breadcrumbs.
  - `CrashRecoveryBanner` prompts the user after an unexpected shutdown; `ReportProblemModal` generates a previewable, copyable, exportable JSON bundle.

## Android (`D:\Music\Eclune-Android`)

- **Native** (`EcluneDiagnosticsModule.kt`, `MainApplication.kt`):
  - Installs `Thread.setDefaultUncaughtExceptionHandler` in `MainApplication.onCreate()` to persist redacted crash details to `filesDir/diagnostics/last_native_crash.json` before delegating.
  - Queries `ActivityManager.getHistoricalProcessExitInfo` (Android 11+ / API 30+) for `REASON_CRASH`, `REASON_CRASH_NATIVE`, and `REASON_ANR`.
  - Maintains rotating logs (`filesDir/logs/eclune.log`, max 2 MB, 5 files).
- **React Native** (`diagnosticsService.ts`, `RootErrorBoundary.tsx`, `DiagnosticsModal.tsx`):
  - Hooks `ErrorUtils.setGlobalHandler` and `RootErrorBoundary`.
  - Provides `CrashRecoveryBanner`, `DiagnosticsModal` (with system Share/Export and JSON preview), and `Settings → Privacy & Diagnostics`.

## Optional Backend Collector Activation

No backend secrets or live Sentry DSN are embedded in the repository. To enable remote collection in a future release, configure an authenticated collector endpoint or Sentry DSN via build-time environment configuration and wire `createAndQueueReport()` submission only when `consentMode === 'always'` or user-confirmed.
