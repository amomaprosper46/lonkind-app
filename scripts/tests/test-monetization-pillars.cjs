#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadTsModule } = require('./helpers.cjs');

const adsSchema = loadTsModule('src/lib/ads-schema.ts');
const proMembership = loadTsModule('src/lib/pro-membership.ts');
const creatorMonetization = loadTsModule('src/lib/creator-monetization.ts');
const shareUrl = loadTsModule('src/lib/share-url.ts');

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS [monetization]: ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.error(`FAIL [monetization]: ${name} -> ${err.message}`);
  }
}

async function main() {
  await runTest('1. Quick Update: rejects live stream ad targets & /live URLs', async () => {
    assert.strictEqual(adsSchema.isLiveAdTarget('live'), true);
    assert.strictEqual(adsSchema.isLiveAdTarget('post', '/live/live_123'), true);
    assert.strictEqual(adsSchema.isLiveAdTarget('post', '/?post=abc'), false);
    assert.strictEqual(adsSchema.AD_CTA_OPTIONS.includes('Join Live'), false);
  });

  await runTest('2. Quick Update: requires valid https/local photo or video mediaUrl', async () => {
    assert.strictEqual(adsSchema.hasPromotableMediaUrl(''), false);
    assert.strictEqual(adsSchema.hasPromotableMediaUrl('   '), false);
    assert.strictEqual(adsSchema.hasPromotableMediaUrl('javascript:alert(1)'), false);
    assert.strictEqual(adsSchema.hasPromotableMediaUrl('https://storage.googleapis.com/photo.jpg'), true);
    assert.strictEqual(adsSchema.hasPromotableMediaUrl('/og-banner.png'), true);
  });

  await runTest('3. Pillar 1: Free vs Active Pro (Weekly/Monthly/Studio/Annual) vs Expired Pro vs Super-Admin', async () => {
    const now = 1_800_000_000_000;
    const freeEnt = proMembership.resolveProEntitlements({}, now);
    assert.strictEqual(freeEnt.isPro, false);
    assert.strictEqual(freeEnt.dailyAiLimit, 15);
    assert.strictEqual(freeEnt.payoutFeeRate, 0.25);

    const activeMonthly = proMembership.resolveProEntitlements(
      { isPro: true, proPlan: 'pro_monthly', proExpiresAt: now + 10 * 86400_000 },
      now
    );
    assert.strictEqual(activeMonthly.isPro, true);
    assert.strictEqual(activeMonthly.dailyAiLimit, 200);
    assert.strictEqual(activeMonthly.payoutFeeRate, 0.2);
    assert.strictEqual(activeMonthly.creatorKeepRate, 0.8);
    assert.strictEqual(activeMonthly.daysRemaining, 10);

    const activeStudio = proMembership.resolveProEntitlements(
      { isPro: true, proPlan: 'pro_elite', proExpiresAt: now + 45 * 86400_000 },
      now
    );
    assert.strictEqual(activeStudio.dailyAiLimit, 350);

    const expiredPro = proMembership.resolveProEntitlements(
      { isPro: true, proPlan: 'pro_monthly', proExpiresAt: now - 1000 },
      now
    );
    assert.strictEqual(expiredPro.isPro, false);
    assert.strictEqual(expiredPro.payoutFeeRate, 0.25);

    const adminEnt = proMembership.resolveProEntitlements({ role: 'super_admin' }, now);
    assert.strictEqual(adminEnt.isPro, true);
    assert.strictEqual(adminEnt.isSuperAdmin === true, true);
    assert.strictEqual(adminEnt.payoutFeeRate, 0.2);
  });

  await runTest('4. Pillar 1: Pro expiry extension & Weekly/Monthly/$350 Studio/$828 Annual multi-currency pricing', async () => {
    const now = 1_800_000_000_000;
    const existing = now + 5 * 86400_000;
    const extended = proMembership.computeExtendedProExpiryMs(existing, 30, now);
    assert.strictEqual(extended, existing + 30 * 86400_000);

    const fresh = proMembership.computeExtendedProExpiryMs(now - 5000, 7, now);
    assert.strictEqual(fresh, now + 7 * 86400_000);

    assert.strictEqual(proMembership.getProPlanPrice(proMembership.PRO_PLANS.pro_weekly, 'USD'), 24.99);
    assert.strictEqual(proMembership.getProPlanPrice(proMembership.PRO_PLANS.pro_monthly, 'USD'), 79.99);
    assert.strictEqual(proMembership.getProPlanPrice(proMembership.PRO_PLANS.pro_elite, 'USD'), 350);
    assert.strictEqual(proMembership.getProPlanPrice(proMembership.PRO_PLANS.pro_elite, 'NGN'), 525000);
    assert.strictEqual(proMembership.getProPlanPrice(proMembership.PRO_PLANS.pro_annual, 'USD'), 828);
    assert.strictEqual(proMembership.getProPlanPrice(proMembership.PRO_PLANS.pro_annual, 'NGN'), 1242000);
    assert.ok(proMembership.getProPlanPrice(proMembership.PRO_PLANS.pro_annual, 'GBP') > 600);
    assert.strictEqual(adsSchema.convertUsdToAdCurrency(10, 'NGN'), 15000);
  });

  await runTest('5. Pillar 3: Creator VIP Subscription exact 80/20 zero-sum split', async () => {
    for (const price of [100, 250, 333, 1000, 25000]) {
      const split = creatorMonetization.calculateCreatorSubscriptionSplit(price);
      assert.strictEqual(split.platformFeeCoins + split.creatorDiamonds, split.totalCoins);
      assert.ok(split.platformFeeCoins > 0 && split.creatorDiamonds > split.platformFeeCoins);
    }
    assert.throws(() => creatorMonetization.calculateCreatorSubscriptionSplit(50));
  });

  await runTest('6. Pillar 4: Marketplace exact 90/10 zero-sum split & safe delivery URL validation', async () => {
    for (const price of [50, 125, 499, 2500, 100000]) {
      const split = creatorMonetization.calculateMarketplaceSplit(price);
      assert.strictEqual(split.platformFeeCoins + split.creatorDiamonds, split.totalCoins);
      assert.strictEqual(split.creatorKeepPercent, 90);
      assert.strictEqual(split.platformFeePercent, 10);
    }
    assert.strictEqual(creatorMonetization.isSafeDeliveryUrl('https://drive.google.com/file/d/123/view'), true);
    assert.strictEqual(creatorMonetization.isSafeDeliveryUrl('http://insecure.com/file.zip'), false);
    assert.strictEqual(creatorMonetization.isSafeDeliveryUrl('https://evil.com/payload.exe'), false);
    assert.strictEqual(creatorMonetization.isSafeDeliveryUrl('https://evil.com/app.apk'), false);
  });

  await runTest('7. Firestore Rules: protects Pro & adCreditUsd fields and locks server-only monetization collections', async () => {
    const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    assert.ok(rules.includes("'isPro'") && rules.includes("'proExpiresAt'") && rules.includes("'adCreditUsd'"));
    for (const coll of [
      'ai_daily_quotas',
      'pro_subscriptions',
      'pro_revenue_ledger',
      'ad_credit_topups',
      'ad_credit_ledger',
      'creator_vip_tiers',
      'creator_subscriptions',
      'marketplace_listings',
      'marketplace_orders',
    ]) {
      assert.ok(rules.includes(`match /${coll}/`), `Missing Firestore rule block for ${coll}`);
    }
  });

  await runTest('8. Share URLs always canonicalize to https://lonkind.com (never impactful-ideas.web.app)', async () => {
    assert.strictEqual(
      shareUrl.buildCanonicalShareUrl('/live/abc123', 'https://impactful-ideas.web.app'),
      'https://lonkind.com/live/abc123'
    );
    assert.strictEqual(
      shareUrl.buildCanonicalShareUrl('/?post=p99', 'https://impactful-ideas.firebaseapp.com'),
      'https://lonkind.com/?post=p99'
    );
    assert.strictEqual(
      shareUrl.buildCanonicalShareUrl('/profile/mow', 'https://lonkind.com'),
      'https://lonkind.com/profile/mow'
    );
    assert.strictEqual(
      shareUrl.buildCanonicalShareUrl('/live/dev', 'http://localhost:9002'),
      'http://localhost:9002/live/dev'
    );
    const appFavicon = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'favicon.ico'));
    const pubFavicon = fs.readFileSync(path.join(process.cwd(), 'public', 'favicon.ico'));
    assert.strictEqual(appFavicon.readUInt16LE(0), 0);
    assert.strictEqual(appFavicon.readUInt16LE(2), 1);
    assert.strictEqual(Buffer.compare(appFavicon, pubFavicon), 0);
  });

  const passed = results.filter((r) => r.passed).length;
  console.log(`MONETIZATION PILLARS SUITE: ${passed}/${results.length} passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
