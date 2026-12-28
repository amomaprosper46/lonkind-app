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
- **Permissions (Strict User Command Only)**: NEVER run any deploy command — including full `firebase deploy` OR partial deploys (`--only firestore`, `--only firestore:rules`, `--only firestore:indexes`, `--only storage`, `--only hosting`, `--only functions`) — and NEVER push to `origin/main` unless the user explicitly commands `"deploy"` or `"commit and push"` for that specific step. Making local fixes or database cleanup must NOT trigger a deployment without explicit user authorization.

## 3. Product Architecture, UX & Safety Rules
- **Lean HomeFeed & Progressive Rollouts**: Keep promotional/retention widgets (`DailyStreakWidget`, `InviteFriendsCard`) inside Profile / Settings instead of stacking them above the home timeline. Do not dump every new module onto the main screen at once.
- **Phone Auth UX**: Always check if a phone number belongs to an existing Lonkind account before sending Sign-In OTPs; if unregistered, prompt clearly with a direct Sign-Up action instead of silently creating an account or failing late.
- **Fixed Chat Headers & Portal Call Screens**: Keep `<ActiveChatHeader>` pinned (`shrink-0`) outside the `min-h-0 flex-1 overflow-y-auto` message container (avoid window-level `scrollIntoView`). Always render full-screen call overlays via `createPortal(..., document.body)` with `fixed inset-0 w-screen h-[100dvh]` so parent containers never clip or leave gaps.
- **Audience Separation & Crawler Boundaries**: Enforce strict `'general'` vs `'mature_18'` content separation (`src/lib/content-safety-tier.ts`) across Feed, Reels, Explore, and Search. Keep public SEO assets (`robots.ts`, `sitemap.ts`, JSON-LD) limited strictly to public non-gated pages and public non-private profiles.
