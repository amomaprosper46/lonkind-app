---
description: Lonkind brand identity guardrails and verified Hosting/Android deploy invariants.
---

# Lonkind Project Standards

## 1. Brand & Visual Identity
- Lonkind is an everyday social, creator, and live-entertainment app — never an AI chatbot tool.
- **No AI clichés in logos or app icons**: Do NOT place four-point sparkles (`✦`), floating dots, or glowing orbs beside an `"L"` or brand wordmark. Use bold, clean, handcrafted geometric forms (interlocking human/social shapes, ribbon/chat/play geometry, high-contrast silhouettes).
- Whenever updating the app logo/icon, keep web (`public/logo.png`, `public/icon-192x192.png`, `public/icon-512x512.png`, `src/app/icon.png`, `src/app/apple-icon.png`) and Android launcher icons/splashes (`android/app/src/main/res/`) synchronized.

## 2. Verified Deploy & Release Commands (Windows PowerShell)
- **Hosting deploys**: Next.js 16 Turbopack hangs on `firebase deploy` in this repo (`cpus: 1`). Always set `$env:IS_WEBPACK_TEST = '1'` before running `npx -y firebase-tools deploy --only hosting ...`.
- **Android APK releases**: Always bump both `versionCode` + `versionName` in `android/app/build.gradle` and `APK_VERSION` / `APK_VERSION_CODE` in `src/app/download/page.tsx`, build with `.\gradlew.bat assembleRelease`, verify certificate SHA-256 against `public/.well-known/assetlinks.json`, and copy to `public/downloads/lonkind.apk`.
- **Permissions**: Never deploy or push to `origin/main` without explicit user approval.
