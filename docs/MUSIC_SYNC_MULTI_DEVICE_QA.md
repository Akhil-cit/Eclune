# Nocturne Music Sync — Multi-Device QA & Root-Cause Report

**Date:** 2026-12-06  
**Desktop:** `D:\Music\nocturne`  
**Android:** `D:\Music\nocturne-android`

## 1. Root Cause of Windows-Host -> Android-Join Failure
- **Symptom:** Android discovered the Windows-hosted room (`velvet-echo's Room`, `62N443`) via UDP port `47822`, but tapping **Join** or entering the 6-character code failed with `Could not connect to host. Verify the address and local network.`
- **Root Cause 1 (Fixed):** `AndroidManifest.xml` had `android:usesCleartextTraffic="${usesCleartextTraffic}"` (evaluating to `false` in release builds), blocking `ws://<hostIp>:47821`. Fixed by setting `android:usesCleartextTraffic="true"`.
- **Root Cause 2 (External OS Policy):** Windows Wi-Fi (`Airtel_Jkc`) is set to `NetworkCategory: Public` (`Get-NetConnectionProfile`), and no Administrator-level inbound firewall rule exists for TCP `47821`.
  - **Resolution:** Set `Airtel_Jkc` to **Private** in Windows Settings (Network & Internet -> Wi-Fi -> Properties), or run in an **Administrator PowerShell**:
    ```powershell
    New-NetFirewallRule -DisplayName "Nocturne Sync LAN (TCP 47821)" -Direction Inbound -Protocol TCP -LocalPort 47821 -Action Allow
    ```

## 2. Test Matrix
| Scenario | Status | Notes |
| :--- | :--- | :--- |
| **Android Host -> Windows Participant** | **PASS** | Verified on `CPH2119` + Windows Electron (`U7S1JS`, `F5UNHE`) |
| **Windows Host -> Android Participant (UDP Discovery)** | **PASS** | Verified (`velvet-echo's Room` / `62N443` discovered on `CPH2119`) |
| **Windows Host -> Android Participant (TCP/WS)** | **BLOCKED (OS Firewall)** | Blocked by Windows `Public` Wi-Fi profile on TCP `47821` |
| **Two Android Emulators (`emulator -list-avds`)** | **NOT VERIFIED** | No AVDs configured on host (`emulator -list-avds` returned empty) |

## 3. Build Locations
- **Desktop:** `D:\Music\nocturne\release\Nocturne Setup 0.2.0.exe`
- **Android:** `D:\Music\nocturne-android\android\app\build\outputs\apk\release\app-release.apk`
