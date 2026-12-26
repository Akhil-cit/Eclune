# Android Security & Google Play Protect Audit (`v0.2.5` / pre-`v0.3.0`)

**Date:** 2026-12-26  
**Package ID:** `com.nocturne.music`  
**Inspected APK:** `D:\Music\Eclune-Android\android\app\build\outputs\apk\release\app-release.apk` (`versionCode 7`, `versionName "0.2.5"`)  
**APK SHA-256:** `9C48D0BCC625A0EA6B7E27FA8C57365413C770D59DCD8DE650BA688EA2E496E6`  
**SDK Targets:** `minSdkVersion 24`, `targetSdkVersion 36`, `compileSdkVersion 37`

## 1. Confirmed Root Causes & Risk Factors

| Severity | Finding | Evidence |
| --- | --- | --- |
| **Critical** | **Signed with public Android Debug keystore** | `apksigner verify --print-certs` reports `DN: CN=Android Debug, OU=Android, O=Unknown, L=Unknown, ST=Unknown, C=US`, SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`. Sideloaded APKs signed with the globally shared debug key are frequently flagged by Google Play Protect heuristics. |
| **High** | **`REQUEST_INSTALL_PACKAGES` + sideloaded distribution** | Declared in `AndroidManifest.xml:5` for the in-app GitHub Releases APK updater. Combined with the public debug signing key, this strongly correlates with Play Protect warnings. |
| **Medium** | **Global `android:usesCleartextTraffic="true"`** | Declared in `AndroidManifest.xml:22`. Intended for LAN Wi-Fi Sync (`ws://<local-ip>`), but enables cleartext HTTP globally instead of restricting it via `network_security_config.xml`. |
| **Medium** | **`RECORD_AUDIO` permission declared** | Declared in `AndroidManifest.xml:11` and requested at runtime in `NowPlayingModal.tsx:216` with no active native Kotlin `AudioRecord` / `MediaRecorder` / `Visualizer` usage found in the codebase. |
| **Low** | **`FOREGROUND_SERVICE_DATA_SYNC`** | Declared in `AndroidManifest.xml:8` for `NocturneImportService` (exported=`false`). |

### Positive Security Controls Verified
- `android:allowBackup="false"`
- `EcluneQrScannerActivity` and `NocturneImportService` are `android:exported="false"`
- `FileProvider` is `android:exported="false"` with `grantUriPermissions="true"`
- `CAMERA` permission marked `android:required="false"` and used strictly by the QR scanner (`EcluneQrScannerActivity`)
- Up-to-date `targetSdkVersion = 36`, `compileSdkVersion = 37`
- No malware, spyware, SMS, call-log, location, accessibility, or device-admin permissions present.

## 2. Release Gate Decision (§14.J)

- **Android `v0.3.0` public release is HELD** until:
  1. A **dedicated private release keystore** is created by the project owner (and backed up securely; **never** committed to Git). *Note: switching from the debug keystore to a new release keystore requires a one-time reinstall for existing users because Android enforces signature continuity on in-place upgrades.*
  2. Unused `RECORD_AUDIO` permission is removed and `usesCleartextTraffic="true"` is replaced with a scoped `network_security_config.xml` permitting cleartext only on local RFC1918 LAN addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `localhost`).
  3. The signed production APK is scanned with Google Play Protect enabled on an isolated device, and if a warning persists, submitted via Google's official Play Protect appeal process.
- **Windows `v0.3.0` proceeds independently** because it is unaffected by Android Play Protect.

## 3. Ready-to-Submit Google Play Protect Appeal Template (After Private Signing)

> **Package ID:** `com.nocturne.music`  
> **App Name:** Eclune  
> **Repository:** https://github.com/Akhil-cit/Eclune  
> **Version / versionCode:** *(fill after signing production APK)*  
> **APK SHA-256:** *(fill from `SHA256SUMS.txt`)*  
> **Signing Cert SHA-256:** *(fill from `apksigner verify --print-certs`)*  
> **Summary:** Eclune is an open-source, Apache 2.0 licensed local-first music player. It requests `INTERNET`/`FOREGROUND_SERVICE_MEDIA_PLAYBACK` for audio playback, `POST_NOTIFICATIONS` for media controls and update alerts, optional `CAMERA` for scanning local QR room invitations (`eclune://sync/join`), and `REQUEST_INSTALL_PACKAGES` strictly for user-confirmed updates downloaded over HTTPS from the official GitHub Releases repository (`Akhil-cit/Eclune`). No silent installations, tracking, or harmful behavior occur.
