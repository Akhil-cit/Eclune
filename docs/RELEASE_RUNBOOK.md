# Eclune Release Runbook

## 1. Pre-Release Checklist

1. Ensure `package.json` (`D:\Music\Eclune\package.json`) and `android/app/build.gradle` (`versionName` and incremented `versionCode`) match the target semantic version (e.g. `0.2.1`, `versionCode 3`).
2. Run typechecks and unit tests:
   ```powershell
   npx tsc --noEmit
   npx vite build
   node --experimental-strip-types tests/updates_and_diagnostics.test.mjs
   ```
3. Run Android typecheck & APK build:
   ```powershell
   cd D:\Music\Eclune-Android
   npx tsc --noEmit
   cd android && .\gradlew.bat assembleRelease --no-daemon
   ```

## 2. Automated GitHub Actions Release

`.github/workflows/release.yml` triggers on tags matching `v*`:
- Builds TypeScript & Vite bundle
- Packages Windows NSIS installer (`release/*.exe`, `release/*.blockmap`, `release/latest.yml`)
- Generates `release/SHA256SUMS.txt`
- Creates a draft GitHub Release for maintainer review before publishing.

## 3. Android Signing & Publication

- Sign `Eclune-Android-<version>.apk` with the same release keystore used for previous releases so `EcluneUpdaterModule` signing-certificate verification succeeds on in-place upgrades.
- Attach `Eclune-Android-<version>.apk` and update `SHA256SUMS.txt` with its SHA-256 hash before publishing the GitHub Release.
