# Eclune — Production Readiness & Regression Audit

**Date**: 2026-12-11
**Target Release**: `v0.2.4` (`versionCode=6` on Android)

## 1. Confirmed Defects & Root-Cause Fixes

| Area | Confirmed Defect | Root Cause | Fix & Status |
| --- | --- | --- | --- |
| **Brat Lyrics Clipping** | Bottom of descenders (`g`, `p`, `q`, `y`, `j`, multilingual glyphs) clipped in `BratLyricsView` | `includeFontPadding: false` combined with `lineHeight: 1.05 * fontSize` and `maxHeight: squareSize` | Enabled `includeFontPadding: true`, increased `lineHeight` to `1.32 * fontSize`, added vertical padding, removed `maxHeight` clip (**PASS**) |
| **Spotify Lyrics 0:00 Blank Space** | Large blank top area (36% viewport height) above first lyric line at `0:00` | `topPad = viewportHeight * 0.36` forced line 0 to start mid-screen | Replaced with `paddingTop: 18`, kept `targetY = 0` for lines 0–1, added `"Instrumental intro"` pill for intros > 2.5s (**PASS**) |
| **Return to Current Lyrics** | Hardcoded down arrow; inconsistent state restoration | Hardcoded `<ArrowDown />` and missing `RETURNING` state | Added `FOLLOWING \| USER_SCROLLING \| DETACHED \| RETURNING` state machine, dynamic `ArrowUp`/`ArrowDown` based on active line vs scroll position, full-text pill, and Desktop direction arrow fix (**PASS**) |
| **Home Language Filters** | Selecting `Tamil` still displayed Apple Music US English Christmas Top 50 chart | `HomeScreen`/`HomePage` & `loadHomeDiscovery` unconditionally fetched/rendered US charts above language shelves | Scoped US/Global charts to `All`/`English`, made genre discovery language-aware (`genre:<id>:<lang>`), added cancellation guards (**PASS**) |
| **Persistent Post-Update Banner** | `Updated to Eclune v0.2.3` banner stayed visible across Home & Settings | No auto-dismiss timer or persisted acknowledgement per `versionCode` | Added 6s auto-dismiss timer, persisted `ACK_UPDATED_KEY`, `View` navigates to Software Update & acknowledges (**PASS**) |
| **Direct-to-Latest Updater** | Only checked `/releases/latest`, could miss out-of-order or skipped versions | Single-release endpoint without platform asset/channel filtering | Added `/releases?per_page=20` + `selectBestCompatibleRelease` + `buildCumulativeReleaseNotes` (**PASS**) |

## 2. Automated Checks

- Desktop `npx tsc --noEmit`: **PASS**
- Desktop `npx vite build` & `Eclune Setup 0.2.4.exe`: **PASS** (pending final packaging completion)
- Android `npx tsc --noEmit`: **PASS** (`A_TSC=0`)
- Direct-to-latest, skipped-version, semver & redaction unit tests (`tests/updates_and_diagnostics.test.mjs`): **PASS**
