#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadTsModule } = require('./helpers.cjs');

const manifest = loadTsModule('src/lib/gift-animation-manifest.ts');
const quality = loadTsModule('src/lib/gift-quality-profile.ts');
const assetCacheMod = loadTsModule('src/lib/gift-asset-cache.ts');
const brokerMod = loadTsModule('src/lib/gift-event-broker.ts');
const queueMod = loadTsModule('src/lib/gift-queue-manager.ts', {
  './gift-event-broker': brokerMod,
});

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS [gift-animations]: ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.error(`FAIL [gift-animations]: ${name} -> ${err.message}`);
  }
}

async function main() {
  await runTest('1. 3-Act Choreography: smooth Entrance -> Showcase -> Exit envelope transitions', async () => {
    const spec = manifest.resolveGiftVisualSpec('yacht');
    const start = manifest.evaluateChoreographyPhase(0, spec.acts);
    const midEntrance = manifest.evaluateChoreographyPhase(spec.acts.totalDurationMs * 0.08, spec.acts);
    const showcase = manifest.evaluateChoreographyPhase(spec.acts.totalDurationMs * 0.5, spec.acts);
    const midExit = manifest.evaluateChoreographyPhase(spec.acts.totalDurationMs * 0.92, spec.acts);
    const end = manifest.evaluateChoreographyPhase(spec.acts.totalDurationMs, spec.acts);

    assert.strictEqual(start.act, 'entrance');
    assert.strictEqual(start.envelopeAlpha, 0);
    assert.strictEqual(midEntrance.act, 'entrance');
    assert.ok(midEntrance.envelopeAlpha > 0 && midEntrance.envelopeAlpha < 1);
    assert.strictEqual(showcase.act, 'showcase');
    assert.strictEqual(showcase.envelopeAlpha, 1);
    assert.strictEqual(midExit.act, 'exit');
    assert.ok(midExit.envelopeAlpha > 0 && midExit.envelopeAlpha < 1);
    assert.strictEqual(end.act, 'exit');
    assert.strictEqual(end.envelopeAlpha, 0);
  });

  await runTest('2. Adaptive Quality: selects high, balanced, and lite tiers from device & network signals', async () => {
    const liteSaveData = quality.resolveAdaptiveQualityProfile({ saveData: true, viewportWidth: 1440 }, 'auto');
    assert.strictEqual(liteSaveData.tier, 'lite');
    assert.strictEqual(liteSaveData.allowHeavy3DGlb, false);
    assert.strictEqual(liteSaveData.allowPrefetch, false);

    const liteSlowNet = quality.resolveAdaptiveQualityProfile({ effectiveType: '3g', viewportWidth: 1280 }, 'auto');
    assert.strictEqual(liteSlowNet.tier, 'lite');

    const balancedMobile = quality.resolveAdaptiveQualityProfile(
      { effectiveType: '4g', downlinkMbps: 10, deviceMemoryGb: 4, hardwareConcurrency: 8, viewportWidth: 390 },
      'auto'
    );
    assert.strictEqual(balancedMobile.tier, 'balanced');
    assert.strictEqual(balancedMobile.maxDpr, 1.5);

    const highDesktop = quality.resolveAdaptiveQualityProfile(
      { effectiveType: '4g', downlinkMbps: 25, deviceMemoryGb: 8, hardwareConcurrency: 8, viewportWidth: 1440 },
      'auto'
    );
    assert.strictEqual(highDesktop.tier, 'high');
    assert.strictEqual(highDesktop.maxDpr, 2);

    const manualLite = quality.resolveAdaptiveQualityProfile({ viewportWidth: 1920, deviceMemoryGb: 16 }, 'lite');
    assert.strictEqual(manualLite.tier, 'lite');
  });

  await runTest('3. Accessibility: reduced-motion and disable-animations override cleanly', async () => {
    assert.strictEqual(
      quality.resolveEffectiveAnimationsMode({ userMode: 'disabled', osPrefersReducedMotion: false }),
      'disabled'
    );
    assert.strictEqual(
      quality.resolveEffectiveAnimationsMode({ userMode: 'reduced', osPrefersReducedMotion: false }),
      'reduced'
    );
    assert.strictEqual(
      quality.resolveEffectiveAnimationsMode({ userMode: 'full', osPrefersReducedMotion: true }),
      'reduced'
    );
    assert.strictEqual(
      quality.resolveEffectiveAnimationsMode({ userMode: 'full', settingsReduceMotion: true }),
      'reduced'
    );
    assert.strictEqual(
      quality.resolveEffectiveAnimationsMode({ userMode: 'full', settingsReduceMotion: false, osPrefersReducedMotion: false }),
      'full'
    );
  });

  await runTest('4. LRU Asset Cache: tracks hits/misses and evicts least-recently-used entries under budget', async () => {
    const cache = new assetCacheMod.GiftAssetCacheManager({ maxEntries: 2, maxBytes: 1024 * 512 });
    cache.put('https://lonkind.com/a.json', 'lottie_json', { a: 1 }, 100);
    cache.put('https://lonkind.com/b.json', 'lottie_json', { b: 2 }, 100);
    // Access `a` so `b` becomes least-recently-used
    assert.ok(cache.get('https://lonkind.com/a.json'));
    cache.put('https://lonkind.com/c.json', 'lottie_json', { c: 3 }, 100);

    assert.strictEqual(cache.get('https://lonkind.com/b.json'), null);
    assert.ok(cache.get('https://lonkind.com/a.json'));
    assert.ok(cache.get('https://lonkind.com/c.json'));
    const stats = cache.getStats();
    assert.strictEqual(stats.entryCount, 2);
    assert.ok(stats.evictions >= 1);
    cache.clear();
    assert.strictEqual(cache.getStats().entryCount, 0);
  });

  await runTest('5. Queue Protection: prunes stale gifts beyond TTL and caps depth by priority value', async () => {
    const now = 2_000_000;
    const items = [];
    for (let i = 0; i < 16; i++) {
      items.push({
        queueId: `q_${i}`,
        giftId: `gift_${i}`,
        giftName: `Gift ${i}`,
        giftIcon: '🎁',
        price: (i + 1) * 100,
        senderId: 'u1',
        senderName: 'User',
        combo: 1,
        contributors: ['User'],
        displaySenderLabel: 'User',
        enqueuedAtMs: now - 1000,
        lastStackedAtMs: i === 0 ? now - 60_000 : now - 500, // item 0 is stale (>45s)
      });
    }
    const bounded = queueMod.pruneAndBoundGiftQueue(items, now);
    assert.strictEqual(bounded.length, queueMod.MAX_GIFT_QUEUE_DEPTH);
    assert.strictEqual(bounded.some((x) => x.queueId === 'q_0'), false, 'Stale item should be pruned');
    assert.strictEqual(bounded[0].price, 1600, 'Highest-value gift should be prioritized first');
  });

  await runTest('6. Cleanup, Zero-Cloudflare & Unchanged-Catalog Invariants', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

    const alphaLayer = read('src/components/social/gifts/AlphaVideoLayer.tsx');
    const stage = read('src/components/social/gifts/CinematicGiftStage.tsx');
    const previewLab = read('src/components/social/gifts/DevGiftPreviewLab.tsx');
    const takeover = read('src/components/social/gifts/GiftTakeoverEngine.tsx');
    const phoenix = read('src/components/social/gifts/Phoenix3DGift.tsx');
    const liveView = read('src/components/social/live-stream-view.tsx');

    // No Cloudflare additions in new gift animation modules
    for (const [label, src] of [
      ['AlphaVideoLayer', alphaLayer],
      ['CinematicGiftStage', stage],
      ['DevGiftPreviewLab', previewLab],
    ]) {
      assert.strictEqual(/cloudflarestream\.com/i.test(src), false, `${label} must not add Cloudflare Stream`);
    }

    // Full WebGL disposal present
    assert.ok(alphaLayer.includes('WEBGL_lose_context') && alphaLayer.includes('deleteTexture'));
    assert.ok(takeover.includes('WEBGL_lose_context') && takeover.includes('deleteProgram'));
    assert.ok(phoenix.includes('forceContextLoss'));

    // Zero missing /gifts/audio/*.mp3 404 requests
    assert.strictEqual(takeover.includes('/gifts/audio/'), false, 'GiftTakeoverEngine must not fetch missing MP3s');
    assert.strictEqual(liveView.includes('/gifts/audio/'), false, 'live-stream-view must not fetch missing MP3s');

    // Existing GIFT_CATALOG prices strictly unchanged
    for (const [id, price] of [
      ['rose', 10],
      ['heart', 25],
      ['perfume', 100],
      ['ring', 500],
      ['diamond', 1000],
      ['crown', 2500],
      ['car', 5000],
      ['rocket', 10000],
      ['yacht', 30000],
      ['phoenix', 40000],
    ]) {
      const re = new RegExp(`id:\\s*'${id}'[\\s\\S]{0,120}price:\\s*${price}\\b`);
      assert.ok(re.test(liveView), `Existing gift ${id} price (${price}) must remain unchanged`);
    }
  });

  await runTest('7. True Real-Time 3D Three.js WebGL Cinema Stage (Yacht, Supercar, Rocket, Crown GLB, Diamond) & Micro-FX', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

    const threeStage = read('src/components/social/gifts/ThreeGiftCinemaStage.tsx');
    const microOverlay = read('src/components/social/gifts/MicroGiftBurstOverlay.tsx');
    const cinemaStage = read('src/components/social/gifts/CinematicGiftStage.tsx');
    const cinemaAudio = read('src/lib/gift-cinema-audio.ts');
    const liveView = read('src/components/social/live-stream-view.tsx');

    // True 3D WebGL engine with full GPU disposal & ZERO flat-paper JPEG overlays on stage
    assert.ok(threeStage.includes('THREE.WebGLRenderer') && threeStage.includes('forceContextLoss()'), 'ThreeGiftCinemaStage must render true 3D WebGL with deterministic disposal');
    assert.ok(threeStage.includes('build3DLuxuryYacht') && threeStage.includes('LONKIND') && threeStage.includes('YACHT_SHOUTS'), 'ThreeGiftCinemaStage must build 3D Luxury Yacht with signature nameplate & dancing crowd');
    assert.ok(threeStage.includes('build3DNeonSupercar') && threeStage.includes('build3DSpaceRocket') && threeStage.includes('/gifts/golden_crown.glb'), 'ThreeGiftCinemaStage must render 3D Supercar, 3D Rocket, and load golden_crown.glb');
    assert.ok(cinemaStage.includes('ThreeGiftCinemaStage') && !cinemaStage.includes('RealisticCgiGiftStage') && !cinemaStage.includes('LuxuryYachtCinemaStage'), 'CinematicGiftStage must use true 3D WebGL stage instead of flat 2D JPEG slides');
    assert.ok(cinemaAudio.includes('REAL_GIFT_AUDIO_SOUNDBANK') && cinemaAudio.includes('export function playMicroGiftChime') && !cinemaAudio.includes('createOscillator'), 'gift-cinema-audio must play real recorded MP3 soundbank with zero synthetic oscillator tones');
    assert.ok(microOverlay.includes('MicroGiftBurstOverlay') && liveView.includes('<MicroGiftBurstOverlay'), 'LiveStreamView must wire MicroGiftBurstOverlay');

    // Verify every single /gifts/audio/*.mp3 file referenced in gift-cinema-audio.ts exists on disk (>2KB)
    const audioMatches = Array.from(cinemaAudio.matchAll(/\/gifts\/audio\/([a-z0-9\-]+\.mp3)/gi)).map((m) => m[1]);
    const uniqueFiles = Array.from(new Set(audioMatches));
    assert.ok(uniqueFiles.length >= 18, `Expected >= 18 real gift MP3 tracks, found ${uniqueFiles.length}`);
    for (const fileName of uniqueFiles) {
      const fullPath = path.join(process.cwd(), 'public', 'gifts', 'audio', fileName);
      assert.ok(fs.existsSync(fullPath), `Missing real gift audio file: ${fullPath}`);
      assert.ok(fs.statSync(fullPath).size > 2000, `Real gift audio file too small/corrupt: ${fileName}`);
    }
  });

  const passed = results.filter((r) => r.passed).length;
  console.log(`GIFT ANIMATIONS SUITE: ${passed}/${results.length} passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
