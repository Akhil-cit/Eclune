# Eclune — Desktop vs. Android Feature Parity Matrix

| Feature | Desktop (`D:\Music\Eclune`) | Android (`D:\Music\Eclune-Android`) | Status |
| --- | --- | --- | --- |
| Home Greeting & Language Filter Chips | Yes (`All`..`Spanish`) | Yes (sticky `All`..`Spanish` + persisted) | **PARITY** |
| Chart Discovery (`Top 50 Hits · Apple Music US`, `Top 150 Hits`) | Yes | Yes (scoped to `All`/`English`) | **PARITY** |
| Language-Based Trending & Language-Aware Genres | Yes | Yes | **PARITY** |
| Genre-Based Smart Mix (B1–B3, no 4h TTL) | Yes | Yes | **PARITY** |
| Spotify Lyrics + Return to Current Lyrics (Dynamic Arrow) | Yes | Yes | **PARITY** |
| Brat, Constellation, Cinematic, Glow Rain, Messages Lyrics | Yes | Yes (Brat & Cinematic clipping fixed) | **PARITY** |
| Dedicated Software Update Screen & Markdown Notes | Yes (`/updates`) | Yes (`SoftwareUpdateScreen`) | **PARITY** |
| Background Update Download & Native Verification | Yes (`electron-updater`) | Yes (`EcluneUpdaterModule` + Notification) | **PARITY** |
| Crash Reporting, Redaction & Diagnostics | Yes (`crashReporter` + logs) | Yes (`ApplicationExitInfo` + logs) | **PARITY** |
| Music Sync (LAN Discovery + WebSocket + Shared Queue) | Yes | Yes | **PARITY** |
| Desktop Transparent Edge Overlay & Mini Window | Yes | N/A (Android Media3 Notification + Lockscreen) | **PLATFORM-SPECIFIC** |
