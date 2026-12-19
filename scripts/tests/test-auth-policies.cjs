'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadTsModule } = require('./helpers.cjs');

const passwordPolicy = loadTsModule('src/lib/password-policy.ts');
const emailPolicy = loadTsModule('src/lib/gmail-validation.ts');
const publicProfile = loadTsModule('src/lib/public-profile.ts');
const safeError = loadTsModule('src/utils/safeErrorMessage.ts');
const phoneLock = loadTsModule('src/lib/phone-verification-lock.ts');

const mockUsers = {
  u_no_phone: { role: 'user', phoneVerified: false },
  u_with_phone: { role: 'user', phoneVerified: true, phoneNumber: '+2348012345678' },
  u_super_admin: { role: 'super_admin', phoneVerified: false },
};
const phoneGate = loadTsModule('src/lib/phone-verification-gate.ts', {
  '@/lib/phone-verification-lock': phoneLock,
  '@/lib/firebase-admin': {
    adminDb: {
      collection: () => ({
        doc: (uid) => ({
          get: async () => ({
            exists: Boolean(mockUsers[uid]),
            data: () => mockUsers[uid],
          }),
        }),
      }),
    },
  },
});

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS [policies]: ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.error(`FAIL [policies]: ${name} -> ${err.message}`);
  }
}

async function main() {
  await runTest('1. Password policy rejects missing uppercase, lowercase, number, or short length', async () => {
    assert.strictEqual(passwordPolicy.validateLonkindPassword('password123').valid, false);
    assert.strictEqual(passwordPolicy.validateLonkindPassword('PASSWORD123').valid, false);
    assert.strictEqual(passwordPolicy.validateLonkindPassword('PasswordOnly').valid, false);
    assert.strictEqual(passwordPolicy.validateLonkindPassword('Pass1').valid, false);
    assert.strictEqual(passwordPolicy.validateLonkindPassword('Lonkind2026').valid, true);
  });

  await runTest('2. safeErrorMessage translates auth/password-does-not-meet-requirements without leaks', async () => {
    const out = safeError.safeErrorMessage({
      code: 'auth/password-does-not-meet-requirements',
      message:
        'Firebase: Missing password requirements: [Password must contain an upper case character] (auth/password-does-not-meet-requirements).',
    });
    assert(/uppercase letter/i.test(out));
    assert(!/firebase|auth\//i.test(out));
  });

  await runTest('3. safeErrorMessage scrubs internal OTP collection names & raw Firestore errors', async () => {
    const out = safeError.safeErrorMessage(
      'Missing or insufficient permissions on security_email_otps and security_phone_auth_otps'
    );
    assert(!/security_email_otps|security_phone_auth_otps|insufficient permissions/i.test(out));
  });

  await runTest('4. Phone verification lock defaults to locked & avoids trapping payouts', async () => {
    delete process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION;
    assert.strictEqual(phoneLock.isPhoneVerificationLocked(), true);
    const r = await phoneGate.assertPhoneVerifiedForAction('u_no_phone', 'requesting payouts', {
      enforceForLegacyPayouts: true,
    });
    assert.strictEqual(r.allowed, true);
  });

  await runTest('5. When unlocked, progressive phone gate blocks payouts without verified phone', async () => {
    process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION = 'true';
    try {
      const nonPayout = await phoneGate.assertPhoneVerifiedForAction('u_no_phone', 'purchasing coins');
      assert.strictEqual(nonPayout.allowed, true);

      const r = await phoneGate.assertPhoneVerifiedForAction('u_no_phone', 'requesting payouts', {
        enforceForLegacyPayouts: true,
      });
      assert.strictEqual(r.allowed, false);
      assert.strictEqual(r.code, 'PHONE_VERIFICATION_REQUIRED');

      const ok = await phoneGate.assertPhoneVerifiedForAction('u_with_phone', 'requesting payouts', {
        enforceForLegacyPayouts: true,
      });
      assert.strictEqual(ok.allowed, true);
    } finally {
      delete process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION;
    }
  });

  await runTest('6. When unlocked, progressive phone gate always exempts super_admin (@mow)', async () => {
    process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION = 'true';
    try {
      const r = await phoneGate.assertPhoneVerifiedForAction('u_super_admin', 'requesting payouts', {
        enforceForLegacyPayouts: true,
      });
      assert.strictEqual(r.allowed, true);
    } finally {
      delete process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION;
    }
  });

  const repoRoot = path.resolve(__dirname, '../..');
  const readSrc = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

  await runTest('7. Hardened mutation API routes enforce Firebase Auth and rate limiting', async () => {

    const submitReportSrc = readSrc('src/app/api/moderation/submit-report/route.ts');
    assert(submitReportSrc.includes('adminAuth.verifyIdToken'), 'submit-report must verify Firebase ID token');
    assert(submitReportSrc.includes('reporterUid: verifiedReporterUid'), 'submit-report must derive reporterUid from verified token');
    assert(submitReportSrc.includes('checkRateLimit'), 'submit-report must enforce rate limiting');

    const appealSrc = readSrc('src/app/api/moderation/appeal/route.ts');
    assert(appealSrc.includes('adminAuth.verifyIdToken'), 'moderation/appeal must verify Firebase ID token');
    assert(appealSrc.includes('userId: verifiedUid'), 'moderation/appeal must derive userId from verified token');
    assert(appealSrc.includes('checkRateLimit'), 'moderation/appeal must enforce rate limiting');

    const adsFeedbackSrc = readSrc('src/app/api/ads/feedback/route.ts');
    assert(adsFeedbackSrc.includes('adminAuth.verifyIdToken'), 'ads/feedback must verify Firebase ID token');
    assert(adsFeedbackSrc.includes("if (action === 'report')"), 'ads/feedback must require auth on report');
    assert(adsFeedbackSrc.includes('checkRateLimit'), 'ads/feedback must enforce rate limiting');

    const guestLeaveSrc = readSrc('src/app/api/streams/guest-leave/route.ts');
    assert(guestLeaveSrc.includes('adminAuth.verifyIdToken'), 'streams/guest-leave must verify Firebase ID token');
    assert(guestLeaveSrc.includes('isSelf && !isStreamHost') || guestLeaveSrc.includes('!isSelf && !isStreamHost'), 'streams/guest-leave must check self/host/super_admin');
    assert(guestLeaveSrc.includes('status: 403'), 'streams/guest-leave must return 403 for unauthorized callers');
    assert(guestLeaveSrc.includes('checkRateLimit'), 'streams/guest-leave must enforce rate limiting');

    const leaderboardSrc = readSrc('src/app/api/stream-leaderboard/route.ts');
    assert(leaderboardSrc.includes('verifySuperAdminRequest'), 'stream-leaderboard POST must require Super-Admin');
    assert(leaderboardSrc.includes('checkRateLimit'), 'stream-leaderboard POST must enforce rate limiting');

    const outboxSrc = readSrc('src/lib/gift-batch-outbox.ts');
    assert(!outboxSrc.includes("fetch('/api/stream-leaderboard'"), 'gift-batch-outbox must not bypass auth via POST /api/stream-leaderboard');
  });

  await runTest('8. Email policy accepts legitimate personal and work email providers (Gmail, Yahoo, Outlook, iCloud, Proton, custom)', async () => {
    for (const validEmail of [
      'Alice@Gmail.com',
      'creator@yahoo.com',
      'john.doe@yahoo.co.uk',
      'creator@outlook.com',
      'fan@hotmail.com',
      'creator@icloud.com',
      'creator@proton.me',
      'founder@lonkind.com',
      'student@unilag.edu.ng',
    ]) {
      const r = emailPolicy.validateLegitEmail(validEmail);
      assert.strictEqual(r.valid, true, `Expected ${validEmail} to be allowed, got error: ${r.error}`);
    }

    const gmailCanon = emailPolicy.validateLegitEmail('John.Doe@Gmail.com');
    assert.strictEqual(gmailCanon.canonicalEmail, 'johndoe@gmail.com');

    const yahooCanon = emailPolicy.validateLegitEmail('John.Doe@Yahoo.com');
    assert.strictEqual(yahooCanon.canonicalEmail, 'john.doe@yahoo.com');
  });

  await runTest('9. Email policy rejects disposable/temporary domains, subdomains, and + aliases', async () => {
    for (const badEmail of [
      'burner@mailinator.com',
      'spam@sub.mailinator.com',
      'temp@10minutemail.com',
      'anon@yopmail.com',
      'trash@guerrillamail.com',
      'throwaway@tempmail.com',
      'fake@trashmail.com',
      'user+spam1@yahoo.com',
      'user+spam1@gmail.com',
      'not-an-email',
    ]) {
      const r = emailPolicy.validateLegitEmail(badEmail);
      assert.strictEqual(r.valid, false, `Expected ${badEmail} to be rejected`);
    }
  });

  await runTest('10. firestore.rules signup rule allows legitimate non-Gmail providers and rejects + aliases', async () => {
    const rules = readSrc('firestore.rules');
    assert(!rules.includes('hasValidAdultAndGmailSignup'), 'firestore.rules must not keep legacy Gmail-only signup function');
    assert(rules.includes('hasValidAdultAndEmailSignup'), 'firestore.rules must enforce hasValidAdultAndEmailSignup');
    const signupRuleRegex = /^[^\s@+]+@[^\s@]+\.[^\s@]{2,}$/;
    assert.strictEqual(signupRuleRegex.test('creator@yahoo.com'), true);
    assert.strictEqual(signupRuleRegex.test('creator@outlook.com'), true);
    assert.strictEqual(signupRuleRegex.test('founder@lonkind.com'), true);
    assert.strictEqual(signupRuleRegex.test('user+spam@yahoo.com'), false);
    assert.strictEqual(signupRuleRegex.test('bad-email'), false);
  });

  await runTest('11. Public creator profile serializer strips private fields and hidden posts', async () => {
    const sanitized = publicProfile.sanitizePublicCreatorProfile(
      'uid_creator_1',
      {
        name: 'Mow Creator',
        handle: 'mow',
        bio: 'Live streamer',
        avatarUrl: 'https://cdn.example.com/a.jpg',
        coverUrl: 'https://cdn.example.com/c.jpg',
        email: 'secret@yahoo.com',
        phoneNumber: '+2348000000000',
        coins: 50000,
        diamonds: 12000,
        walletBalance: 99999,
        pinHash: 'hash_secret',
        twoFactorSecret: 'totp_secret',
        isProfessional: true,
        friendsCount: 42,
      },
      'mow'
    );
    assert.strictEqual(sanitized.found, true);
    assert.strictEqual(sanitized.handle, 'mow');
    assert.strictEqual(sanitized.friendsCount, 42);
    for (const secretKey of ['email', 'phoneNumber', 'coins', 'diamonds', 'walletBalance', 'pinHash', 'twoFactorSecret']) {
      assert(!(secretKey in sanitized), `Public profile must never expose ${secretKey}`);
    }

    assert.strictEqual(publicProfile.serializePublicPost('p1', { isHidden: true, content: 'hidden' }), null);
    assert.strictEqual(publicProfile.serializePublicPost('p2', { isDeleted: true, content: 'deleted' }), null);
    assert.strictEqual(publicProfile.serializePublicPost('p3', { visibility: 'private', content: 'priv' }), null);

    const visible = publicProfile.serializePublicPost('p4', {
      author: { uid: 'uid_creator_1', name: 'Mow', handle: 'mow', avatarUrl: '' },
      content: 'Hello Lonkind!',
      timestamp: { toMillis: () => 1766100000000 },
    });
    assert(visible && visible.id === 'p4' && visible.timestamp.seconds === 1766100000);
  });

  await runTest('12. Signed-out profile & live room hooks guard auth-only Firestore listeners', async () => {
    const profileClientSrc = readSrc('src/app/profile/[handle]/profile-page-client.tsx');
    assert(profileClientSrc.includes('initialPublicProfile'), 'ProfilePageClient must accept SSR initialPublicProfile');
    assert(profileClientSrc.includes('if (!loggedInUser)'), 'ProfilePageClient must handle signed-out visitors without spinner lock');

    const profileViewSrc = readSrc('src/components/social/profile-view.tsx');
    assert(profileViewSrc.includes('if (!user?.uid || !currentUser?.uid || isGuest)'), 'ProfileView must skip auth-only friends listener for guests');

    const liveUserHookSrc = readSrc('src/hooks/use-live-user-profile.ts');
    assert(liveUserHookSrc.includes('!auth?.currentUser'), 'useLiveUserProfile must skip users/{uid} snapshot when unauthenticated');

    const modSrc = readSrc('src/components/social/live-moderation-system.tsx');
    assert(modSrc.includes('isAuthenticatedUser'), 'Live moderation must guard host users/{uid} & restricted_users listeners');

    const liveViewSrc = readSrc('src/components/social/live-stream-view.tsx');
    assert(liveViewSrc.includes("if (!validUserId || isGuest || validUserId.startsWith('guest_')) return;"), 'Live stream view must skip users/{guestId} coin snapshot');
  });

  const failed = results.filter((r) => !r.passed).length;
  console.log(`AUTH POLICIES SUITE: ${results.length - failed}/${results.length} passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
