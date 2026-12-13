const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '../..');

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (spec) => {
    if (Object.prototype.hasOwnProperty.call(mocks, spec)) return mocks[spec];
    if (spec.startsWith('@/')) {
      const target = path.join(ROOT, 'src', spec.slice(2));
      if (fs.existsSync(target + '.ts')) return loadTsModule(path.relative(ROOT, target + '.ts'), mocks);
      if (fs.existsSync(target + '.tsx')) return loadTsModule(path.relative(ROOT, target + '.tsx'), mocks);
    }
    return require(spec);
  };
  const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', transpiled);
  fn(customRequire, mod, mod.exports, path.dirname(fullPath), fullPath);
  return mod.exports;
}

async function run() {
  // 1. Custom Ads Credit Slider Math (600 views/$1, 1 day per $2 capped at 14 days)
  const adsSchema = loadTsModule('src/lib/ads-schema.ts');
  assert.strictEqual(adsSchema.AD_VIEWS_PER_USD, 600);
  const p1 = adsSchema.calculateCustomAdPlan(1);
  assert.strictEqual(p1.budgetUsd, 1);
  assert.strictEqual(p1.targetImpressions, 600);
  assert.strictEqual(p1.durationDays, 1);
  assert.strictEqual(p1.durationHours, 24);

  const p5 = adsSchema.calculateCustomAdPlan(5);
  assert.strictEqual(p5.targetImpressions, 3000);
  assert.strictEqual(p5.durationDays, 3); // ceil(5/2) = 3 days

  const p50 = adsSchema.calculateCustomAdPlan(50);
  assert.strictEqual(p50.targetImpressions, 30000);
  assert.strictEqual(p50.durationDays, 14); // capped at 14 days

  const pLow = adsSchema.calculateCustomAdPlan(0.1);
  assert.strictEqual(pLow.budgetUsd, 1); // clamped to $1 minimum
  console.log('PASS [new-features]: 1. Custom Ads Credit slider math (600 views/$1, auto duration 1d/$2 max 14d)');

  // 2. Automated Creator Ads Approval Policy Engine
  const adReview = loadTsModule('src/lib/automated-ad-review.ts', {
    'firebase-admin/firestore': { FieldValue: {}, Timestamp: { fromMillis: () => ({}) } },
    genkit: { z: { object: () => ({}), enum: () => ({}), number: () => ({ min: () => ({ max: () => ({}) }) }), string: () => ({}) } },
    '@/ai/genkit': { ai: {} },
    '@/lib/firebase-admin': { adminDb: {} },
    '@/lib/ad-flutterwave-refund': { executeFlutterwaveAdRefund: async () => ({ ok: true }) },
    '@/app/actions/sendNotification': { sendPushNotification: async () => ({ success: true }) },
  });

  const cleanAd = await adReview.evaluateAdCampaignPolicy(
    {
      title: 'Listen to my new Afrobeats single!',
      description: 'Streaming everywhere tonight, check out the video clip.',
      ctaLabel: 'Watch Now',
      destinationUrl: '/?post=abc123',
      mediaType: 'video',
      interestCategories: ['Music'],
      budgetUsd: 5,
      publisherStanding: 'Good Standing',
      publisherIsAdult: true,
    },
    { skipAi: true }
  );
  assert.strictEqual(cleanAd.decision, 'auto_approved');

  const scamAd = await adReview.evaluateAdCampaignPolicy(
    {
      title: 'Double your bitcoin in 24 hours guaranteed profit!',
      description: 'Send 1 btc get 2 btc back.',
      ctaLabel: 'Learn More',
      destinationUrl: '/?post=bad1',
      mediaType: 'image',
      interestCategories: ['Business'],
      budgetUsd: 5,
      publisherStanding: 'Good Standing',
      publisherIsAdult: true,
    },
    { skipAi: true }
  );
  assert.strictEqual(scamAd.decision, 'auto_rejected');

  const highBudgetAd = await adReview.evaluateAdCampaignPolicy(
    {
      title: 'Major concert tour announcement',
      description: 'Tickets live now for Lagos & London.',
      ctaLabel: 'View Post',
      destinationUrl: '/?post=big1',
      mediaType: 'video',
      interestCategories: ['Music'],
      budgetUsd: 150,
      publisherStanding: 'Good Standing',
      publisherIsAdult: true,
    },
    { skipAi: true }
  );
  assert.strictEqual(highBudgetAd.decision, 'escalated_admin');

  const cryptoAd = await adReview.evaluateAdCampaignPolicy(
    {
      title: 'Join our daily forex trading signals group',
      description: 'Market commentary every morning.',
      ctaLabel: 'Learn More',
      destinationUrl: '/?post=fx1',
      mediaType: 'image',
      interestCategories: ['Business'],
      budgetUsd: 10,
      publisherStanding: 'Good Standing',
      publisherIsAdult: true,
    },
    { skipAi: true }
  );
  assert.strictEqual(cryptoAd.decision, 'escalated_admin');
  console.log('PASS [new-features]: 2. Automated Creator Ads Approval (auto-approve, auto-reject, & admin escalation)');

  // 3. Proactive Pre-Publish AI Content Moderation
  const preMod = loadTsModule('src/lib/pre-publish-moderation.ts', {
    genkit: { z: { object: () => ({}), enum: () => ({}), number: () => ({ min: () => ({ max: () => ({}) }) }), string: () => ({}) } },
    '@/ai/genkit': { ai: {} },
  });

  const cleanPost = await preMod.evaluatePrePublishContent(
    { contentType: 'post', text: 'Amazing vibes at the studio today!', hasMedia: true },
    { skipAi: true }
  );
  assert.strictEqual(cleanPost.allowed, true);
  assert.strictEqual(cleanPost.action, 'allow');

  const shortComment = await preMod.evaluatePrePublishContent(
    { contentType: 'comment', text: 'Fire track!', hasMedia: false },
    { skipAi: true }
  );
  assert.strictEqual(shortComment.allowed, true);
  assert.strictEqual(shortComment.source, 'fast_pass');

  const blockedScam = await preMod.evaluatePrePublishContent(
    { contentType: 'comment', text: 'Send 1 btc get 3 btc instantly, double your bitcoin now!' },
    { skipAi: true }
  );
  assert.strictEqual(blockedScam.allowed, false);
  assert.strictEqual(blockedScam.action, 'block');

  const flaggedPromo = await preMod.evaluatePrePublishContent(
    { contentType: 'post', text: 'DM me for forex signals and crypto updates this week' },
    { skipAi: true }
  );
  assert.strictEqual(flaggedPromo.allowed, true);
  assert.strictEqual(flaggedPromo.action, 'flag');
  console.log('PASS [new-features]: 3. Proactive Pre-Publish AI Content Moderation (allow, fast-pass, block, flag)');

  // 4. Cross-Device Notification Login Approval Cryptography
  const devId = loadTsModule('src/lib/device-identity.ts');
  const devAuth = loadTsModule('src/lib/device-approval-server.ts', {
    '@/lib/device-identity': devId,
  });
  const ch = devAuth.createDeviceApprovalChallenge('req_123', 'uid_abc');
  assert.match(ch.code, /^\d{6}$/);
  assert.match(ch.matchNumber, /^\d{2}$/);
  assert.strictEqual(devAuth.safeHashEqual(ch.pollSecretHash, devAuth.hashPollSecret(ch.pollSecret)), true);
  assert.strictEqual(devAuth.safeHashEqual(ch.pollSecretHash, devAuth.hashPollSecret('wrong-secret')), false);
  const recomputedCodeHash = devAuth.hashApprovalCode({
    requestId: 'req_123',
    uid: 'uid_abc',
    salt: ch.codeSalt,
    code: ch.code,
  });
  assert.strictEqual(devAuth.safeHashEqual(ch.codeHash, recomputedCodeHash), true);
  const wrongUidHash = devAuth.hashApprovalCode({
    requestId: 'req_123',
    uid: 'uid_other',
    salt: ch.codeSalt,
    code: ch.code,
  });
  assert.strictEqual(devAuth.safeHashEqual(ch.codeHash, wrongUidHash), false);
  assert.strictEqual(
    devAuth.summarizeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'),
    'iPhone (Safari)'
  );
  console.log('PASS [new-features]: 4. Cross-Device Notification Approval cryptography & binding invariants');

  // 5. Firestore Rules Coverage
  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.ok(rulesText.includes('match /deviceApprovalRequests/{requestId}'), 'Missing deviceApprovalRequests rule');
  assert.ok(rulesText.includes('match /security_device_approvals/{requestId}'), 'Missing security_device_approvals rule');
  assert.ok(rulesText.includes('match /moderation_precheck_logs/{logId}'), 'Missing moderation_precheck_logs rule');
  console.log('PASS [new-features]: 5. Firestore security rules lock down device approvals & pre-publish moderation logs');

  console.log('NEW FEATURES SUITE: 5/5 passed.');
}

run().catch((err) => {
  console.error('NEW FEATURES SUITE FAILED:', err);
  process.exit(1);
});
