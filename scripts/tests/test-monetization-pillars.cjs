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
const monetizationRegions = loadTsModule('src/lib/monetization-regions.ts');
const spendingSafeguards = loadTsModule('src/lib/spending-safeguards.ts');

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

  await runTest('9. Regions & Rates: preserves existing rates/packages/minimums & truthful payout corridors', async () => {
    assert.strictEqual(monetizationRegions.MINIMUM_PAYOUT_DIAMONDS, 1000);
    assert.strictEqual(monetizationRegions.CURRENCY_RATE_PER_COIN.NGN, 10);
    assert.strictEqual(monetizationRegions.CURRENCY_RATE_PER_COIN.USD, 0.01);
    assert.strictEqual(monetizationRegions.DIAMOND_PAYOUT_RATE.NGN, 15);
    assert.strictEqual(monetizationRegions.DIAMOND_PAYOUT_RATE.USD, 0.015);
    assert.strictEqual(monetizationRegions.COIN_PACKAGES.length, 5);

    const ng = monetizationRegions.getRegionByCountry('NG');
    assert.strictEqual(ng.payoutMode, 'automated');
    assert.ok(ng.payoutGateways.includes('flutterwave') && ng.payoutGateways.includes('paystack'));

    for (const c of ['US', 'GB', 'EU', 'GH', 'KE', 'ZA']) {
      const reg = monetizationRegions.getRegionByCountry(c);
      assert.strictEqual(reg.payoutMode, 'manual_review', `${c} must remain manual_review until verified`);
      assert.strictEqual(reg.payoutGateways.includes('paystack'), false, `${c} must not offer Paystack payouts`);
    }
    assert.strictEqual(monetizationRegions.getRegionByCountry('US').requiresRoutingCode, true);
  });

  await runTest('10. Payout Status Normalization: distinguishes 5+ states without exposing internal fraud thresholds', async () => {
    assert.strictEqual(monetizationRegions.describePayoutStatus('completed').normalized, 'completed');
    assert.strictEqual(monetizationRegions.describePayoutStatus('processing').normalized, 'processing');
    assert.strictEqual(monetizationRegions.describePayoutStatus('reversed').normalized, 'reversed');
    assert.strictEqual(monetizationRegions.describePayoutStatus('failed').normalized, 'failed');
    assert.strictEqual(monetizationRegions.describePayoutStatus('rejected').normalized, 'rejected');

    const flagged = monetizationRegions.describePayoutStatus('flagged_velocity');
    assert.strictEqual(flagged.normalized, 'pending_review');
    assert.strictEqual(/velocity|threshold|5,000,000|167,000/i.test(flagged.description), false);
  });

  await runTest('11. Spending Safeguards: enforces spending pause & daily Coin caps accurately', async () => {
    const paused = spendingSafeguards.evaluateSpendingSafeguard({
      config: { dailyCoinLimit: 5000, confirmAboveCoins: 1000, spendingLocked: true },
      spentTodayCoins: 0,
      requestedCoins: 10,
    });
    assert.strictEqual(paused.allowed, false);
    assert.strictEqual(paused.code, 'SPENDING_LOCKED');

    const overCap = spendingSafeguards.evaluateSpendingSafeguard({
      config: { dailyCoinLimit: 1000, confirmAboveCoins: 500, spendingLocked: false },
      spentTodayCoins: 800,
      requestedCoins: 300,
    });
    assert.strictEqual(overCap.allowed, false);
    assert.strictEqual(overCap.code, 'DAILY_SPEND_LIMIT_EXCEEDED');
    assert.strictEqual(overCap.remainingToday, 200);

    const withinCap = spendingSafeguards.evaluateSpendingSafeguard({
      config: { dailyCoinLimit: 1000, confirmAboveCoins: 500, spendingLocked: false },
      spentTodayCoins: 800,
      requestedCoins: 200,
    });
    assert.strictEqual(withinCap.allowed, true);
    assert.strictEqual(withinCap.remainingToday, 0);
  });

  await runTest('12. Security Hardening: auth on checkout init, fail-closed webhooks & age gate, no self-gifting', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

    const flwInit = read('src/app/api/flutterwave/initialize/route.ts');
    const psInit = read('src/app/api/paystack/initialize/route.ts');
    assert.ok(flwInit.includes('adminAuth.verifyIdToken'), 'Flutterwave init must verify Firebase ID token');
    assert.ok(psInit.includes('adminAuth.verifyIdToken'), 'Paystack init must verify Firebase ID token');
    assert.ok(psInit.includes('verifyAppCheckRequest'), 'Paystack init must verify App Check');

    const flwWebhook = read('src/app/api/flutterwave/webhook/route.ts');
    const psWebhook = read('src/app/api/paystack/webhook/route.ts');
    assert.ok(flwWebhook.includes("status: 502"), 'Flutterwave webhook must fail closed when verify fails');
    assert.ok(flwWebhook.includes('LONKIND_PRO_') && flwWebhook.includes('LONKIND_ADCRED_'), 'Flutterwave webhook must settle Pro & Ads Credits');
    assert.ok(flwWebhook.includes("'reversed'"), 'Flutterwave webhook must distinguish reversed transfers');
    assert.ok(psWebhook.includes('verifyWebhookSignatureTimingSafe'), 'Paystack webhook must use timing-safe HMAC');
    assert.ok(psWebhook.includes("'reversed'"), 'Paystack webhook must distinguish reversed transfers');

    const giftCoins = read('src/app/api/gift-coins/route.ts');
    assert.ok(giftCoins.includes('verifiedSenderUid === targetUserId'), 'gift-coins must block self-gifting');
    assert.ok(giftCoins.includes('assertAdultUserForAction'), 'gift-coins must enforce 18+ age gate');
    assert.ok(giftCoins.includes('assertSpendingSafeguardsForCoins'), 'gift-coins must enforce spending safeguards');
    assert.ok(giftCoins.includes('verifySuperAdminRequest'), 'GET /api/gift-coins must require admin auth');

    const streamGift = read('src/app/api/streams/send-gift/route.ts');
    assert.ok(streamGift.includes('commitDoubleEntryJournalInTx'), 'streams/send-gift must write double-entry ledger');
    assert.ok(streamGift.includes("revenueSource: 'live_gift'"), 'streams/send-gift must log unified live_gift earnings');

    const ageGate = read('src/lib/age-gate-server.ts');
    const catchBlock = ageGate.slice(ageGate.indexOf('catch (err)'));
    assert.strictEqual(catchBlock.includes('allowed: true'), false, 'age-gate-server must fail closed on DB error');
    assert.ok(catchBlock.includes('allowed: false'), 'age-gate-server catch must return allowed: false');
  });

  await runTest('13. Payout Privacy & Vaulting: raw account numbers vaulted server-side & no threshold leaks', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const flwPayout = read('src/app/api/flutterwave/payout/route.ts');
    const psPayout = read('src/app/api/paystack/payout/route.ts');
    const adminPayout = read('src/app/api/admin/approve-payout/route.ts');
    const rules = read('firestore.rules');

    assert.ok(flwPayout.includes('payout_bank_vault'), 'Flutterwave payout must store raw account in server-only vault');
    assert.ok(psPayout.includes('payout_bank_vault'), 'Paystack payout must store raw account in server-only vault');
    assert.strictEqual(flwPayout.includes('5,000,000 threshold'), false, 'Flutterwave payout must not leak review threshold');
    assert.strictEqual(psPayout.includes('5,000,000 threshold'), false, 'Paystack payout must not leak review threshold');
    assert.ok(adminPayout.includes('flagged_velocity'), 'Admin payout queue must surface flagged_velocity requests');
    assert.ok(rules.includes('match /payout_bank_vault/'), 'Firestore rules must lock payout_bank_vault');
    assert.strictEqual(rules.includes('match /gifts/{giftId} {\n      allow read: if true;'), false, 'gifts must not allow public unauthenticated reads');
  });

  await runTest('14. Live Host & Co-Host Self-Gifting Restriction: blocked across UI and server endpoints', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const streamGiftApi = read('src/app/api/streams/send-gift/route.ts');
    const giftCoinsApi = read('src/app/api/gift-coins/route.ts');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const comboDrawer = read('src/components/social/live-monetization-overlays.tsx');
    const tipDialog = read('src/components/social/tip-dialog.tsx');

    assert.ok(streamGiftApi.includes('HOST_SELF_GIFT_FORBIDDEN'), 'send-gift API must verify actual stream hostUid in transaction');
    assert.ok(streamGiftApi.includes('COHOST_SELF_GIFT_FORBIDDEN'), 'send-gift API must block active co-hosts from self-gifting');
    assert.ok(streamGiftApi.includes('live_${senderUid}'), 'send-gift API must block gifting own live_ room');
    assert.ok(giftCoinsApi.includes('HOST_SELF_GIFT_FORBIDDEN'), 'gift-coins API must block live space host self-tipping');
    assert.ok(giftCoinsApi.includes('COHOST_SELF_GIFT_FORBIDDEN'), 'gift-coins API must block active live co-hosts from self-gifting');
    assert.ok(liveView.includes('if (isGiftSelfRestricted)'), 'LiveStreamView handleSendGift must block host & co-host self-gifting');
    assert.ok(liveView.includes('{!isGiftSelfRestricted &&'), 'LiveStreamView must hide gift buttons for host & active co-hosts');
    assert.ok(comboDrawer.includes('if (isSelfHost || isCoHost)'), 'ComboGiftDrawer must block host & co-host self-gifting');
    assert.ok(tipDialog.includes('if (isSelfTip)'), 'TipDialog must block creator/host self-tipping');
  });

  await runTest('15. Live Views (No Host Count), Host Co-Host Removal & In-Live Popup Coin Recharge', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const startScheduled = read('src/app/api/streams/start-scheduled/route.ts');
    const homeFeed = read('src/components/social/home-feed.tsx');
    const multiGuest = read('src/components/social/multi-guest-stage.tsx');
    const guestLeaveApi = read('src/app/api/streams/guest-leave/route.ts');
    const flwCallback = read('src/app/api/flutterwave/callback/route.ts');
    const psCallback = read('src/app/api/paystack/callback/route.ts');
    const popupHelper = loadTsModule('src/lib/coin-checkout-popup.ts');

    // 1. Host never counted as live viewer
    assert.ok(liveView.includes('useState(0)'), 'LiveStreamView viewerCount must initialize at 0');
    assert.strictEqual(liveView.includes('Math.max(1, snapshot.size)'), false, 'LiveStreamView must not inflate empty room to 1 viewer');
    assert.ok(liveView.includes('viewerCount: 0'), 'Host stream start must initialize viewerCount to 0');
    assert.ok(startScheduled.includes('viewerCount: 0'), 'Scheduled stream start must initialize viewerCount to 0');
    assert.strictEqual(homeFeed.includes('stream.viewerCount || 1'), false, 'Home feed must not fallback 0 viewers to 1');

    // 2. Host can remove any co-host directly from tile & drawer + Admin SDK fallback
    assert.ok(multiGuest.includes('canHostManage') && multiGuest.includes('onRemove(guest.userId, guest.username)'), 'CoHostVideoTile must expose direct Remove button for host');
    assert.ok(multiGuest.includes("fetch('/api/streams/guest-leave'"), 'handleHostRemoveGuest must have authenticated server fallback');
    assert.ok(guestLeaveApi.includes('legacyCohostRef'), 'guest-leave API must also clean up legacy cohost_requests');
    assert.ok(liveView.includes('handleRemoveCoHost'), 'LiveStreamView must support removing legacy co-hosts');

    // 3. In-live popup coin recharge keeps viewer on live without reload + safe returnPath validation
    assert.ok(liveView.includes('<InLiveCoinRechargeModal'), 'LiveStreamView must render InLiveCoinRechargeModal');
    assert.ok(flwCallback.includes('buildPopupCheckoutCallbackResponse'), 'Flutterwave callback must support popup mode');
    assert.ok(psCallback.includes('buildPopupCheckoutCallbackResponse'), 'Paystack callback must support popup mode');
    assert.strictEqual(popupHelper.sanitizeInternalReturnPath('/live/abc123'), '/live/abc123');
    assert.strictEqual(popupHelper.sanitizeInternalReturnPath('https://evil.com/phish'), null);
    assert.strictEqual(popupHelper.sanitizeInternalReturnPath('//evil.com'), null);
  });

  await runTest('16. Hybrid Marketplace: supports local physical + digital creator listings, DM chat, and safe images', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.strictEqual(creatorMonetization.sanitizeListingType('physical'), 'physical');
    assert.strictEqual(creatorMonetization.sanitizeListingType('digital'), 'digital');
    assert.strictEqual(creatorMonetization.sanitizeListingType('unknown'), 'digital');
    assert.strictEqual(creatorMonetization.sanitizePhysicalMarketplaceCategory('Phones & Gadgets'), 'Phones & Gadgets');
    assert.strictEqual(creatorMonetization.sanitizeItemCondition('Like New'), 'Like New');
    assert.strictEqual(creatorMonetization.sanitizeMarketplaceCurrency('usd'), 'USD');
    assert.strictEqual(creatorMonetization.sanitizeMarketplaceCurrency('FAKE'), 'NGN');

    const safeImgs = creatorMonetization.sanitizeMarketplaceImages([
      'https://lonkind.com/a.jpg',
      'javascript:alert(1)',
      'https://lonkind.com/b.jpg',
      'https://lonkind.com/c.jpg',
      'https://lonkind.com/d.jpg',
      'https://lonkind.com/e.jpg',
    ]);
    assert.strictEqual(safeImgs.length, 4, 'Must cap gallery at 4 safe images');
    assert.strictEqual(safeImgs.some((u) => u.startsWith('javascript:')), false, 'Must reject unsafe image schemes');

    const apiSrc = read('src/app/api/marketplace/route.ts');
    assert.ok(apiSrc.includes("action === 'update_listing'"), 'Marketplace API must support editing listings');
    assert.ok(apiSrc.includes("action === 'delete_listing'"), 'Marketplace API must support deleting listings');
    assert.ok(apiSrc.includes("action === 'contact_seller'"), 'Marketplace API must support DM contact_seller');
    assert.ok(apiSrc.includes('PHYSICAL_USE_CHAT'), 'Marketplace API must prevent Coin debit on physical chat-to-buy items');

    const hubSrc = read('src/components/social/creator-monetization-hub.tsx');
    const profileSrc = read('src/components/social/profile-view.tsx');
    assert.ok(hubSrc.includes('<HybridMarketplaceView'), 'Marketplace hub must render HybridMarketplaceView');
    assert.ok(profileSrc.includes('<ProfileShopTab'), 'ProfileView must expose creator/seller Shop tab');
  });

  await runTest('17. Phase 2 Money-Movement Hardening: Auth/rate-limit on bank lookup & verify, webhook tamper guard, VIP App Check', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

    const flwResolve = read('src/app/api/flutterwave/resolve-account/route.ts');
    const psResolve = read('src/app/api/paystack/resolve-account/route.ts');
    assert.ok(flwResolve.includes('verifyIdToken') && flwResolve.includes('checkRateLimit'), 'Flutterwave resolve-account must require auth & rate limiting');
    assert.ok(psResolve.includes('verifyIdToken') && psResolve.includes('checkRateLimit'), 'Paystack resolve-account must require auth & rate limiting');

    const flwVerify = read('src/app/api/flutterwave/verify/route.ts');
    const psVerify = read('src/app/api/paystack/verify/route.ts');
    assert.ok(flwVerify.includes('verifyIdToken') && flwVerify.includes('payment_verify_owner_blocked'), 'Flutterwave verify must enforce auth + ownership');
    assert.ok(psVerify.includes('verifyIdToken') && psVerify.includes('payment_verify_owner_blocked'), 'Paystack verify must enforce auth + ownership');

    const psWebhook = read('src/app/api/paystack/webhook/route.ts');
    assert.ok(psWebhook.includes('CURRENCY_RATE_PER_COIN') && psWebhook.includes('webhook_amount_mismatch_blocked'), 'Paystack webhook must enforce price-tamper floor');

    const vipUnlock = read('src/app/api/vip-unlock/route.ts');
    assert.ok(vipUnlock.includes('verifyAppCheckRequest') && vipUnlock.includes('checkRateLimit'), 'VIP unlock must enforce App Check & rate limiting');

    const syncAvatar = read('src/app/api/profile/sync-avatar/route.ts');
    assert.ok(syncAvatar.includes('checkRateLimit'), 'profile/sync-avatar fanout must be rate limited');
  });

  await runTest('18. Phase 5 Live Shopping, Free Hype Streaks & Shareable Post-Live Recap', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const shopRecap = read('src/components/social/live-shopping-and-recap.tsx');
    const interactive = read('src/components/social/live-interactive-overlays.tsx');
    const liveView = read('src/components/social/live-stream-view.tsx');

    assert.ok(shopRecap.includes('LivePinnedProductCard') && shopRecap.includes('HostPinShopDrawer'), 'Must export Live Shopping pin drawer & floating card');
    assert.ok(shopRecap.includes('PostLiveRecapModal') && shopRecap.includes('Share Live Recap'), 'Must export shareable PostLiveRecapModal');
    assert.ok(interactive.includes('HYPE_MILESTONES') && interactive.includes('ROOM HYPE UNLOCKED'), 'FloatingHeartsController must celebrate free room hype milestones');
    assert.ok(liveView.includes('<LivePinnedProductCard') && liveView.includes('<HostPinShopDrawer') && liveView.includes('<PostLiveRecapModal'), 'LiveStreamView must wire Live Shopping & Post-Live Recap');
  });

  await runTest('19. Mobile PWA Icon Cache-Busting, Zero-Reload In-Live Marketplace & WhatsApp Live Share Protection', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const manifest = read('public/manifest.json');
    const sw = read('public/sw.js');
    const layout = read('src/app/layout.tsx');
    const nextCfg = read('next.config.mjs');
    const shopRecap = read('src/components/social/live-shopping-and-recap.tsx');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const dashboard = read('src/components/social/social-dashboard.tsx');

    // 1. PWA manifest & service worker versioned for mobile logo updates
    assert.ok(manifest.includes('/icon-192x192.png?v=7') && manifest.includes('/icon-512x512.png?v=7'), 'manifest.json icons must be cache-busted with ?v=7');
    assert.ok(sw.includes("lonkind-cache-v7") && sw.includes("cache: 'no-store'"), 'sw.js must bump cache version and bypass cache for manifest/icons');
    assert.ok(layout.includes("manifest: '/manifest.json?v=7'") && layout.includes('/icon-192x192.png?v=7'), 'layout.tsx must version manifest & apple-touch-icon');
    assert.ok(nextCfg.includes("source: '/manifest.json'") && nextCfg.includes("source: '/sw.js'"), 'next.config.mjs must prevent stale CDN caching of manifest & sw.js');

    // 2. Live Marketplace unlocked with zero /marketplace reload links inside live stream
    assert.ok(shopRecap.includes('InLiveProductModal') && shopRecap.includes("action: 'purchase'") && shopRecap.includes("action: 'contact_seller'"), 'InLiveProductModal code must be preserved inside live-shopping-and-recap.tsx');
    assert.ok(!shopRecap.includes('href="/marketplace') && !shopRecap.includes('href={productHref}'), 'Live Shopping components must NEVER navigate to /marketplace and reload the live stream');
    assert.ok(liveView.includes('const LIVE_MARKETPLACE_ENABLED = true;'), 'Live Marketplace must be enabled (LIVE_MARKETPLACE_ENABLED = true)');

    // 3. Mobile-safe WhatsApp live sharing & background recovery
    assert.ok(shopRecap.includes('InLiveShareModal') && shopRecap.includes('https://wa.me/?text='), 'InLiveShareModal must provide Copy Link & WhatsApp share');
    assert.ok(liveView.includes('shareGraceUntilRef') && liveView.includes('visibilitychange') && liveView.includes('<InLiveShareModal'), 'LiveStreamView must protect stream during WhatsApp share and recover tracks on return');
    assert.ok(dashboard.includes("url.searchParams.set('live', activeHost)") && dashboard.includes('lonkind-live-resume'), 'SocialDashboard must persist active live host in URL & sessionStorage');
  });

  await runTest('20. Rapid Live Gift Combos (up to x50+), Dedicated Burst Rate Limit & Sequential Playback Queue', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const shield = read('src/lib/security-shield.ts');
    const sendGift = read('src/app/api/streams/send-gift/route.ts');
    const giftCoins = read('src/app/api/gift-coins/route.ts');
    const overlays = read('src/components/social/live-monetization-overlays.tsx');
    const outbox = read('src/lib/gift-batch-outbox.ts');
    const queue = read('src/lib/gift-queue-manager.ts');
    const liveView = read('src/components/social/live-stream-view.tsx');

    assert.ok(shield.includes('GIFT_COMBO_BURST') && shield.includes('maxRequests: 120'), 'security-shield must define GIFT_COMBO_BURST >= 120 req/min');
    assert.ok(sendGift.includes('RATE_LIMIT_PRESETS.GIFT_COMBO_BURST') && sendGift.includes('quantity: z.number().int().min(1).max(50)'), 'send-gift API must use GIFT_COMBO_BURST and support quantity up to 50');
    assert.ok(giftCoins.includes('RATE_LIMIT_PRESETS.GIFT_COMBO_BURST'), 'gift-coins API must use GIFT_COMBO_BURST');
    assert.ok(overlays.includes('[1, 5, 10, 25, 50]') && overlays.includes('flushComboBatch'), 'ComboGiftDrawer must batch rapid taps and support x1-x50 selector');
    assert.ok(outbox.includes('active.comboCount + tapIncrement > 50') && outbox.includes('updated.comboCount >= 50'), 'gift-batch-outbox must cleanly auto-flush in 50-gift chunks');
    assert.ok(queue.includes('refreshedQueue'), 'gift-queue-manager must refresh waiting items so sequential playback never drops gifts');
    assert.ok(liveView.includes('selectedGiftQty') && liveView.includes('[1, 5, 10, 25, 50]') && liveView.includes('Up Next:'), 'LiveStreamView must support x1-x50 combo selector and sequential queue indicator');
  });

  await runTest('21. Authoritative Host End-Stream, Instant WebRTC Cutoff & Viewer Broadcast-Ended Auto-Exit', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const cleanRoom = read('src/app/api/live/clean-room/route.ts');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const dashboard = read('src/components/social/social-dashboard.tsx');

    assert.ok(cleanRoom.includes('endStream') && cleanRoom.includes("status: 'ended'") && cleanRoom.includes('isLive: false'), 'clean-room API must authoritatively mark live_streams & streams ended and clear host isLive');
    assert.ok(liveView.includes('hostHasEndedRef.current = true') && liveView.includes('hostPeersRef.current.clear()') && liveView.includes('endStream: true'), 'handleEndStream must immediately stop media, close viewer WebRTC peers, and notify clean-room');
    assert.ok(liveView.includes('triggerViewerStreamEnded') && liveView.includes('pc.onconnectionstatechange') && liveView.includes("'s live has ended") && liveView.includes('onLeave()'), 'Viewers must immediately cut media, notify cleanly, and exit on host stream end via Firestore, WebRTC disconnect, or stale heartbeat');
    assert.ok(dashboard.includes('2 * 60 * 1000'), 'Dashboard active live strip must hide stale/abandoned streams after 2 minutes');
  });

  await runTest('22. Automated Admin Resend Email Alerts for Support Tickets, Reports & Appeals', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const alertHelper = read('src/lib/admin-alert-email.ts');
    const ticketRoute = read('src/app/api/support/ticket/route.ts');
    const reportRoute = read('src/app/api/moderation/submit-report/route.ts');
    const appealRoute = read('src/app/api/moderation/appeal/route.ts');
    const supportPage = read('src/app/settings/support/page.tsx');

    assert.ok(alertHelper.includes('amomaprosper2525@gmail.com') && alertHelper.includes('https://api.resend.com/emails') && alertHelper.includes('reply_to'), 'admin-alert-email must send XSS-safe Resend alerts to admin email with Reply-To');
    assert.ok(ticketRoute.includes('sendAdminAlertEmail') && ticketRoute.includes("kind: 'support_ticket'"), 'support ticket route must email admin');
    assert.ok(reportRoute.includes('sendAdminAlertEmail') && reportRoute.includes("kind: 'user_report'"), 'submit-report route must email admin');
    assert.ok(appealRoute.includes('sendAdminAlertEmail') && appealRoute.includes("kind: 'moderation_appeal'"), 'appeal route must email admin');
    assert.ok(supportPage.includes("fetch('/api/support/ticket'"), 'Settings support page must route through /api/support/ticket so alerts always fire');
  });

  await runTest('23. Launchpact Promo Code (LAUNCHPACT30): 30% OFF, Strictly Once Per User & Server-Verified', async () => {
    const proMembershipMod = loadTsModule('src/lib/pro-membership.ts');
    const promoMod = loadTsModule('src/lib/promo-codes.ts', {
      './pro-membership': proMembershipMod,
    });
    const promo = promoMod.lookupProPromoCode('  launchpact30 ');
    assert.ok(promo && promo.code === 'LAUNCHPACT30' && promo.discountPercent === 30 && promo.onePerUser === true, 'LAUNCHPACT30 must resolve as 30% OFF once-per-user');
    assert.strictEqual(promoMod.lookupProPromoCode('FAKECODE99'), null, 'Invalid promo code must return null');

    const usdCalc = promoMod.calculateProPromoDiscount(79.99, 'USD', promo);
    assert.strictEqual(usdCalc.finalAmount, 55.99);
    assert.strictEqual(usdCalc.discountAmount, 24);

    const ngnCalc = promoMod.calculateProPromoDiscount(120000, 'NGN', promo);
    assert.strictEqual(ngnCalc.finalAmount, 84000);
    assert.strictEqual(ngnCalc.discountAmount, 36000);

    assert.strictEqual(promoMod.buildPromoRedemptionDocId('launchpact30', 'uid_founder_1'), 'LAUNCHPACT30__uid_founder_1');

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const validateRoute = read('src/app/api/pro/validate-promo/route.ts');
    const subscribeRoute = read('src/app/api/pro/subscribe/route.ts');
    const callbackRoute = read('src/app/api/pro/flutterwave/callback/route.ts');
    const proView = read('src/components/social/pro-membership-view.tsx');
    const rules = read('firestore.rules');

    assert.ok(validateRoute.includes('promo_redemptions') && validateRoute.includes('alreadyRedeemed'), 'validate-promo must reject already-redeemed users with 409');
    assert.ok(subscribeRoute.includes('calculateProPromoDiscount') && subscribeRoute.includes('promo_redemptions'), 'pro/subscribe must verify & apply discount server-side');
    assert.ok(callbackRoute.includes('promo_redemptions') && callbackRoute.includes('tx.set(promoRedemptionRef'), 'pro callback must atomically lock 1-time redemption on payment');
    assert.ok(proView.includes('/api/pro/validate-promo') && proView.includes('LAUNCHPACT30'), 'Pro checkout UI must include promo code input & validation');
    assert.ok(rules.includes('match /promo_redemptions/{redemptionId}'), 'firestore.rules must lock promo_redemptions to server writes only');
  });

  await runTest('24. Creator & Live Co-Host Matching Engine, API, Security Rules & Dashboard Integration', async () => {
    const matchMod = loadTsModule('src/lib/creator-matching.ts');
    const me = {
      uid: 'creator_a',
      name: 'Creator A',
      handle: 'creator_a',
      followersCount: 4200,
      isLive: true,
      isPro: true,
      creatorMatchProfile: matchMod.sanitizeCreatorMatchProfile({
        openToCollab: true,
        niches: ['music', 'comedy'],
        goals: ['live_pk', 'co_host'],
        availability: 'evenings',
        preferredAudienceRange: 'similar',
        collabPitch: 'Afrobeats live sessions & PK battles!',
      }),
    };
    const strongCandidate = {
      uid: 'creator_b',
      name: 'Creator B',
      handle: 'creator_b',
      followersCount: 5100,
      isLive: true,
      isPro: true,
      creatorMatchProfile: matchMod.sanitizeCreatorMatchProfile({
        openToCollab: true,
        niches: ['music', 'comedy'],
        goals: ['live_pk', 'co_host'],
        availability: 'evenings',
        preferredAudienceRange: 'similar',
        collabPitch: 'Looking for high-energy PK opponents',
      }),
    };
    const weakCandidate = {
      uid: 'creator_c',
      name: 'Creator C',
      handle: 'creator_c',
      followersCount: 150000,
      isLive: false,
      isPro: false,
      creatorMatchProfile: matchMod.sanitizeCreatorMatchProfile({
        openToCollab: true,
        niches: ['business'],
        goals: ['podcast_space'],
        availability: 'weekends',
        preferredAudienceRange: 'similar',
        collabPitch: 'Morning market recaps',
      }),
    };

    const strongScore = matchMod.computeCreatorMatchScore(me, strongCandidate);
    const weakScore = matchMod.computeCreatorMatchScore(me, weakCandidate);
    assert.ok(strongScore.score >= 85, `Expected strong creator match >= 85, got ${strongScore.score}`);
    assert.ok(strongScore.score > weakScore.score + 30, 'Strong niche/goal/live match must far outrank mismatched creator');
    assert.ok(strongScore.sharedNiches.includes('music'), 'Must report shared niches');
    assert.ok(strongScore.sharedGoals.includes('live_pk'), 'Must report shared collab goals');
    assert.strictEqual(matchMod.buildCreatorMatchId('uid_z', 'uid_a'), 'uid_a__uid_z', 'Match ID must be deterministic regardless of UID order');
    assert.strictEqual(matchMod.buildCreatorSwipeId('uid_a', 'uid_z'), 'uid_a__uid_z');

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const apiRoute = read('src/app/api/creator-matching/route.ts');
    const viewFile = read('src/components/social/creator-matching-view.tsx');
    const pageFile = read('src/app/matching/page.tsx');
    const dashboard = read('src/components/social/social-dashboard.tsx');
    const preLive = read('src/components/social/pre-live-studio.tsx');
    const rules = read('firestore.rules');

    assert.ok(apiRoute.includes('adminAuth.verifyIdToken') && apiRoute.includes('checkRateLimit') && apiRoute.includes('creator_match_swipes') && apiRoute.includes('creator_matches') && apiRoute.includes('conversations'), 'API must enforce auth, rate limit, record swipes, and open mutual match DMs');
    assert.ok(viewFile.includes('/api/creator-matching') && viewFile.includes('My Collab Card'), 'CreatorMatchingView must render discovery, matches & collab card editor');
    assert.ok(pageFile.includes('CreatorMatchingView'), 'Standalone /matching route must render CreatorMatchingView');
    assert.ok(dashboard.includes("import('./creator-matching-view')") && dashboard.includes("currentView === 'matching'"), 'SocialDashboard must lazy-load and route to CreatorMatchingView');
    assert.ok(preLive.includes('href="/matching"'), 'PreLiveStudio must link hosts to /matching for co-host & PK discovery');
    assert.ok(rules.includes('match /creator_match_swipes/{swipeId}') && rules.includes('match /creator_matches/{matchId}'), 'firestore.rules must lock creator matching collections to server writes only');
  });

  await runTest('25. Real-Time Calling, Receiver Ringing, Pre-Open Typing Indicator & Read Receipts', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const rules = read('firestore.rules');
    const callView = read('src/components/social/call-view.tsx');
    const callBtn = read('src/components/social/CallButton.tsx');
    const incoming = read('src/components/social/incoming-call-overlay.tsx');
    const layout = read('src/app/layout.tsx');
    const messaging = read('src/components/social/messaging-view.tsx');
    const docked = read('src/components/social/docked-chat-window.tsx');

    // 1. Firestore rules permit incomingCalls signaling & receiver read-receipt updates
    assert.ok(rules.includes('match /incomingCalls/{callId}') && rules.includes('request.resource.data.callerUid == request.auth.uid'), 'firestore.rules must allow caller to ring receiver via incomingCalls');
    assert.ok(rules.includes("affectedKeys().hasOnly(['read', 'readAt'])") && rules.includes('resource.data.senderId != request.auth.uid'), 'firestore.rules must allow receiver to mark incoming messages read: true');

    // 2. Deterministic WebRTC calling + TURN relay + remote audio + global ringing
    assert.ok(callView.includes('isInitiator') && callView.includes('remoteAudioRef') && callView.includes('turn:openrelay.metered.ca'), 'CallView must support explicit initiator role, TURN relay, and dedicated remote audio element');
    assert.ok(callBtn.includes('isInitiator={true}') && incoming.includes('isInitiator={false}') && incoming.includes('call-ringtone.mp3'), 'CallButton & IncomingCallOverlay must pair explicit initiator/callee roles and real ringtone');
    assert.ok(layout.includes('GlobalCallListener'), 'RootLayout must mount GlobalCallListener so calls ring across all pages');

    // 3. Pre-open inbox typing indicator & live read receipt batching
    assert.ok(messaging.includes('isParticipantTyping') && messaging.includes('writeBatch') && messaging.includes('read: true') && messaging.includes("'lastMessage.read': true"), 'MessagingView must show typing in inbox list before opening chat and mark incoming messages read: true');
    assert.ok(docked.includes('isContactTyping') && docked.includes('read: true'), 'DockedChatWindow must also show typing indicator and mark messages read');
  });

  await runTest('26. Phase 6 Daily Streaks/Missions, Synced Live PK Battle, Creator Media Kit & Unified FLW Webhook', async () => {
    const streakMod = loadTsModule('src/lib/daily-streaks.ts');
    const day1 = new Date('2026-12-10T10:00:00Z');
    const day2 = new Date('2026-12-11T10:00:00Z');
    const day4 = new Date('2026-12-13T10:00:00Z');

    const r1 = streakMod.computeNextCheckInState(null, day1);
    assert.strictEqual(r1.alreadyCheckedIn, false);
    assert.strictEqual(r1.nextState.currentStreak, 1);
    assert.strictEqual(r1.xpAwarded, 25);

    const dup = streakMod.computeNextCheckInState(r1.nextState, day1);
    assert.strictEqual(dup.alreadyCheckedIn, true);
    assert.strictEqual(dup.xpAwarded, 0);

    const r2 = streakMod.computeNextCheckInState(r1.nextState, day2);
    assert.strictEqual(r2.nextState.currentStreak, 2);
    assert.strictEqual(r2.xpAwarded, 40);

    const reset = streakMod.computeNextCheckInState(r2.nextState, day4);
    assert.strictEqual(reset.nextState.currentStreak, 1, 'Missing a day must reset streak cleanly to 1');

    const pkMod = loadTsModule('src/lib/pk-battle.ts');
    assert.strictEqual(pkMod.computePkPoints(500, false), 500);
    assert.strictEqual(pkMod.computePkPoints(500, true), 1000, '2X booster must double PK points');
    assert.strictEqual(pkMod.computePkHost1BarPercent(750, 250), 75);
    assert.strictEqual(pkMod.determinePkWinner(900, 400), 'host1');
    assert.strictEqual(pkMod.determinePkWinner(300, 300), 'draw');

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const streakApi = read('src/app/api/retention/streak/route.ts');
    const pkApi = read('src/app/api/live/pk-battle/route.ts');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const profileView = read('src/components/social/profile-view.tsx');
    const flwWebhook = read('src/app/api/flutterwave/webhook/route.ts');
    const rules = read('firestore.rules');

    assert.ok(streakApi.includes('user_retention') && streakApi.includes('runTransaction'), 'Streak API must atomically record 1-per-day check-ins');
    assert.ok(pkApi.includes('pkBattle') && pkApi.includes('add_points') && liveView.includes('LivePkLauncherModal'), 'Synced Live PK Battle API and launcher must be wired');
    assert.ok(profileView.includes('CreatorMediaKitModal') && profileView.includes('Media Kit'), 'ProfileView must wire CreatorMediaKitModal');
    assert.ok(flwWebhook.includes("verifiedTxRef.startsWith('LONKIND_AD_')") && flwWebhook.includes('verifyAndActivateFlutterwaveAdPayment'), 'Main Flutterwave webhook must also settle LONKIND_AD_ payments');
    assert.ok(rules.includes('match /user_retention/{userId}'), 'firestore.rules must lock user_retention to server-only writes');
  });

  await runTest('27. Tracking-Link Defanging, Bank-Grade Payout Guard, Legacy Action Lock & CSP', async () => {
    const linkSafety = loadTsModule('src/lib/link-safety.ts');
    const tracked = linkSafety.defangLinksForAdminEmail(
      'Check https://evil-phish.example/claim?utm_source=tracker&fbclid=123 and https://bit.ly/free and https://lonkind.com/?utm_medium=social'
    );
    assert.strictEqual(tracked.totalUrlsFound, 3);
    assert.strictEqual(tracked.externalUrlsDefanged, 2);
    assert.strictEqual(tracked.trackingParamsStripped, 3);
    assert.ok(tracked.sanitizedText.includes('hxxps://evil-phish[.]example/claim'));
    assert.ok(tracked.sanitizedText.includes('[UNTRUSTED-EXTERNAL-LINK]'));
    assert.ok(tracked.sanitizedText.includes('https://lonkind.com/') && !tracked.sanitizedText.includes('utm_medium'));
    assert.ok(tracked.suspiciousIndicators.includes('url_shortener_redirect'));

    const payoutGuard = loadTsModule('src/lib/payout-risk-policy.ts');
    const bankHash = payoutGuard.computeBankBeneficiaryHash('NG', '044', '0123456789');
    assert.strictEqual(bankHash.length, 64);

    const frozenDecision = payoutGuard.evaluatePayoutRiskPolicy({
      payoutsFrozen: true,
      userData: {},
      verifiedBankHashes: [bankHash],
      bankBeneficiaryHash: bankHash,
      equivalentUsd: 20,
    });
    assert.strictEqual(frozenDecision.allowed, false);
    assert.strictEqual(frozenDecision.errorCode, 'PAYOUTS_FROZEN');

    const bannedDecision = payoutGuard.evaluatePayoutRiskPolicy({
      payoutsFrozen: false,
      userData: { isBanned: true },
      verifiedBankHashes: [bankHash],
      bankBeneficiaryHash: bankHash,
      equivalentUsd: 20,
    });
    assert.strictEqual(bannedDecision.allowed, false);
    assert.strictEqual(bannedDecision.errorCode, 'WITHDRAWALS_LOCKED');

    const newBankDecision = payoutGuard.evaluatePayoutRiskPolicy({
      payoutsFrozen: false,
      userData: {},
      verifiedBankHashes: [],
      bankBeneficiaryHash: bankHash,
      equivalentUsd: 20,
    });
    assert.strictEqual(newBankDecision.allowed, true);
    assert.strictEqual(newBankDecision.forceManualReview, true);
    assert.strictEqual(newBankDecision.isNewBeneficiary, true);

    const knownSmallBankDecision = payoutGuard.evaluatePayoutRiskPolicy({
      payoutsFrozen: false,
      userData: {},
      verifiedBankHashes: [bankHash],
      bankBeneficiaryHash: bankHash,
      equivalentUsd: 50,
    });
    assert.strictEqual(knownSmallBankDecision.allowed, true);
    assert.strictEqual(knownSmallBankDecision.forceManualReview, false);

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const flwPayout = read('src/app/api/flutterwave/payout/route.ts');
    const psPayout = read('src/app/api/paystack/payout/route.ts');
    const flwResolve = read('src/app/api/flutterwave/resolve-account/route.ts');
    const psResolve = read('src/app/api/paystack/resolve-account/route.ts');
    const legacyPayout = read('src/ai/flows/request-payout.ts');
    const legacyCoins = read('src/ai/flows/purchase-coins.ts');
    const legacyTip = read('src/ai/flows/send-tip.ts');
    const legacyReset = read('src/ai/flows/reset-admin-password.ts');
    const alertEmail = read('src/lib/admin-alert-email.ts');
    const mw = read('src/proxy.ts');
    const controls = read('src/app/api/admin/platform-controls/route.ts');
    const rules = read('firestore.rules');

    assert.ok(flwPayout.includes('verifyAppCheckRequest') && flwPayout.includes('evaluatePayoutSecurity'));
    assert.ok(psPayout.includes('verifyAppCheckRequest') && psPayout.includes('evaluatePayoutSecurity'));
    assert.ok(flwResolve.includes('verifyAppCheckRequest') && psResolve.includes('verifyAppCheckRequest'));
    assert.ok(legacyPayout.includes('permanently disabled') && legacyCoins.includes('permanently disabled') && legacyTip.includes('permanently disabled') && legacyReset.includes('permanently disabled'));
    assert.ok(alertEmail.includes('defangLinksForAdminEmail') && alertEmail.includes('LINK SHIELD ACTIVE'));
    assert.ok(mw.includes("frame-ancestors 'none'") && mw.includes('X-Permitted-Cross-Domain-Policies'));
    assert.ok(controls.includes("action === 'set_payout_freeze'"));
    assert.ok(rules.includes('match /payout_security_profiles/{userId}'));
  });

  await runTest('28. Dual Admin Alerts, Support Away-Mode Auto-Responder & Anti-Loop/Backscatter Safety', async () => {
    const linkSafetyMod = loadTsModule('src/lib/link-safety.ts');
    const autoresponder = loadTsModule('src/lib/support-autoresponder-policy.ts', {
      '@/lib/link-safety': linkSafetyMod,
    });
    assert.strictEqual(autoresponder.isAutoReplyEligibleEmail('creator@gmail.com'), true);
    assert.strictEqual(autoresponder.isAutoReplyEligibleEmail('support@lonkind.com'), false, 'Must block self auto-reply loops');
    assert.strictEqual(autoresponder.isAutoReplyEligibleEmail('noreply@example.com'), false, 'Must block noreply loop addresses');
    assert.strictEqual(autoresponder.isAutoReplyEligibleEmail('mailer-daemon@google.com'), false);

    const awayReply = autoresponder.resolveSupportAutoresponderReply(
      {
        enabled: true,
        awayMode: true,
        standardSubject: 'Standard',
        standardMessage: 'Standard message',
        awaySubject: 'Away Notice',
        awayMessage: 'Currently away https://evil-phish.test/track?utm_source=x',
      },
      { ticketId: 'tkt_123', category: 'Account' }
    );
    assert.strictEqual(awayReply.shouldSend, true);
    assert.strictEqual(awayReply.isAway, true);
    assert.ok(awayReply.subject.includes('Away Notice [Ref: tkt_123]'));
    assert.ok(!awayReply.bodyText.includes('https://evil-phish.test'), 'Custom text must also defang external links');

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const alertEmail = read('src/lib/admin-alert-email.ts');
    const ticketApi = read('src/app/api/support/ticket/route.ts');
    const controls = read('src/app/api/admin/platform-controls/route.ts');
    const adminDash = read('src/components/social/admin-dashboard-view.tsx');

    assert.ok(
      alertEmail.includes("'amomaprosper2525@gmail.com'") &&
        alertEmail.includes("'support@lonkind.com'") &&
        alertEmail.includes('getConfiguredSupportForwardEmail') &&
        alertEmail.includes('EXPIRED_MAILBOXES'),
      'Admin alert dispatcher must route alerts to renewed support@lonkind.com and active backup email (amomaprosper2525@gmail.com)'
    );
    assert.ok(
      ticketApi.includes('sendSupportAutoReplyEmail') && ticketApi.includes('support_ticket_ip'),
      '/api/support/ticket must rate-limit spam and dispatch Away/Standard auto-reply emails'
    );
    assert.ok(
      controls.includes("action === 'set_support_autoresponder'") && adminDash.includes('Support Auto-Reply'),
      'Admin controls API and Dashboard must toggle Support Away Mode'
    );
  });

  await runTest('29. Infobip WhatsApp Webhook HMAC-SHA256, All 6 Event Schemas, Dedup & Privacy Masking', async () => {
    const crypto = require('crypto');
    const ib = loadTsModule('src/lib/infobip-webhook.ts');
    const secret = 'test-infobip-hmac-key';

    const dlrPayload = JSON.stringify({
      results: [
        {
          messageId: 'msg-001',
          to: '+2348012345678',
          sentAt: '2026-12-11T09:00:00.000+0000',
          doneAt: '2026-12-11T09:00:02.000+0000',
          status: { groupId: 3, groupName: 'DELIVERED', id: 5, name: 'DELIVERED_TO_HANDSET', description: 'Message delivered' },
          error: { groupId: 0, groupName: 'OK', id: 0, name: 'NO_ERROR', description: 'No Error' },
        },
      ],
    });

    const hexSig = crypto.createHmac('sha256', secret).update(dlrPayload, 'utf8').digest('hex');
    const b64Sig = crypto.createHmac('sha256', secret).update(dlrPayload, 'utf8').digest('base64');

    assert.strictEqual(ib.verifyInfobipHmacSignature({ rawBody: dlrPayload, signatureHeader: hexSig, secret }), true);
    assert.strictEqual(ib.verifyInfobipHmacSignature({ rawBody: dlrPayload, signatureHeader: `sha256=${hexSig}`, secret }), true);
    assert.strictEqual(ib.verifyInfobipHmacSignature({ rawBody: dlrPayload, signatureHeader: b64Sig, secret }), true);
    assert.strictEqual(ib.verifyInfobipHmacSignature({ rawBody: dlrPayload + ' ', signatureHeader: hexSig, secret }), false, 'Tampered body must fail');
    assert.strictEqual(ib.verifyInfobipHmacSignature({ rawBody: dlrPayload, signatureHeader: hexSig, secret: 'wrong-key' }), false, 'Wrong secret must fail');
    assert.strictEqual(ib.verifyInfobipHmacSignature({ rawBody: dlrPayload, signatureHeader: '', secret }), false, 'Missing signature must fail');

    // Parse & verify privacy across all 6 Infobip WhatsApp event categories
    const parsedDlr = ib.parseAndValidateInfobipPayload(JSON.parse(dlrPayload));
    assert.strictEqual(parsedDlr.valid, true);
    assert.strictEqual(parsedDlr.events[0].category, 'delivery_report');
    assert.ok(!JSON.stringify(parsedDlr.events[0]).includes('8012345678'), 'Must mask raw recipient phone');

    const inbound = ib.parseAndValidateInfobipPayload({
      results: [
        {
          from: '+2348099988877',
          to: '447860099299',
          integrationType: 'WHATSAPP',
          receivedAt: '2026-12-11T09:05:00.000+0000',
          messageId: 'inb-999',
          message: { type: 'TEXT', text: 'My OTP is 654321 and Bearer secretToken123456789' },
        },
      ],
    });
    assert.strictEqual(inbound.valid, true);
    assert.strictEqual(inbound.events[0].category, 'inbound_message');
    assert.ok(!inbound.events[0].redactedPreview.includes('654321'), 'Must scrub OTP codes');
    assert.ok(!inbound.events[0].redactedPreview.includes('secretToken123456789'), 'Must scrub bearer secrets');

    const seen = ib.parseAndValidateInfobipPayload({
      results: [{ messageId: 'msg-001', from: '447860099299', to: '2348012345678', seenAt: '2026-12-11T09:01:00.000+0000' }],
    });
    assert.strictEqual(seen.valid && seen.events[0].category, 'seen_status');

    const tpl = ib.parseAndValidateInfobipPayload({
      messageTemplateId: 'tpl-1',
      messageTemplateName: 'lonkind_auth',
      messageTemplateLanguage: 'en',
      timestamp: '2026-12-11T09:02:00.000+0000',
      change: { type: 'TEMPLATE_STATUS_UPDATE', newStatus: 'APPROVED', reason: 'NONE' },
    });
    assert.strictEqual(tpl.valid && tpl.events[0].category, 'template_update');

    const reg = ib.parseAndValidateInfobipPayload({
      eventType: 'ACCOUNT_REGISTRATION',
      entityId: 'waba-1',
      status: 'REGISTERED',
      timestamp: '2026-12-11T09:03:00.000+0000',
    });
    assert.strictEqual(reg.valid && reg.events[0].category, 'account_registration');

    const acc = ib.parseAndValidateInfobipPayload({
      eventType: 'ACCOUNT_UPDATE',
      entityId: 'waba-1',
      qualityRating: 'GREEN',
      status: 'CONNECTED',
      timestamp: '2026-12-11T09:04:00.000+0000',
    });
    assert.strictEqual(acc.valid && acc.events[0].category, 'account_update');

    const invalid = ib.parseAndValidateInfobipPayload({ random: 'bad' });
    assert.strictEqual(invalid.valid, false);

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const routeSrc = read('src/app/api/webhooks/infobip/route.ts');
    const adminRouteSrc = read('src/app/api/admin/infobip-events/route.ts');
    const rules = read('firestore.rules');
    const monitor = read('src/components/social/admin-otp-failover-monitor.tsx');

    assert.ok(routeSrc.includes('verifyInfobipHmacSignature') && routeSrc.includes('docRef.create') && routeSrc.includes('503'));
    assert.ok(adminRouteSrc.includes('verifySuperAdminRequest') && monitor.includes('/api/admin/infobip-events'));
    assert.ok(rules.includes('match /infobip_webhook_events/{eventId}'));
  });

  await runTest('30. Unified Personal Settings: Privacy/Activity, Dark Mode, Advanced Media & Safe Cache Cleanup', async () => {
    const policy = loadTsModule('src/lib/personal-settings-policy.ts');
    const merged = policy.mergeUserSettings(
      {
        appearance: {
          themePreference: 'system',
          language: 'yo',
          layoutStyle: 'knowledge_work',
          reduceMotion: true,
          compactSidebar: false,
          giftAnimationsMode: 'reduced',
          giftQualityPreference: 'balanced',
        },
        dataStorage: {
          autoPlayVideos: 'wifi_only',
          highQualityUploads: true,
          dataSaverMode: true,
          mediaDownloadQuality: 'data_saver',
          muteLiveAudioOnJoin: true,
          backgroundDataSync: true,
          syncFrequency: 'realtime',
          autoRetryFailedRequests: true,
        },
      },
      {
        privateAccount: true,
        lastSeenVisible: false,
        readReceipts: false,
        ghostMode: true,
        showProfileInDiscovery: false,
        whoCanMessage: 'followers',
      }
    );

    assert.strictEqual(merged.privacy.privateAccount, true);
    assert.strictEqual(merged.privacy.showActivityStatus, false);
    assert.strictEqual(merged.privacy.readReceipts, false);
    assert.strictEqual(merged.privacy.ghostMode, true);
    assert.strictEqual(merged.privacy.showProfileInDiscovery, false);
    assert.strictEqual(merged.privacy.whoCanMessage, 'followers');
    assert.strictEqual(merged.appearance.themePreference, 'system');
    assert.strictEqual(merged.appearance.language, 'yo');
    assert.strictEqual(merged.dataStorage.muteLiveAudioOnJoin, true);

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const settingsPage = read('src/app/settings/page.tsx');
    const prefsPage = read('src/app/settings/preferences/page.tsx');
    const controls = read('src/components/social/personal-preferences-controls.tsx');
    const netSettings = read('src/lib/network-settings.ts');

    assert.ok(
      settingsPage.includes('PrivacyAndActivityGroupCard') &&
        settingsPage.includes('DisplayMediaAndCacheGroupCard'),
      'Settings root must group related privacy/activity and dark-mode/media/cache controls cleanly'
    );
    assert.ok(
      prefsPage.includes('PrivacyAndActivityGroupCard') &&
        prefsPage.includes('DisplayMediaAndCacheGroupCard'),
      '/settings/preferences page must expose unified personal settings'
    );
    assert.ok(
      controls.includes('clearNetworkCacheSafely') &&
        controls.includes('muteLiveAudioOnJoin') &&
        controls.includes('showProfileInDiscovery'),
      'Personal preferences controls must wire safe cache cleanup, live mute, and discovery controls'
    );
    assert.ok(
      netSettings.includes("k.startsWith('firebase:')") && netSettings.includes("!name.includes('auth')"),
      'Safe cache cleanup must never wipe Firebase Auth session tokens'
    );
  });

  await runTest('31. Smart Trusted-Device Auto-Selection (Tecno/Samsung/iPhone) & Collapsible Settings Groups', async () => {
    const devId = loadTsModule('src/lib/device-identity.ts');
    const devSrv = loadTsModule('src/lib/device-approval-server.ts', {
      '@/lib/device-identity': devId,
    });

    assert.strictEqual(devId.parseDeviceBrandFromUa('Mozilla/5.0 (Linux; Android 13; TECNO KJ5) AppleWebKit/537.36'), 'TECNO KJ5');
    assert.strictEqual(devId.parseDeviceBrandFromUa('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36'), 'Samsung Galaxy (SM-S918B)');
    assert.strictEqual(devId.parseDeviceBrandFromUa('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'iPhone');

    const picked = devSrv.selectTargetTrustedDevice(
      [
        { deviceId: 'dev_new', deviceName: 'Infinix Hot', fcmToken: 'tok_infinix_push_token_1234', lastActiveAtMs: 3000 },
        { deviceId: 'dev_tecno', deviceName: 'TECNO KJ5', fcmToken: null, lastActiveAtMs: 5000 },
        { deviceId: 'dev_samsung', deviceName: 'Samsung Galaxy (SM-S918B)', fcmToken: 'tok_samsung_push_token_1234', lastActiveAtMs: 2500 },
        { deviceId: 'dev_iphone', deviceName: 'iPhone', fcmToken: 'tok_iphone_push_token_1234', lastActiveAtMs: 1000 },
      ],
      'dev_new'
    );
    assert.strictEqual(picked.target.deviceId, 'dev_samsung', 'Must exclude caller device and pick most-recently-active push-capable phone');
    assert.strictEqual(picked.target.deviceName, 'Samsung Galaxy (SM-S918B)');
    assert.strictEqual(picked.otherDevicesCount, 3);

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const reqRoute = read('src/app/api/auth/device-approval/request/route.ts');
    const signInDialog = read('src/components/social/device-approval-signin-dialog.tsx');
    const settingsPage = read('src/app/settings/page.tsx');
    const rules = read('firestore.rules');

    assert.ok(reqRoute.includes('selectTargetTrustedDevice') && reqRoute.includes('targetDeviceName') && reqRoute.includes('sendPushNotificationToToken'));
    assert.ok(signInDialog.includes('targetDeviceName') && signInDialog.includes('Sent to Your'));
    assert.ok(settingsPage.includes('toggleGroup') && settingsPage.includes('expandedGroups') && settingsPage.includes('5. Legal, Policies & Support'));
    assert.ok(rules.includes('match /trustedDevices/{deviceId}'));
  });

  await runTest('32. Live Stream Upgrades (#2-#5): VIP Entrance, Ring-Light/Network Health, Voice Seats, Slow Mode & Mini-Player', async () => {
    const lu = loadTsModule('src/lib/live-upgrades.ts');

    const topBanner = lu.buildEntranceBannerData({ senderName: 'Ada', isTopGifter: true, vipLevel: 2 });
    assert.strictEqual(topBanner.tier, 'top_mvp');
    assert.ok(topBanner.badgeText.includes('MVP'));

    const proBanner = lu.buildEntranceBannerData({ senderName: 'Bola', isPro: true });
    assert.strictEqual(proBanner.tier, 'pro');
    assert.strictEqual(lu.buildEntranceBannerData({ senderName: 'Normal', vipLevel: 0 }), null);

    assert.strictEqual(lu.getLiveNetworkHealth({ online: true, effectiveType: '4g', downlinkMbps: 12, rttMs: 40 }).grade, 'hd');
    assert.strictEqual(lu.getLiveNetworkHealth({ online: true, effectiveType: '3g', downlinkMbps: 2 }).grade, 'fair');
    assert.strictEqual(lu.getLiveNetworkHealth({ online: false }).grade, 'low');

    assert.ok(lu.getStudioVideoFilterStyle({ ringLightLevel: 2, activeFilter: 'warm' }).includes('brightness(1.22)'));

    const followerBlocked = lu.evaluateChatSendGuard({
      slowModeSeconds: 0,
      lastSentAtMs: 0,
      nowMs: 10_000,
      followersOnlyChat: true,
      isHost: false,
      isMod: false,
      isFollower: false,
    });
    assert.strictEqual(followerBlocked.allowed, false);

    const slowBlocked = lu.evaluateChatSendGuard({
      slowModeSeconds: 15,
      lastSentAtMs: 10_000,
      nowMs: 15_000,
      followersOnlyChat: true,
      isHost: false,
      isMod: false,
      isFollower: true,
    });
    assert.strictEqual(slowBlocked.allowed, false);
    assert.strictEqual(slowBlocked.waitSeconds, 10);

    const modExempt = lu.evaluateChatSendGuard({
      slowModeSeconds: 30,
      lastSentAtMs: 14_000,
      nowMs: 15_000,
      followersOnlyChat: true,
      isHost: false,
      isMod: true,
      isFollower: false,
    });
    assert.strictEqual(modExempt.allowed, true);

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const multiGuest = read('src/components/social/multi-guest-stage.tsx');
    const studioModal = read('src/components/social/live-studio-controls-modal.tsx');

    assert.ok(liveView.includes('isMiniPlayer') && liveView.includes('Minimize2') && liveView.includes('mvpEntranceBanner'));
    assert.ok(liveView.includes('LiveStudioControlsModal') && liveView.includes("handleViewerRequestJoin('audio')"));
    assert.ok(multiGuest.includes("seatType?: 'video' | 'audio'") && multiGuest.includes('Voice Seat'));
    assert.ok(studioModal.includes('Ring-Light') && studioModal.includes('Followers-Only Chat'));
  });

  await runTest('33. Live Hooks-Order Crash Fix & admin@lonkind.com Any-Amount Withdrawal Policy', async () => {
    const regions = loadTsModule('src/lib/monetization-regions.ts');

    assert.strictEqual(regions.MINIMUM_PAYOUT_DIAMONDS, 1000, 'Standard creator minimum must stay 1,000 Diamonds');
    assert.strictEqual(regions.isAnyAmountWithdrawalAdmin('admin@lonkind.com', true), true);
    assert.strictEqual(regions.isAnyAmountWithdrawalAdmin('ADMIN@LONKIND.COM', true), true);
    assert.strictEqual(regions.isAnyAmountWithdrawalAdmin('admin@lonkind.com', false), false);
    assert.strictEqual(regions.isAnyAmountWithdrawalAdmin('creator@gmail.com', true), false);
    assert.strictEqual(regions.isAnyAmountWithdrawalAdmin(null, true), false);

    assert.strictEqual(regions.resolveMinimumPayoutDiamonds('admin@lonkind.com', true), 1);
    assert.strictEqual(regions.resolveMinimumPayoutDiamonds('creator@gmail.com', true), 1000);
    assert.strictEqual(regions.resolveMinimumPayoutDiamonds('admin@lonkind.com', false), 1000);

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const preLiveMatch = /if\s*\(\s*isHost\s*&&\s*!hasStartedLive\s*\)\s*\{\s*\r?\n\s*return\s*\(/.exec(liveView);
    assert.ok(preLiveMatch, 'PreLiveStudio early-return guard must exist');
    const afterEarlyReturn = liveView.slice(preLiveMatch.index);
    const misplacedHooks = afterEarlyReturn.match(/\b(useEffect|useState|useRef|useMemo|useCallback)\s*\(/g) || [];
    assert.strictEqual(
      misplacedHooks.length,
      0,
      `No React hooks may appear after PreLiveStudio early return in live-stream-view.tsx (found: ${misplacedHooks.join(', ')})`
    );

    const livePage = read('src/app/live/[streamId]/page.tsx');
    assert.ok(
      livePage.includes('dangerouslySetInnerHTML'),
      'Live route JSON-LD script must use dangerouslySetInnerHTML for React hydration safety'
    );

    const flwPayout = read('src/app/api/flutterwave/payout/route.ts');
    const psPayout = read('src/app/api/paystack/payout/route.ts');
    const eligibility = read('src/app/api/creator/eligibility/route.ts');
    const walletView = read('src/components/social/wallet-view.tsx');

    for (const src of [flwPayout, psPayout]) {
      assert.ok(
        src.includes('isAnyAmountWithdrawalAdmin') &&
          src.includes('resolveMinimumPayoutDiamonds') &&
          src.includes('decodedToken.email || authUserRecord?.email'),
        'Payout routes must verify admin@lonkind.com strictly via Firebase Auth identity'
      );
      assert.ok(
        src.includes('!isUnlimitedAdminWithdraw'),
        'Payout routes must bypass 48h/daily/cooldown caps only for verified admin@lonkind.com'
      );
    }
    assert.ok(eligibility.includes('resolveMinimumPayoutDiamonds'));
    assert.ok(
      walletView.includes('isAnyAmountWithdrawalAdmin') &&
        walletView.includes('resolveMinimumPayoutDiamonds') &&
        walletView.includes('min={minPayoutDiamonds}')
    );
  });

  await runTest('34. Direct Android APK Distribution, AssetLinks & PWA Icon Integrity', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const assetLinksRaw = read('public/.well-known/assetlinks.json');
    const assetLinks = JSON.parse(assetLinksRaw);
    assert.ok(Array.isArray(assetLinks) && assetLinks.length > 0, 'assetlinks.json must contain an entry');
    assert.strictEqual(assetLinks[0].target.package_name, 'com.lonkind.app');
    assert.ok(
      Array.isArray(assetLinks[0].target.sha256_cert_fingerprints) &&
        assetLinks[0].target.sha256_cert_fingerprints[0].startsWith('F2:C5:47:F9:'),
      'assetlinks.json must pin the Lonkind release certificate fingerprint'
    );

    const apkStat = fs.statSync(path.join(process.cwd(), 'public/downloads/lonkind.apk'));
    assert.ok(apkStat.size > 1_000_000, 'Signed Lonkind APK must exist and exceed 1MB');
    assert.ok(fs.existsSync(path.join(process.cwd(), 'public/icon-192x192.png')), 'PWA 192x192 icon must exist');
    assert.ok(fs.existsSync(path.join(process.cwd(), 'public/og-banner.png')), 'OpenGraph banner must exist');

    const downloadPage = read('src/app/download/page.tsx');
    const publicFooter = read('src/components/social/public-footer.tsx');
    assert.ok(downloadPage.includes('/downloads/lonkind.apk') && downloadPage.includes('com.lonkind.app'));
    assert.ok(publicFooter.includes('/download'));
  });

  await runTest('35. Admin Payout Approval Queue Crash Fix & Safe Record Normalization', async () => {
    const norm = loadTsModule('src/lib/admin-payout-normalize.ts');

    const legacyOrFlwDoc = norm.normalizeAdminPayoutRequest({
      id: 'payout_flw_admin_123',
      userId: 'uid_admin',
      amount: 120,
      currency: 'usd',
      diamondAmount: 10000,
      accountNumber: '****9999',
      accountName: 'Prosper Amoma',
      status: 'pending_review',
      createdAt: 'not-a-valid-date',
    });

    assert.strictEqual(legacyOrFlwDoc.id, 'payout_flw_admin_123');
    assert.strictEqual(legacyOrFlwDoc.currency, 'USD');
    assert.strictEqual(legacyOrFlwDoc.amount, 120);
    assert.strictEqual(legacyOrFlwDoc.amountNaira, 120);
    assert.ok(Array.isArray(legacyOrFlwDoc.flagReasons) && legacyOrFlwDoc.flagReasons.length === 0);
    assert.strictEqual(legacyOrFlwDoc.createdAt, null, 'Invalid timestamps must normalize to null cleanly');

    const withHoldReasons = norm.normalizeAdminPayoutRequest({
      reference: 'payout_ps_1',
      holdReasons: ['new_or_changed_bank_beneficiary', 'amount_above_150_usd_auto_cap'],
      amountNaira: 15000,
      payoutMethod: 'paystack',
    });
    assert.strictEqual(withHoldReasons.id, 'payout_ps_1');
    assert.strictEqual(withHoldReasons.flagReasons.length, 2);
    assert.strictEqual(withHoldReasons.payoutMethod, 'paystack');

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const panel = read('src/components/social/admin-panel-view.tsx');
    const api = read('src/app/api/admin/approve-payout/route.ts');
    assert.ok(panel.includes('normalizeAdminPayoutRequest') && panel.includes('formatSubmittedAgo'));
    assert.ok(panel.includes('mark_settled'));
    assert.ok(api.includes('normalizeAdminPayoutRequest') && api.includes('queryQueueByStatus'));
  });

  await runTest('36. Safety & Reporting System: 6 Surfaces, Child Safety Fast-Track, Block/Mute & Safety Page', async () => {
    const sp = loadTsModule('src/lib/safety-policy.ts');

    assert.strictEqual(sp.SAFETY_REPORT_CATEGORIES.length, 7, 'Must expose all 7 report categories');
    assert.strictEqual(sp.SAFETY_REPORT_CATEGORIES[0].label, 'Child Safety / Minor in danger');
    assert.strictEqual(sp.isChildSafetyCategory('Child Safety'), true);
    assert.strictEqual(sp.isChildSafetyCategory('Child Safety / Minor in danger'), true);
    assert.strictEqual(sp.isChildSafetyCategory('Spam'), false);
    assert.strictEqual(sp.resolveReportPriority('Child Safety'), 'HIGH');
    assert.strictEqual(sp.resolveReportPriority('Harassment'), 'NORMAL');

    assert.strictEqual(sp.normalizeAdminReportStatus('pending', 'saved_pending'), 'Pending');
    assert.strictEqual(sp.normalizeAdminReportStatus('resolved', 'admin_dismissed'), 'Reviewed');
    assert.strictEqual(sp.normalizeAdminReportStatus('hidden', 'hide_content'), 'Action Taken');
    assert.strictEqual(sp.normalizeAdminReportStatus('resolved', 'admin_ban_user'), 'Action Taken');

    const sorted = sp.sortReportsForAdmin([
      { id: 'r_normal_new', reportReason: 'Spam', priority: 'NORMAL', created_at: '2026-12-16T10:00:00Z' },
      { id: 'r_child_old', reportReason: 'Child Safety', priority: 'HIGH', created_at: '2026-12-15T10:00:00Z' },
      { id: 'r_normal_old', reportReason: 'Harassment', priority: 'NORMAL', created_at: '2026-12-14T10:00:00Z' },
      { id: 'r_child_new', reportReason: 'Child Safety', priority: 'HIGH', created_at: '2026-12-16T09:00:00Z' },
    ]);
    assert.deepStrictEqual(
      sorted.map((r) => r.id),
      ['r_child_new', 'r_child_old', 'r_normal_new', 'r_normal_old'],
      'Child Safety HIGH priority reports must always sort to the top, newest first'
    );

    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const unified = read('src/components/social/unified-report-dialog.tsx');
    const submitReport = read('src/app/api/moderation/submit-report/route.ts');
    const adminModApi = read('src/app/api/admin/moderation/route.ts');
    const adminModUi = read('src/components/social/admin-moderation-dashboard.tsx');
    const videosView = read('src/components/social/videos-view.tsx');
    const commentSheet = read('src/components/social/comment-sheet.tsx');
    const liveView = read('src/components/social/live-stream-view.tsx');
    const msgMenu = read('src/components/social/MessageActionMenu.tsx');
    const msgView = read('src/components/social/messaging-view.tsx');
    const dockedChat = read('src/components/social/docked-chat-window.tsx');
    const profileView = read('src/components/social/profile-view.tsx');
    const safetyPage = read('src/app/settings/safety/page.tsx');
    const settingsPage = read('src/app/settings/page.tsx');
    const signUpForm = read('src/components/social/sign-up-form.tsx');
    const rules = read('firestore.rules');

    assert.ok(unified.includes('maxLength={500}') && unified.includes('Tell us what happened (optional)'));
    assert.ok(submitReport.includes('isChildSafetyCategory') && submitReport.includes('child_safety_fast_track_hidden') && submitReport.includes('sendAdminAlertEmail'));
    assert.ok(adminModApi.includes('sortReportsForAdmin') && adminModApi.includes('warn_user') && adminModApi.includes('ban_user') && adminModApi.includes('hide_content'));
    assert.ok(adminModUi.includes('View Content') && adminModUi.includes('Hide Content') && adminModUi.includes('Warn User') && adminModUi.includes('Ban User') && adminModUi.includes('Dismiss Report'));
    assert.ok(videosView.includes('targetType="video"') && videosView.includes('UnifiedReportDialog'));
    assert.ok(commentSheet.includes('targetType="comment"') && commentSheet.includes('UnifiedReportDialog'));
    assert.ok(liveView.includes('targetType="livestream"') && liveView.includes('isReportLiveOpen'));
    assert.ok(msgMenu.includes('Report Message') && msgView.includes('targetType="message"') && dockedChat.includes('targetType="message"'));
    assert.ok(profileView.includes('handleToggleBlock') && profileView.includes('handleToggleMute') && profileView.includes('Mute User'));
    assert.ok(safetyPage.includes('SAFETY_AND_COMMUNITY_RULES') && settingsPage.includes('/settings/safety') && signUpForm.includes('/settings/safety'));
    assert.ok(rules.includes('match /blocks/{blockId}') && rules.includes('match /reports/{reportId}'));
  });

  await runTest('37. Transparent App Cut Disclosures (25% Standard / 20% Pro) & Pro Webhook Promo Lock', async () => {
    const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const terms = read('src/app/terms/page.tsx');
    const settingsTerms = read('src/app/settings/terms/page.tsx');
    const refund = read('src/app/refund-policy/page.tsx');
    const tipDialog = read('src/components/social/tip-dialog.tsx');
    const walletView = read('src/components/social/wallet-view.tsx');
    const flwPayout = read('src/app/api/flutterwave/payout/route.ts');
    const psPayout = read('src/app/api/paystack/payout/route.ts');
    const flwWebhook = read('src/app/api/flutterwave/webhook/route.ts');

    assert.ok(terms.includes('25% platform cut') && terms.includes('20% platform cut') && terms.includes('Lonkind Pro'));
    assert.ok(settingsTerms.includes('25% Standard platform cut') && settingsTerms.includes('20% Lonkind Pro cut'));
    assert.ok(refund.includes('25% Standard platform cut') && refund.includes('20% with Lonkind Pro'));
    assert.ok(tipDialog.includes('25% Standard App Cut') && tipDialog.includes('20% with Lonkind Pro'));
    assert.ok(walletView.includes('/settings/pro') && walletView.includes('resolveProEntitlements'));
    assert.ok(flwPayout.includes('proEntitlements.payoutFeeRate') && psPayout.includes('proEntitlements.payoutFeeRate'));
    assert.ok(flwWebhook.includes('promo_redemptions') && flwWebhook.includes('buildPromoRedemptionDocId'));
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
