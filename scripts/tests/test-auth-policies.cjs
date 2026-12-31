'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadTsModule } = require('./helpers.cjs');

const passwordPolicy = loadTsModule('src/lib/password-policy.ts');
const emailPolicy = loadTsModule('src/lib/gmail-validation.ts');
const publicProfile = loadTsModule('src/lib/public-profile.ts');
const shareUrl = loadTsModule('src/lib/share-url.ts');
const referrals = loadTsModule('src/lib/referrals.ts', { '@/lib/share-url': shareUrl });
const postPolls = loadTsModule('src/lib/post-polls.ts');
const safeError = loadTsModule('src/utils/safeErrorMessage.ts');
const phoneLock = loadTsModule('src/lib/phone-verification-lock.ts');
const profileBadges = loadTsModule('src/lib/profile-badges.ts');
const recommendationEngine = loadTsModule('src/lib/recommendation-engine.ts');
const contentSafetyTier = loadTsModule('src/lib/content-safety-tier.ts');
const feedRanking = loadTsModule('src/lib/feed-ranking.ts', {
  './recommendation-engine': recommendationEngine,
  './content-safety-tier': contentSafetyTier,
});
const vibesBotPolicy = loadTsModule('src/lib/vibes-bot-policy.ts');

const mockUsers = {
  u_no_phone: { role: 'user', phoneVerified: false },
  u_verified_email: { role: 'user', phoneVerified: false, emailVerified: true, email: 'creator@example.com' },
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

  await runTest('13. Public guest feed strips VIP locked content and explores anonymous safely', async () => {
    assert.strictEqual(
      publicProfile.serializePublicPost('vip_1', {
        isVipOnly: true,
        unlockCoins: 150,
        content: 'SECRET_VIP_TEXT',
        imageUrl: 'https://cdn.example.com/vip-secret.jpg',
        videoUrl: 'https://cdn.example.com/vip-secret.mp4',
        author: { uid: 'c1', name: 'Creator', handle: 'creator', avatarUrl: '' },
      }).content,
      '',
      'VIP paywalled post content must be withheld from unauthenticated SSR payload'
    );
    const vipPost = publicProfile.serializePublicPost('vip_1', {
      isVipOnly: true,
      unlockCoins: 150,
      content: 'SECRET_VIP_TEXT',
      imageUrl: 'https://cdn.example.com/vip-secret.jpg',
      author: { uid: 'c1', name: 'Creator', handle: 'creator', avatarUrl: '' },
    });
    assert.strictEqual(vipPost.imageUrl, undefined);
    assert.strictEqual(vipPost.unlockCoins, 150);
    assert.strictEqual(
      publicProfile.serializePublicPost('mod_hidden', { moderationStatus: 'hidden', content: 'hidden' }),
      null
    );

    const exploreSrc = readSrc('src/app/api/explore/feed/route.ts');
    assert(!exploreSrc.includes('body.uid'), 'Explore feed must never accept unverified body.uid impersonation');
    assert(exploreSrc.includes('status: 401'), 'Explore feed must reject unauthenticated callers with 401');
  });

  await runTest('14. Homepage strictly requires login before loading feeds & unauthenticated feed routes are removed', async () => {
    const homeSrc = readSrc('src/app/page.tsx');
    assert(!homeSrc.includes('fetchPublicGuestDiscoveryPayload'), 'HomePage SSR must not load feed posts for signed-out visitors');

    const socialHomeSrc = readSrc('src/components/social/social-home-page.tsx');
    assert(!socialHomeSrc.includes('GuestDiscoveryFeed'), 'SocialHomePage must not render GuestDiscoveryFeed for logged-out visitors');
    assert(socialHomeSrc.includes('SignInForm'), 'SocialHomePage must require SignInForm before loading feeds');

    assert.strictEqual(fs.existsSync(path.join(repoRoot, 'src/app/api/public/feed/route.ts')), false, 'Public feed API must stay removed');
    assert.strictEqual(fs.existsSync(path.join(repoRoot, 'src/lib/public-feed-server.ts')), false, 'Public guest feed server helper must stay removed');
    assert.strictEqual(fs.existsSync(path.join(repoRoot, 'src/app/post/[postId]/page.tsx')), false, 'Unauthenticated /post/[postId] page must stay removed');

    const rules = readSrc('firestore.rules');
    assert(rules.includes('match /posts/{postId}') && !/match \/posts\/\{postId\}\s*\{\s*allow read:\s*if true;/.test(rules), 'posts collection must require sign-in to read');
  });

  await runTest('15. Referral policy blocks unverified, self, duplicate-email, and repeat claims cleanly', async () => {
    assert.strictEqual(referrals.buildReferralInviteUrl('@Mow'), 'https://lonkind.com/signup?ref=mow');
    assert(referrals.buildWhatsAppReferralShareUrl('mow', 'Prosper').includes('https://wa.me/?text='));

    assert.strictEqual(
      referrals.validateReferralEligibility({
        callerUid: 'u2',
        callerEmailVerified: false,
        referrerUid: 'u1',
        alreadyReferred: false,
      }).ok,
      false
    );
    assert.strictEqual(
      referrals.validateReferralEligibility({
        callerUid: 'u1',
        callerEmailVerified: true,
        referrerUid: 'u1',
        alreadyReferred: false,
      }).ok,
      false
    );
    assert.strictEqual(
      referrals.validateReferralEligibility({
        callerUid: 'u2',
        callerEmailVerified: true,
        callerCanonicalEmail: 'sameperson@gmail.com',
        referrerUid: 'u1',
        referrerCanonicalEmail: 'sameperson@gmail.com',
        alreadyReferred: false,
      }).ok,
      false
    );
    assert.strictEqual(
      referrals.validateReferralEligibility({
        callerUid: 'u2',
        callerEmailVerified: true,
        referrerUid: 'u1',
        alreadyReferred: true,
      }).ok,
      false
    );
    assert.strictEqual(
      referrals.validateReferralEligibility({
        callerUid: 'u2',
        callerEmailVerified: true,
        callerCanonicalEmail: 'alice@yahoo.com',
        referrerUid: 'u1',
        referrerCanonicalEmail: 'mow@lonkind.com',
        alreadyReferred: false,
      }).ok,
      true
    );

    const rules = readSrc('firestore.rules');
    assert(rules.includes('match /referrals/{referredUid}') && rules.includes("'verifiedReferralCount'"), 'firestore.rules must protect referral counters & ledger');
  });

  await runTest('16. Interactive Feed Polls validate unique options, compute % accurately, and serialize cleanly', async () => {
    assert.strictEqual(postPolls.sanitizePollInput('Hi', ['Yes', 'No']), null);
    assert.strictEqual(postPolls.sanitizePollInput('Best team?', ['Only One']), null);
    const poll = postPolls.sanitizePollInput('Who wins Sunday?', ['Super Eagles', 'super eagles', 'Black Stars', 'Draw']);
    assert(poll && poll.options.length === 3, 'Duplicate poll options must be deduplicated cleanly');
    const pcts = postPolls.computePollPercentages({
      question: 'Who wins Sunday?',
      options: [
        { id: 'opt_1', label: 'A', votes: 3 },
        { id: 'opt_2', label: 'B', votes: 1 },
      ],
      totalVotes: 4,
    });
    assert.strictEqual(pcts[0].percent, 75);
    assert.strictEqual(pcts[1].percent, 25);

    const pollApiSrc = readSrc('src/app/api/posts/poll-vote/route.ts');
    assert(pollApiSrc.includes('adminAuth.verifyIdToken') && pollApiSrc.includes('runTransaction'), 'Poll vote endpoint must verify Firebase Auth & use ACID transaction');
  });

  await runTest('17. Community Hangout rooms enforce text bounds, velocity throttle, and pre-check moderation', async () => {
    const rules = readSrc('firestore.rules');
    assert(rules.includes('match /hangout_rooms/{roomId}/messages/{messageId}'), 'firestore.rules must define hangout_rooms message rules');
    assert(rules.includes('request.resource.data.text.size() <= 500') && rules.includes('isNotVelocityThrottled()'), 'Hangout chat must enforce max message size & velocity throttling');

    const hangoutsSrc = readSrc('src/components/social/topic-hangouts-view.tsx');
    assert(hangoutsSrc.includes('runPrePublishSafetyCheck') && hangoutsSrc.includes('HANGOUT_ROOMS'), 'TopicHangoutsView must run pre-publish safety filter across public rooms');
  });

  await runTest('18. Auth service/domain errors never falsely claim user lacks permission & signup modal prevents auth race', async () => {
    const svcErr = safeError.safeErrorMessage({
      code: 'auth/permission-denied-on-the-service.',
      message: 'Firebase: Error (auth/permission-denied-on-the-service.).',
    });
    assert(!/permission-denied|firebase|auth\//i.test(svcErr), 'Must scrub raw auth/permission-denied-on-the-service details');
    assert(svcErr !== safeError.SAFE_ERROR_MESSAGES.PERMISSION, 'Service-level error must not show user permission error');

    const homeSrc = readSrc('src/components/social/social-home-page.tsx');
    assert(homeSrc.includes('isSubmittingModalSignupRef'), 'SocialHomePage must guard modal signup against auth state race');
    assert(homeSrc.includes('validateRealFullName'), 'WelcomeDialog must validate real full name before writing users/{uid}');

    const nextCfg = readSrc('next.config.mjs');
    assert(nextCfg.includes('geolocation=(self)'), 'Permissions-Policy must allow first-party geolocation=(self) for Nearby feature');
  });

  await runTest('19. firestore.rules supports collectionGroup(reactions) read for signed-in users without allowing wildcard writes', async () => {
    const rules = readSrc('firestore.rules');
    assert(rules.includes('match /{path=**}/reactions/{reactionId}'), 'firestore.rules must include collectionGroup reactions read rule');
    assert(rules.includes('allow read: if isSignedIn();'), 'collectionGroup reactions read must require sign-in');
  });

  await runTest('20. Lonkind pre-permission gate asks before browser prompts and removes impactful-ideas authDomain from SW', async () => {
    const permLib = readSrc('src/lib/lonkind-permissions.ts');
    assert(permLib.includes('requestLonkindPermission') && permLib.includes('isPermissionGrantedSilently'));

    const layoutSrc = readSrc('src/app/layout.tsx');
    assert(layoutSrc.includes('LonkindPermissionDialog'), 'RootLayout must mount LonkindPermissionDialog');

    const fcmSrc = readSrc('src/lib/fcm.ts');
    assert(fcmSrc.includes('requestLonkindPermission'), 'FCM push helper must prompt Lonkind dialog before Notification.requestPermission');

    const nearbySrc = readSrc('src/components/social/nearby-view.tsx');
    assert(nearbySrc.includes('requestLonkindPermission'), 'NearbyView must prompt Lonkind dialog before geolocation');

    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    assert(homeFeedSrc.includes("isPermissionGrantedSilently('location')"), 'HomeFeed post creation must never surprise-prompt geolocation');

    const swSrc = readSrc('src/app/firebase-messaging-sw.js/route.ts');
    assert(swSrc.includes("process.env.NEXT_PUBLIC_FIREBASE_API_KEY"), 'FCM SW route must load apiKey dynamically from env');
    assert(!/AIza[0-9A-Za-z_-]{20,}/.test(swSrc), 'FCM SW route must never hardcode a literal Google API key');
    assert(swSrc.includes("'lonkind.com'"), 'FCM SW route must default authDomain to lonkind.com');
    assert(!swSrc.includes('impactful-ideas.firebaseapp.com'), 'FCM SW route must not expose impactful-ideas.firebaseapp.com');
  });

  await runTest('21. Firebase Phone Auth covers Sign-In, Sign-Up & Linking without locking worldwide Email users or leaking allowlists', async () => {
    process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION = 'true';
    try {
      const emailOk = await phoneGate.assertPhoneVerifiedForAction('u_verified_email', 'requesting payouts', {
        enforceForLegacyPayouts: true,
      });
      assert.strictEqual(emailOk.allowed, true, 'Verified email users must not be blocked from payouts');
    } finally {
      delete process.env.NEXT_PUBLIC_ENABLE_PHONE_VERIFICATION;
    }

    const regionErr = safeError.safeErrorMessage({
      code: 'auth/unsupported-country-code',
      message: 'SMS unable to be sent because region allowlist policy',
    });
    assert(!/allowlist|firebase|auth\//i.test(regionErr), 'Must not leak allowlist or Firebase details');

    const signInSrc = readSrc('src/components/social/sign-in-form.tsx');
    assert(signInSrc.includes('sendFirebasePhoneCode'), 'SignInForm must use Firebase Phone Auth for SMS');

    const signUpSrc = readSrc('src/components/social/sign-up-form.tsx');
    assert(signUpSrc.includes('sendFirebasePhoneCode'), 'SignUpForm must use Firebase Phone Auth for SMS');

    const verifySrc = readSrc('src/app/api/sendchamp/verify-otp/route.ts');
    assert(verifySrc.includes('decoded.phone_number !== normalized'), 'verify-otp must match verified Firebase phone_number');
    assert(verifySrc.includes('ACCOUNT_NOT_FOUND'), 'verify-otp must reject nonexistent accounts on sign-in');

    const privacySrc = readSrc('src/app/privacy/page.tsx');
    assert(!/allowlist|smsRegionConfig/i.test(privacySrc), 'Privacy policy must never expose internal SMS allowlist settings');

    // Verify phone-verified users can claim referrals (while duplicate phones are blocked)
    assert.strictEqual(
      referrals.validateReferralEligibility({
        callerUid: 'u_phone_only',
        callerEmailVerified: false,
        callerPhoneVerified: true,
        callerCanonicalPhone: '+2348011112222',
        referrerUid: 'u_inviter',
        referrerCanonicalPhone: '+2348099998888',
        alreadyReferred: false,
      }).ok,
      true
    );
    assert.strictEqual(
      referrals.validateReferralEligibility({
        callerUid: 'u_dup_phone',
        callerEmailVerified: false,
        callerPhoneVerified: true,
        callerCanonicalPhone: '+2348099998888',
        referrerUid: 'u_inviter',
        referrerCanonicalPhone: '+2348099998888',
        alreadyReferred: false,
      }).ok,
      false
    );
  });

  await runTest('22. Zero unauthenticated Server Actions remain & hardened API routes enforce verified Firebase Auth', async () => {
    const walkTs = (dir) => {
      const files = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walkTs(full));
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) files.push(full);
      }
      return files;
    };
    const actionFiles = walkTs(path.join(repoRoot, 'src')).filter((f) =>
      /^\s*['"]use server['"];?/m.test(fs.readFileSync(f, 'utf8'))
    );
    assert.strictEqual(actionFiles.length, 0, `Unexpected 'use server' directives found: ${actionFiles.join(', ')}`);

    const pushSrc = readSrc('src/app/api/notifications/push/route.ts');
    assert(pushSrc.includes('adminAuth.verifyIdToken') && pushSrc.includes('sanitizeRelativeUrl'));

    const searchSrc = readSrc('src/app/api/posts/search/route.ts');
    assert(searchSrc.includes('adminAuth.verifyIdToken') && searchSrc.includes('checkRateLimit'));

    const nearbySrc = readSrc('src/ai/flows/search-nearby-posts.ts');
    assert(nearbySrc.includes('data.isHidden') && nearbySrc.includes('data.groupId !== null'));

    const aiToolsSrc = readSrc('src/app/api/ai/tools/route.ts');
    assert(aiToolsSrc.includes("aiGuard.actorKey.startsWith('uid:')") && aiToolsSrc.includes('consumeDailyLonkiAiQuota'));

    const storyApiSrc = readSrc('src/app/api/generate-story/route.ts');
    assert(storyApiSrc.includes("aiGuard.actorKey.startsWith('uid:')") && !storyApiSrc.includes('const { userId, prompt'));

    const locSrc = readSrc('src/app/api/localization/route.ts');
    assert(locSrc.includes('jsonContent: englishTranslations') && locSrc.includes('checkRateLimit'));
  });

  await runTest('23. Social upgrades (DMs voice/reactions, Stories/Reels, Profile Badges, Live Q&A/bursts) & rules gates hold', async () => {
    const resolved = profileBadges.resolveProfileBadges(
      {
        isVerified: true,
        proStatus: 'active',
        verifiedReferralCount: 10,
        currentStreak: 7,
        badges: ['Top Creator'],
      },
      10
    );
    const byId = Object.fromEntries(resolved.map((b) => [b.id, b]));
    assert.strictEqual(byId.verified.earned, true);
    assert.strictEqual(byId.pro.earned, true);
    assert.strictEqual(byId.top_creator.earned, true);
    assert.strictEqual(byId.ambassador.earned, true);
    assert.strictEqual(byId.ambassador.label, 'Ambassador');
    assert.strictEqual(byId.streak_master.earned, true);
    assert.strictEqual(byId.active_creator.earned, true);
    assert.strictEqual(byId.active_creator.label, 'Storyteller');
    assert.strictEqual(byId.whale.earned, false);

    const freeResolved = profileBadges.resolveProfileBadges({ verifiedReferralCount: 0 }, 0);
    const freeById = Object.fromEntries(freeResolved.map((b) => [b.id, b]));
    assert.strictEqual(freeById.verified.earned, false);
    assert.strictEqual(freeById.pro.earned, false);
    assert.strictEqual(freeById.ambassador.earned, false);

    const storageRules = readSrc('storage.rules');
    assert(
      storageRules.includes('function isConversationParticipant(conversationId)') &&
        storageRules.includes('match /audio_messages/{conversationId}/{fileName}') &&
        storageRules.includes('match /chat_images/{conversationId}/{fileName}') &&
        storageRules.includes('match /stories/{userId}/{fileName}') &&
        storageRules.includes('match /comment_audio/{postId}/{userId}/{fileName}')
    );

    const firestoreRules = readSrc('firestore.rules');
    assert(
      firestoreRules.includes("affectedKeys().hasOnly(['reactions'])") &&
        firestoreRules.includes('match /views/{viewerUid}') &&
        firestoreRules.includes('match /reactions/{reactorUid}') &&
        firestoreRules.includes('match /burst_reactions/{reactionId}') &&
        firestoreRules.includes('match /questions/{questionId}')
    );

    const voiceSrc = readSrc('src/components/social/voice-note-player.tsx');
    assert(voiceSrc.includes('export function VoiceNotePlayer') && voiceSrc.includes('playbackRate'));

    const videosSrc = readSrc('src/components/social/videos-view.tsx');
    assert(videosSrc.includes('buildCanonicalShareUrl') && videosSrc.includes('groupId'));

    const liveOverlaysSrc = readSrc('src/components/social/live-interactive-overlays.tsx');
    assert(
      liveOverlaysSrc.includes('export function LiveQaOverlay') &&
        liveOverlaysSrc.includes('burst_reactions') &&
        liveOverlaysSrc.includes('questions')
    );
  });

  await runTest('24. Lonkind Vibes Bot (@lonkindvibes), quota caps & human-first For You diversity ranking hold', async () => {
    const now = Date.now();
    const mixedFeed = [
      { id: 'n1', author: { uid: 'system-news-reporter', handle: 'lonkindnews' }, isAutomated: true, attribution: { publisher: 'TechWire' }, reactions: { like: 15 }, timestamp: now - 1000 },
      { id: 'n2', author: { uid: 'system-news-reporter', handle: 'lonkindnews' }, isAutomated: true, attribution: { publisher: 'Gadgets' }, reactions: { like: 12 }, timestamp: now - 2000 },
      { id: 'n3', author: { uid: 'system-news-reporter', handle: 'lonkindnews' }, isAutomated: true, attribution: { publisher: 'Finance' }, reactions: { like: 20 }, timestamp: now - 3000 },
      { id: 'n4', author: { uid: 'system-news-reporter', handle: 'lonkindnews' }, isAutomated: true, attribution: { publisher: 'Daily' }, reactions: { like: 9 }, timestamp: now - 4000 },
      { id: 'v1', author: { uid: 'system-vibes-bot', handle: 'lonkindvibes' }, isAutomated: true, botKind: 'vibes', poll: { question: 'Ideal weekend?' }, reactions: { like: 6 }, timestamp: now - 5000 },
      { id: 'h1', author: { uid: 'u1', handle: 'amoma' }, reactions: { love: 4 }, comments: 2, videoUrl: 'https://cdn.example.com/v.mp4', timestamp: now - 6000 },
      { id: 'h2', author: { uid: 'u2', handle: 'creator2' }, reactions: { like: 2 }, imageUrl: 'https://cdn.example.com/p.jpg', timestamp: now - 7000 },
      { id: 'h3', author: { uid: 'u3', handle: 'creator3' }, reactions: { like: 1 }, timestamp: now - 8000 },
      { id: 'h4', author: { uid: 'u4', handle: 'creator4' }, reactions: { like: 3 }, timestamp: now - 9000 },
      { id: 'h5', author: { uid: 'u5', handle: 'creator5' }, reactions: { like: 1 }, timestamp: now - 10000 },
    ];

    const ranked = feedRanking.rankAndDiversifyForYouFeed(mixedFeed, {
      maxNewsPosts: 2,
      maxAutomatedPosts: 3,
      nowMs: now,
    });

    assert.strictEqual(feedRanking.isAutomatedBotPost(ranked[0]), false, 'Slot 0 must be a human creator');
    const newsCount = ranked.filter((p) => feedRanking.isNewsBotPost(p)).length;
    assert(newsCount <= 2, `Expected max 2 news posts, got ${newsCount}`);
    const totalAutoCount = ranked.filter((p) => feedRanking.isAutomatedBotPost(p)).length;
    assert(totalAutoCount <= 3, `Expected max 3 automated posts, got ${totalAutoCount}`);

    for (let i = 1; i < ranked.length; i++) {
      assert(
        !(feedRanking.isAutomatedBotPost(ranked[i]) && feedRanking.isAutomatedBotPost(ranked[i - 1])),
        `Automated posts should never appear back-to-back (slots ${i - 1} & ${i})`
      );
    }

    const dayKey = vibesBotPolicy.getUtcDateKey(now);
    const blockedCap = vibesBotPolicy.evaluateVibesBotQuota(
      { dailyDate: dayKey, postsToday: 4, maxDailyPosts: 4, cooldownMinutes: 120, lastPostedAtMs: now - 180 * 60 * 1000 },
      { nowMs: now }
    );
    assert.strictEqual(blockedCap.allowed, false);

    const blockedCooldown = vibesBotPolicy.evaluateVibesBotQuota(
      { dailyDate: dayKey, postsToday: 1, maxDailyPosts: 4, cooldownMinutes: 120, lastPostedAtMs: now - 10 * 60 * 1000 },
      { nowMs: now }
    );
    assert.strictEqual(blockedCooldown.allowed, false);

    const nextDayReset = vibesBotPolicy.evaluateVibesBotQuota(
      { dailyDate: '2020-01-01', postsToday: 4, maxDailyPosts: 4, cooldownMinutes: 120, lastPostedAtMs: now - 200 * 60 * 1000 },
      { nowMs: now }
    );
    assert.strictEqual(nextDayReset.allowed, true);
    assert.strictEqual(nextDayReset.postsToday, 0);

    const forcedAdmin = vibesBotPolicy.evaluateVibesBotQuota(
      { dailyDate: dayKey, postsToday: 4, maxDailyPosts: 4, cooldownMinutes: 120, lastPostedAtMs: now - 1000 },
      { force: true, nowMs: now }
    );
    assert.strictEqual(forcedAdmin.allowed, true);

    const vibesRouteSrc = readSrc('src/app/api/vibes-bot/route.ts');
    assert(
      vibesRouteSrc.includes('verifySuperAdminRequest') &&
        vibesRouteSrc.includes('verifyWebhookSignatureTimingSafe') &&
        vibesRouteSrc.includes('checkRateLimit') &&
        vibesRouteSrc.includes("authResult.trigger === 'admin' && body?.force === true")
    );

    const vibesPolicySrc = readSrc('src/lib/vibes-bot-policy.ts');
    const vibesFlowSrc = readSrc('src/ai/flows/vibes-content-bot.ts');
    assert(
      vibesPolicySrc.includes('system-vibes-bot') &&
        vibesPolicySrc.includes('lonkindvibes') &&
        vibesFlowSrc.includes('VIBES_BOT_IDENTITY') &&
        !vibesFlowSrc.includes('SERPER_API_KEY ||'),
      'Vibes policy and flow identity/key hygiene check failed'
    );
  });

  await runTest('25. HomeFeed & Explore cold-start Reel/media diversity, seen/dismissed filtering & workspace rule hold', async () => {
    const now = Date.now();
    const coldProfile = recommendationEngine.createDefaultInterestProfile('u_new');
    assert.strictEqual(recommendationEngine.isColdStartProfile(coldProfile), true);

    const coldCandidates = [
      { id: 'txt1', author: { uid: 'c1', handle: 'c1' }, content: 'gm everyone', reactions: { like: 2 }, timestamp: now - 1000 },
      { id: 'txt2', author: { uid: 'c2', handle: 'c2' }, content: 'hello world', reactions: { like: 2 }, timestamp: now - 2000 },
      { id: 'vid1', author: { uid: 'c3', handle: 'c3' }, content: 'Afrobeats dance challenge clip #music', videoUrl: 'https://cdn.example.com/reel1.mp4', reactions: { love: 4 }, comments: 2, timestamp: now - 3000 },
      { id: 'poll1', author: { uid: 'c4', handle: 'c4' }, content: 'Weekend vibes poll?', poll: { question: 'Outside or chill?' }, reactions: { like: 3 }, timestamp: now - 4000 },
      { id: 'dismissed1', author: { uid: 'c5', handle: 'c5' }, content: 'Not wanted post', reactions: { love: 50 }, timestamp: now - 500 },
    ];

    const profileWithDismiss = { ...coldProfile, dismissedPostIds: ['dismissed1'] };
    const coldRanked = feedRanking.rankAndDiversifyForYouFeed(coldCandidates, {
      userProfile: profileWithDismiss,
      nowMs: now,
    });
    assert(!coldRanked.some((p) => p.id === 'dismissed1'), 'Dismissed post must be excluded from For You');
    assert.strictEqual(coldRanked[0].id, 'vid1', 'Cold-start For You must surface engaging video Reel first');

    const warmProfile = {
      ...recommendationEngine.createDefaultInterestProfile('u_warm'),
      topicScores: { music: 12 },
      seenPostIds: ['seen_music'],
      skippedVideoIds: ['skipped_vid'],
      followingUids: ['fav_creator'],
    };
    assert.strictEqual(recommendationEngine.isColdStartProfile(warmProfile), false);

    const warmRanked = feedRanking.rankAndDiversifyForYouFeed(
      [
        { id: 'seen_music', author: { uid: 'c1', handle: 'c1' }, content: 'Music beat #music', reactions: { like: 1 }, timestamp: now - 1000 },
        { id: 'skipped_vid', author: { uid: 'c2', handle: 'c2' }, content: 'Video #music', videoUrl: 'https://cdn.example.com/skip.mp4', reactions: { like: 1 }, timestamp: now - 1000 },
        { id: 'fresh_music', author: { uid: 'fav_creator', handle: 'fav' }, content: 'New studio session #afrobeats #music', imageUrl: 'https://cdn.example.com/img.jpg', reactions: { love: 3 }, comments: 2, timestamp: now - 2000 },
      ],
      { userProfile: warmProfile, nowMs: now }
    );
    assert.strictEqual(warmRanked[0].id, 'fresh_music', 'Unseen followed interest post must beat seen/skipped items');

    const exploreColdRanked = recommendationEngine.rankAndDiversifyPosts(coldCandidates, coldProfile, { limit: 4 });
    assert.strictEqual(exploreColdRanked[0].id, 'vid1', 'Explore cold-start must elevate video Reel');

    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    assert(
      homeFeedSrc.includes('handleNotInterested') &&
        homeFeedSrc.includes('recommendationTracker') &&
        homeFeedSrc.includes('.getProfile(') &&
        homeFeedSrc.includes('limit(20)'),
      'HomeFeed personalization and candidate pool check failed'
    );

    const ruleSrc = readSrc('.agents/rules/lonkind-project-standards.md');
    assert(
      ruleSrc.includes('IS_WEBPACK_TEST') &&
        ruleSrc.includes('Do NOT place four-point sparkles')
    );
  });

  await runTest('26. Samsung Store / multi-store Seller Help URLs (/contact, /help, /support) & account deletion coverage hold', async () => {
    const helpSrc = readSrc('src/app/help/page.tsx');
    const supportSrc = readSrc('src/app/support/page.tsx');
    const contactSrc = readSrc('src/app/contact/page.tsx');
    const clientSrc = readSrc('src/components/social/public-contact-client.tsx');

    assert(helpSrc.includes("@/app/contact/page") && supportSrc.includes("@/app/contact/page"));
    assert(contactSrc.includes('com.lonkind.app') && contactSrc.includes('Account Deletion'));
    assert(
      clientSrc.includes('com.lonkind.app') &&
        clientSrc.includes('delete my Lonkind account') &&
        clientSrc.includes('value="android_app"') &&
        clientSrc.includes('support@lonkind.com')
    );
  });

  await runTest('27. Phone Sign-In check, Lean HomeFeed, Portal CallView, Sticky DM header, Adult vs Kids separation & Google SEO hold', async () => {
    const kidPost = { id: 'p_kid', author: { uid: 'u1' }, content: 'Weekend football highlight & music vibes ⚽🎧' };
    const adultVipPost = { id: 'p_vip', author: { uid: 'u2' }, content: 'Exclusive backstage VIP club', isVipOnly: true, unlockCoins: 100 };
    const adultKeywordPost = { id: 'p_18', author: { uid: 'u3' }, content: 'Adults only afterparty tonight #18plus' };
    const authorOwnAdult = { id: 'p_own', author: { uid: 'minor_uid' }, content: 'My own tagged post #nsfw', isAdultOnly: true };

    assert.strictEqual(contentSafetyTier.classifyPostAudienceRating(kidPost), 'general');
    assert.strictEqual(contentSafetyTier.classifyPostAudienceRating(adultVipPost), 'mature_18');
    assert.strictEqual(contentSafetyTier.classifyPostAudienceRating(adultKeywordPost), 'mature_18');

    const minorVisible = contentSafetyTier.filterPostsForAudience(
      [kidPost, adultVipPost, adultKeywordPost, authorOwnAdult],
      { viewerUid: 'minor_uid', isAdult: false, age: 15, safeModeEnabled: false }
    );
    assert.deepStrictEqual(minorVisible.map((p) => p.id), ['p_kid', 'p_own']);

    const safeModeFeed = feedRanking.rankAndDiversifyForYouFeed(
      [
        { ...kidPost, timestamp: Date.now() },
        { ...adultVipPost, timestamp: Date.now() },
        { ...adultKeywordPost, timestamp: Date.now() },
      ],
      { audienceAccess: { viewerUid: 'adult_uid', isAdult: true, age: 25, safeModeEnabled: true } }
    );
    assert.deepStrictEqual(safeModeFeed.map((p) => p.id), ['p_kid']);

    const sendOtpSrc = readSrc('src/app/api/sendchamp/send-otp/route.ts');
    const signInSrc = readSrc('src/components/social/sign-in-form.tsx');
    assert(sendOtpSrc.includes("ACCOUNT_NOT_FOUND") && signInSrc.includes('phoneNoAccount') && signInSrc.includes('onShowSignUp'));

    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    const profileViewSrc = readSrc('src/components/social/profile-view.tsx');
    assert(!homeFeedSrc.includes('<DailyStreakWidget') && !homeFeedSrc.includes('<InviteFriendsCard'));
    assert(profileViewSrc.includes('<DailyStreakWidget') && profileViewSrc.includes('<InviteFriendsCard'));

    const callViewSrc = readSrc('src/components/social/call-view.tsx');
    const messagingSrc = readSrc('src/components/social/messaging-view.tsx');
    assert(callViewSrc.includes('createPortal(') && callViewSrc.includes('w-screen h-[100dvh]'));
    assert(messagingSrc.includes('messagesContainerRef') && messagingSrc.includes('shrink-0 z-10'));

    const robotsSrc = readSrc('src/app/robots.ts');
    const sitemapSrc = readSrc('src/app/sitemap.ts');
    const layoutSrc = readSrc('src/app/layout.tsx');
    assert(
      robotsSrc.includes("'/admin'") &&
        robotsSrc.includes("'/settings'") &&
        sitemapSrc.includes('fetchPublicCreatorsDirectory')
    );
    assert(layoutSrc.includes('application/ld+json') && layoutSrc.includes('com.lonkind.app'));
  });

  await runTest('28. Indexable niche SEO routes, Lonkind brand disambiguation, safe public post filter & @mow all-users broadcast hold', async () => {
    const publicSeo = loadTsModule('src/lib/public-discovery-seo.ts', {
      '@/lib/firebase-admin': { adminDb: null },
      '@/lib/public-profile': publicProfile,
      '@/lib/content-safety-tier': contentSafetyTier,
    });

    const safePopular = publicSeo.isPopularPublicPostEligible({
      content: 'Going live at 8pm with musical acoustic session & Q&A!',
      visibility: 'public',
      likesCount: 18,
      commentsCount: 4,
    });
    assert.strictEqual(safePopular.eligible, true);
    assert(safePopular.engagementScore >= 26);

    assert.strictEqual(
      publicSeo.isPopularPublicPostEligible({
        content: 'Exclusive VIP member-only drop tonight',
        isVipOnly: true,
        unlockCoins: 100,
        likesCount: 50,
      }).eligible,
      false,
      'VIP posts must never be indexed publicly'
    );
    assert.strictEqual(
      publicSeo.isPopularPublicPostEligible({
        content: 'Adults only #18plus party recap',
        likesCount: 80,
      }).eligible,
      false,
      'Mature 18+ posts must never be indexed publicly'
    );
    assert.strictEqual(
      publicSeo.isPopularPublicPostEligible({
        content: 'Friends-only personal note',
        visibility: 'friends',
        likesCount: 25,
      }).eligible,
      false
    );

    const homePageSrc = readSrc('src/app/page.tsx');
    const socialHomeSrc = readSrc('src/components/social/social-home-page.tsx');
    const layoutSrc = readSrc('src/app/layout.tsx');
    assert(
      homePageSrc.includes('Lonkind — Live Creators') &&
        socialHomeSrc.includes('<h1') &&
        socialHomeSrc.includes('Lonkind — Live Creators'),
      'Homepage <title> and <h1> must explicitly highlight Lonkind brand + core live/creator hook'
    );
    assert(
      layoutSrc.includes("'@type': 'Organization'") &&
        layoutSrc.includes("'@type': 'WebSite'") &&
        layoutSrc.includes('SearchAction'),
      'Root <head> must expose Organization + WebSite JSON-LD structured data'
    );

    for (const relPath of [
      'src/app/creators/page.tsx',
      'src/app/live/page.tsx',
      'src/app/communities/page.tsx',
      'src/app/communities/[groupId]/page.tsx',
      'src/app/ai/page.tsx',
      'src/app/posts/page.tsx',
      'src/app/posts/[postId]/page.tsx',
    ]) {
      const src = readSrc(relPath);
      assert(src.includes('<h1') && src.includes('Lonkind'), `${relPath} must render a semantic Lonkind <h1>`);
    }

    const robotsSrc = readSrc('src/app/robots.ts');
    const sitemapSrc = readSrc('src/app/sitemap.ts');
    const proxySrc = readSrc('src/proxy.ts');
    const privacyRedirectSrc = readSrc('src/app/privacy-policy/page.tsx');
    assert.strictEqual(
      fs.existsSync(path.join(repoRoot, 'public/sitemap.xml')),
      false,
      'Static public/sitemap.xml must stay removed so dynamic src/app/sitemap.ts serves live'
    );
    assert.strictEqual(
      fs.existsSync(path.join(repoRoot, 'public/robots.txt')),
      false,
      'Static public/robots.txt must stay removed so dynamic src/app/robots.ts serves live'
    );
    assert(
      robotsSrc.includes("'/privacy'") &&
        !robotsSrc.includes("'/privacy-policy'") &&
        privacyRedirectSrc.includes("permanentRedirect('/privacy')") &&
        proxySrc.includes("targetUrl.pathname = '/privacy'"),
      '/privacy must be the single canonical Privacy Policy URL with /privacy-policy redirecting to it'
    );
    for (const slug of [
      '/creators',
      '/live',
      '/communities',
      '/ai',
      '/posts',
      '/download',
      '/help',
      '/support',
      '/marketplace',
      '/rules',
      '/privacy',
      '/terms',
      '/refund-policy',
      '/contact',
    ]) {
      assert(robotsSrc.includes(`'${slug}'`), `robots.ts must allow ${slug}`);
      assert(sitemapSrc.includes(slug), `sitemap.ts must include ${slug}`);
    }
    assert(
      sitemapSrc.includes('priority: 0.3') && !sitemapSrc.includes('2026-11-28'),
      'Legal pages must use lower sitemap priority (0.3) and dynamic dates (no hardcoded 2026-11-28)'
    );

    const communityPageSrc = readSrc('src/app/communities/[groupId]/page.tsx');
    const postPageSrc = readSrc('src/app/posts/[postId]/page.tsx');
    assert(
      communityPageSrc.includes("'@type': 'DiscussionForumPosting'") &&
        communityPageSrc.includes('text: forumText') &&
        communityPageSrc.includes('image: forumImage') &&
        communityPageSrc.includes('datePublished: publishedIso') &&
        communityPageSrc.includes('author:') &&
        postPageSrc.includes('text: postText'),
      'DiscussionForumPosting and SocialMediaPosting JSON-LD must specify required text, image, author, and datePublished fields for Google Search Console'
    );

    const broadcastApiSrc = readSrc('src/app/api/admin/broadcast-message/route.ts');
    assert(
      broadcastApiSrc.includes('verifySuperAdminRequest') &&
        broadcastApiSrc.includes('checkRateLimit') &&
        broadcastApiSrc.includes('writeSecurityAuditLog') &&
        broadcastApiSrc.includes("type: 'admin_broadcast'") &&
        broadcastApiSrc.includes('isBroadcast: true'),
      'Broadcast API must enforce super_admin auth, rate limit, audit log, notification, and DM delivery'
    );

    const adminDashSrc = readSrc('src/components/social/admin-dashboard-view.tsx');
    const socialDashSrc = readSrc('src/components/social/social-dashboard.tsx');
    assert(
      adminDashSrc.includes('AdminBroadcastPanel') &&
        socialDashSrc.includes("admin_broadcast"),
      'Admin dashboard & user notification feed must wire Founder Broadcast cleanly'
    );
  });

  await runTest('29. PostCard single-click Like + hold-for-reactions tray & full-viewport Messages scroll lock hold', async () => {
    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    assert(
      postCardSrc.includes('handleLikeClick') &&
        postCardSrc.includes("userReaction || 'like'") &&
        postCardSrc.includes('handleLikePointerDown') &&
        postCardSrc.includes('isReactionTrayOpen') &&
        postCardSrc.includes('touch-manipulation'),
      'PostCard must immediately toggle Like on tap and open reactions tray only on hold'
    );

    const messagingSrc = readSrc('src/components/social/messaging-view.tsx');
    const socialDashSrc = readSrc('src/components/social/social-dashboard.tsx');
    assert(
      messagingSrc.includes('overscroll-y-contain') &&
        messagingSrc.includes('rounded-none border-0 md:rounded-2xl md:border') &&
        socialDashSrc.includes('h-[100dvh] overflow-hidden'),
      'Messages workspace must lock outer viewport without scrolling 4-corner frame'
    );
  });

  await runTest('30. CallView permission overlay layering, incomingCalls listener ordering, profile room parity & ICE handshake hold', async () => {
    const permDialogSrc = readSrc('src/components/lonkind-permission-dialog.tsx');
    const dialogUiSrc = readSrc('src/components/ui/dialog.tsx');
    assert(
      dialogUiSrc.includes('overlayClassName') &&
        permDialogSrc.includes('z-[10050]') &&
        permDialogSrc.includes('z-[10040]'),
      'Permission dialog must render above full-screen z-[9999] CallView portal'
    );

    const callButtonSrc = readSrc('src/components/social/CallButton.tsx');
    const callSetIdx = callButtonSrc.indexOf('await setDoc(incomingCallRef');
    const activeSessionIdx = callButtonSrc.indexOf('setActiveSession({');
    assert(
      callSetIdx > -1 && activeSessionIdx > callSetIdx,
      'CallButton must write incomingCalls doc before mounting CallView listener'
    );

    const profileClientSrc = readSrc('src/app/profile/[handle]/profile-page-client.tsx');
    assert(
      profileClientSrc.includes('isInitiator={true}') &&
        profileClientSrc.includes('callDocPath=') &&
        !profileClientSrc.includes("sort().join('_')"),
      'Profile calls must use shared session roomId, isInitiator={true}, and callDocPath'
    );

    const callViewSrc = readSrc('src/components/social/call-view.tsx');
    assert(
      callViewSrc.includes('signalQueue') &&
        callViewSrc.includes('triggerCallerIceRestart') &&
        callViewSrc.includes('attachCallDocListener') &&
        callViewSrc.includes('needsAudioUnlock'),
      'CallView must serialize signaling snapshots, retry incomingCalls listener, support ICE restart & audio unlock'
    );
  });

  await runTest('31. Feed freshness/pinned highlights, filler suppression, non-overlapping video header & mobile labels hold', async () => {
    const now = Date.now();
    assert.strictEqual(feedRanking.isLowQualityTestOrFillerPost({ id: 'q1', content: 'Hey wassup', reactions: {}, comments: 0 }), true);
    assert.strictEqual(feedRanking.isLowQualityTestOrFillerPost({ id: 'q2', content: 'HELLO comment salver', reactions: {}, comments: 0 }), true);
    assert.strictEqual(feedRanking.isLowQualityTestOrFillerPost({ id: 'q3', content: 'Who is the onwer of this app', reactions: {}, comments: 0 }), true);
    assert.strictEqual(
      feedRanking.isLowQualityTestOrFillerPost({
        id: 'pinned_1',
        content: 'Welcome to Lonkind Live!',
        isPinned: true,
        reactions: {},
        comments: 0,
      }),
      false
    );

    const ranked = feedRanking.rankAndDiversifyForYouFeed(
      [
        { id: 'old_test', author: { uid: 'u1' }, content: 'Hey wassup', reactions: {}, comments: 0, timestamp: now - 200 * 86400 * 1000 },
        { id: 'stale_post', author: { uid: 'u2' }, content: 'Older post from many months back with medium text length here', reactions: { like: 3 }, comments: 1, timestamp: now - 180 * 86400 * 1000 },
        { id: 'fresh_post', author: { uid: 'u3' }, content: 'Fresh afternoon live music hangout starting soon!', reactions: { like: 1 }, comments: 0, timestamp: now - 3600 * 1000 },
        { id: 'pinned_post', author: { uid: 'mow' }, content: 'Welcome to Lonkind — pinned community highlight!', isPinned: true, reactions: { like: 1 }, comments: 0, timestamp: now - 10 * 86400 * 1000 },
      ],
      { nowMs: now }
    );
    assert(!ranked.some((p) => p.id === 'old_test'), 'Low-quality test filler must be suppressed when fresh posts exist');
    assert.strictEqual(ranked[0].id, 'pinned_post', 'Pinned post must anchor at top of For You');
    assert.strictEqual(ranked[1].id, 'fresh_post', 'Fresh post must rank ahead of 6-month stale post');

    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    assert(
      homeFeedSrc.includes('rawForYouPosts') &&
        homeFeedSrc.includes('pinnedPosts') &&
        homeFeedSrc.includes('timeoutPromise') &&
        !homeFeedSrc.includes('{isLoadingMore && <FeedCardSkeleton'),
      'HomeFeed must decouple snapshot listener, load pinned posts, bound pagination, and avoid bottom skeleton stalls'
    );

    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    assert(
      postCardSrc.includes('tabular-nums') &&
        postCardSrc.includes('Pin to Top of Feed') &&
        postCardSrc.includes('relative z-0 isolate bg-slate-950 overflow-hidden'),
      'PostCard must show counts, support admin Pin toggle, and isolate video stacking'
    );

    const dashSrc = readSrc('src/components/social/social-dashboard.tsx');
    assert(
      dashSrc.includes('z-[70] isolate') &&
        dashSrc.includes('placeholder="Search Lonkind"') &&
        dashSrc.includes('label="Market"') &&
        dashSrc.includes('whitespace-nowrap'),
      'Dashboard must use opaque z-[70] header, concise search placeholder, and non-truncated mobile nav labels'
    );
  });

  await runTest('32. Parallel post upload speedup & click-video-to-enlarge theater viewer hold', async () => {
    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    const preCheckSrc = readSrc('src/lib/pre-publish-moderation-client.ts');
    const compressionSrc = readSrc('src/lib/image-compression.ts');

    assert(
      homeFeedSrc.includes('safetyPromise') &&
        homeFeedSrc.includes('geoPromise') &&
        homeFeedSrc.includes('mediaUploadPromise') &&
        homeFeedSrc.includes('timeout: 1500'),
      'HomeFeed handleCreatePost must run safety check, fast cached geolocation, and media upload in parallel'
    );
    assert(preCheckSrc.includes('3500') && preCheckSrc.includes('AbortController'), 'Pre-publish safety check must bound slow responses with 3.5s AbortController');
    assert(compressionSrc.includes('createObjectURL') && compressionSrc.includes('350 * 1024'), 'compressImage must use fast objectURL & skip small photos');

    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    assert(
      postCardSrc.includes('openExpandedVideo') &&
        postCardSrc.includes('isVideoExpanded') &&
        postCardSrc.includes('bottom-12') &&
        postCardSrc.includes('createPortal('),
      'PostCard must let users tap anywhere above controls on a feed video to open the full theater viewer'
    );
  });

  await runTest('33. Dedicated Marketplace UI & consolidation of Pro + Creator VIP into Settings hold', async () => {
    const marketPageSrc = readSrc('src/app/marketplace/page.tsx');
    assert(
      marketPageSrc.includes('<HybridMarketplaceView />') &&
        !marketPageSrc.includes('<CreatorMonetizationHub') &&
        !marketPageSrc.includes('Lonkind Pro Membership') &&
        marketPageSrc.includes('whitespace-nowrap">Market<'),
      '/marketplace must show dedicated Marketplace UI without Lonkind Pro or Creator VIP tab clutter'
    );

    const creatorVipPageSrc = readSrc('src/app/settings/creator-vip/page.tsx');
    const settingsPageSrc = readSrc('src/app/settings/page.tsx');
    const settingsLayoutSrc = readSrc('src/app/settings/layout.tsx');
    assert(
      creatorVipPageSrc.includes('<CreatorVipClubsView />') &&
        settingsPageSrc.includes("href: '/settings/creator-vip'") &&
        settingsPageSrc.includes("href: '/settings/pro'") &&
        settingsLayoutSrc.includes("'/settings/creator-vip'"),
      'Creator VIP Clubs and Lonkind Pro must be consolidated cleanly inside Settings'
    );

    const hybridMarketSrc = readSrc('src/components/social/hybrid-marketplace-view.tsx');
    assert(
      hybridMarketSrc.includes('grid-cols-1 sm:grid-cols-3') &&
        hybridMarketSrc.includes('Launch the First Digital Product') &&
        hybridMarketSrc.includes('Sign In to Lonkind'),
      'HybridMarketplaceView must stack cleanly on mobile, tailor empty states, and offer Sign In action'
    );
  });

  await runTest('34. Empty signup avatars, L->Profile header, Vibes Bot picture/schedule, and Lonki AI audio/vision/reliability hold', async () => {
    const signupSrc = readSrc('src/components/social/sign-up-form.tsx');
    const phoneOtpVerifySrc = readSrc('src/app/api/sendchamp/verify-otp/route.ts');
    assert(!signupSrc.includes('dicebear.com/7.x/bottts'), 'Email signup must leave new user avatar empty instead of robot bottts');
    assert(!phoneOtpVerifySrc.includes('dicebear.com/7.x/bottts'), 'Phone OTP signup must leave new user avatar empty instead of robot bottts');

    const dashSrc = readSrc('src/components/social/social-dashboard.tsx');
    assert(
      dashSrc.includes("aria-label=\"Lonkind — Open your Profile\"") &&
        dashSrc.includes("changeView('profile')"),
      'Top-left Lonkind brand button next to search bar must route directly to Profile'
    );

    const adminDashSrc = readSrc('src/components/social/admin-dashboard-view.tsx');
    const botViewSrc = readSrc('src/components/social/auto-news-bot-view.tsx');
    const fnIndexSrc = readSrc('functions/src/index.ts');
    assert(adminDashSrc.includes('Bots &amp; AI'), 'Admin dashboard must clearly label Bots & AI tab');
    assert(botViewSrc.includes('Post Picture') && botViewSrc.includes('Lonkind Vibes (@lonkindvibes)'), 'Bots Hub must expose Vibes Bot and quick Post Picture trigger');
    assert(fnIndexSrc.includes('scheduledVibesContentBot') && fnIndexSrc.includes('schedule: "0 */4 * * *"'), 'Cloud Functions must schedule @lonkindvibes automatically every 4 hours');

    const aiViewSrc = readSrc('src/components/social/personal-ai-view.tsx');
    const aiChatsSrc = readSrc('src/lib/lonkind-ai-chats.ts');
    const aiVoiceSrc = readSrc('src/lib/lonkind-ai-voice.ts');
    const aiApiSrc = readSrc('src/app/api/personal-ai/route.ts');
    const ttsApiSrc = readSrc('src/app/api/personal-ai/tts/route.ts');
    const fnFlowsSrc = readSrc('functions/src/lonki/flows.ts');

    assert(aiViewSrc.includes('new MediaRecorder') && aiViewSrc.includes('msg.audioUrl'), 'Lonki AI must record real voice audio and render playable voice note players');
    assert(aiVoiceSrc.includes('synthesizeLonkiVoiceAudio') && aiVoiceSrc.includes("return raw === null ? true : raw === 'true'"), 'Lonki AI voice replies must default to ON and support synthesized audio playback');
    assert(aiChatsSrc.includes('fileToCompactDataUrl') && aiChatsSrc.includes('/api/personal-ai'), 'Lonki AI must support inline Vision photo fallback and /api/personal-ai route fallback');
    assert(aiApiSrc.includes('isAllowedInlineAudio') && aiApiSrc.includes("mode === 'generate_image'"), '/api/personal-ai must accept audio voice notes and image generation fallback');
    assert(ttsApiSrc.includes('gemini-3.8-flash-lite-tts'), 'Lonki TTS route must use gemini-3.8-flash-lite-tts');
    assert(!fnFlowsSrc.includes('BLOCK_LOW_AND_ABOVE') && fnFlowsSrc.includes('BLOCK_MEDIUM_AND_ABOVE'), 'Lonki AI Cloud Function flows must use BLOCK_MEDIUM_AND_ABOVE to prevent false connection errors');
  });

  await runTest('35. Readable DM messages, DM photo+video uploads, profile/search lookups, and PullToRefresh hold', async () => {
    const e2eeSrc = readSrc('src/lib/e2ee.ts');
    assert(!e2eeSrc.includes('return ciphertextHex;') && e2eeSrc.includes('Encrypted message'), 'decryptMessage must never leak raw hex ciphertext digits on missing device keys');

    const dmSrc = readSrc('src/components/social/messaging-view.tsx');
    const storageRulesSrc = readSrc('storage.rules');
    assert(
      dmSrc.includes('accept="image/*,video/*"') &&
        dmSrc.includes('compressImage') &&
        dmSrc.includes("'chat_videos'") &&
        dmSrc.includes("type: isVideo ? 'video' : 'image'"),
      'MessagingView must support compressed photos and up-to-30MB videos cleanly'
    );
    assert(storageRulesSrc.includes('match /chat_videos/{conversationId}/{fileName}') && storageRulesSrc.includes('isVideoUnder30MB(fileName)'), 'Storage rules must permit DM video uploads for conversation participants');

    const profileClientSrc = readSrc('src/app/profile/[handle]/profile-page-client.tsx');
    const exploreSearchSrc = readSrc('src/app/api/explore/search/route.ts');
    assert(profileClientSrc.includes('decodeURIComponent(handle') && profileClientSrc.includes("replace(/^@/, '')"), 'ProfilePageClient must normalize @handles and preserve SSR resolved accounts');
    assert(exploreSearchSrc.includes('titleCaseWords') && exploreSearchSrc.includes('fullName'), 'Account search backend must match lowercase, Title Case, and fullName queries');

    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    const ptrSrc = readSrc('src/components/ui/pull-to-refresh.tsx');
    assert(homeFeedSrc.includes('<PullToRefresh') && homeFeedSrc.includes('Refresh homepage feed'), 'HomeFeed must support PullToRefresh and manual feed refresh');
    assert(ptrSrc.includes('animate-spin') && !ptrSrc.includes('Refreshing...'), 'PullToRefresh component must render silent spinner cleanly without text labels');
  });

  await runTest('36. Solid VerifiedBadge checkmark tick, branded LonkindLoader, and Admin verify toggle hold', async () => {
    const badgeSrc = readSrc('src/components/ui/verified-badge.tsx');
    const loaderSrc = readSrc('src/components/ui/lonkind-loader.tsx');
    const profileSrc = readSrc('src/components/social/profile-view.tsx');
    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    const homePageSrc = readSrc('src/components/social/social-home-page.tsx');
    const adminUsersSrc = readSrc('src/components/social/admin-user-management.tsx');

    assert(badgeSrc.includes('M8.6 13.1L10.95 15.45L15.9 9.95') && badgeSrc.includes('isVerifiedAccount'), 'VerifiedBadge must render filled checkmark tick seal and support official handles');
    assert(profileSrc.includes('<VerifiedBadge') && postCardSrc.includes('<VerifiedBadge'), 'ProfileView and PostCard must display crisp VerifiedBadge ticks');
    assert(loaderSrc.includes('Loading Lonkind...') && homePageSrc.includes('<LonkindLoader'), 'SocialHomePage must render branded LonkindLoader on cold boot');
    assert(adminUsersSrc.includes("'verify'") && adminUsersSrc.includes("'unverify'") && adminUsersSrc.includes('Tick Verify'), 'AdminUserManagement must support toggling verified tick badges cleanly');
  });

  await runTest('37. Rotating HomeFeed refresh, DM inbox tap fix, Back navigation stack, Reels clearance, Media 3-dot Download+Share, Live Tools sheet, and Self-Likes hold', async () => {
    const feedRankingSrc = readSrc('src/lib/feed-ranking.ts');
    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    assert(
      feedRankingSrc.includes('refreshSeed?: number') &&
        feedRankingSrc.includes('computeRefreshRotationDelta') &&
        homeFeedSrc.includes('setRefreshSeed((s) => s + 1)'),
      'HomeFeed refresh must pass incrementing refreshSeed into rankAndDiversifyForYouFeed so feed posts rotate cleanly'
    );

    const dmSrc = readSrc('src/components/social/messaging-view.tsx');
    const convoListSection = dmSrc.slice(
      dmSrc.indexOf('function ConversationListItem'),
      dmSrc.indexOf('function ActiveChatHeader')
    );
    assert(
      convoListSection.length > 0 &&
        !convoListSection.includes('<Link href={`/profile/') &&
        dmSrc.includes('lonkind:dm-back-inbox') &&
        dmSrc.includes("document.body.dataset.dmThreadOpen"),
      'ConversationListItem must open DM thread instead of hijacking name tap to profile and support inbox Back transitions'
    );

    const dashboardSrc = readSrc('src/components/social/social-dashboard.tsx');
    assert(
      dashboardSrc.includes('viewHistoryRef') &&
        dashboardSrc.includes('popstate') &&
        dashboardSrc.includes('handleGoBack') &&
        dashboardSrc.includes("!['home', 'explore', 'groups', 'live'].includes(currentView)"),
      'SocialDashboard must track in-app/hardware Back stack via popstate and exclude live from isMobileFullscreenFeature header bar'
    );

    const videosViewSrc = readSrc('src/components/social/videos-view.tsx');
    assert(
      videosViewSrc.includes('bottom-24 sm:bottom-auto') &&
        videosViewSrc.includes('env(safe-area-inset-bottom)') &&
        videosViewSrc.includes('Download Video'),
      'VideosView must raise Likes/Comment/Share controls above phone navigation bars and include watermarked Download'
    );

    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    const mediaRouteSrc = readSrc('src/app/api/media/download/route.ts');
    const mediaHelperSrc = readSrc('src/lib/lonkind-media-download.ts');
    assert(
      postCardSrc.includes('downloadLonkindMediaWithWatermark') &&
        postCardSrc.includes('Photo options') &&
        postCardSrc.includes('Video options') &&
        postCardSrc.includes('Download Photo') &&
        postCardSrc.includes('Download Video') &&
        mediaRouteSrc.includes("parsed.protocol !== 'https:'") &&
        mediaHelperSrc.includes("const text = 'Lonkind'"),
      'Feed photo/video media must expose a 3-dot Download (with Lonkind watermark) + Share menu backed by /api/media/download'
    );

    const liveSrc = readSrc('src/components/social/live-stream-view.tsx');
    assert(
      liveSrc.includes('z-[9990]') &&
        liveSrc.includes('isLiveToolsSheetOpen') &&
        liveSrc.includes('Live Tools'),
      'LiveStreamView must render above overlays full-screen and consolidate secondary tools into Live Tools sheet'
    );

    const profileClientSrc = readSrc('src/app/profile/[handle]/profile-page-client.tsx');
    const settingsCtxSrc = readSrc('src/app/settings/settings-context.tsx');
    assert(
      !dashboardSrc.includes("Can't react to your own post") &&
        !profileClientSrc.includes("Can't react to your own post") &&
        !settingsCtxSrc.includes("Can't react to your own post"),
      'Users must be allowed to like and react to their own posts cleanly across feed, profile, and settings contexts'
    );

    const gradleSrc = readSrc('android/app/build.gradle');
    const downloadPageSrc = readSrc('src/app/download/page.tsx');
    const layoutSrc = readSrc('src/app/layout.tsx');
    const releaseScriptSrc = readSrc('scripts/build-android-release.ps1');
    assert(
      gradleSrc.includes('!*apk') &&
        gradleSrc.includes('!downloads') &&
        downloadPageSrc.includes('All Releases (Current &amp; Older Versions)') &&
        downloadPageSrc.includes('https://apkpure.com/lonkind/com.lonkind.app') &&
        layoutSrc.includes('https://apkpure.com/lonkind/com.lonkind.app') &&
        releaseScriptSrc.includes('Lonkind-v$versionName.apk'),
      'Versioned Android APK archive must exclude APKs from bundle assets, list releases on /download, and link APKPure in SEO schema'
    );
  });

  await runTest('38. Physical front/back camera flip releases active sensor before switching in Live & Calls', async () => {
    const flipSrc = readSrc('src/lib/camera-flip.ts');
    const liveSrc = readSrc('src/components/social/live-stream-view.tsx');
    const callSrc = readSrc('src/components/social/call-view.tsx');

    assert(
      flipSrc.includes('facingMode: { exact: nextFacing }') &&
        flipSrc.includes('enumerateDevices()') &&
        flipSrc.includes('replaceTrack(newTrack)'),
      'camera-flip helper must stop old video tracks first, enforce exact facingMode with deviceId fallback, and replace WebRTC sender tracks'
    );
    assert(
      liveSrc.includes('flipActiveCameraTrack') && callSrc.includes('flipActiveCameraTrack'),
      'Both LiveStreamView and CallView must use physical camera switching and only flip facingMode state after hardware switch succeeds'
    );
  });

  await runTest('39. Android APK MediaProjection Game Capture plugin, foreground service, and PreLiveStudio Gaming mode hold', async () => {
    const manifestSrc = readSrc('android/app/src/main/AndroidManifest.xml');
    const netCfgSrc = readSrc('android/app/src/main/res/xml/network_security_config.xml');
    const serviceSrc = readSrc('android/app/src/main/java/com/lonkind/app/GameCaptureService.java');
    const pluginSrc = readSrc('android/app/src/main/java/com/lonkind/app/LonkindGameCapturePlugin.java');
    const mainActivitySrc = readSrc('android/app/src/main/java/com/lonkind/app/MainActivity.java');
    const bridgeSrc = readSrc('src/lib/android-game-capture.ts');
    const preLiveSrc = readSrc('src/components/social/pre-live-studio.tsx');
    const liveSrc = readSrc('src/components/social/live-stream-view.tsx');

    assert(
      manifestSrc.includes('FOREGROUND_SERVICE_MEDIA_PROJECTION') &&
        manifestSrc.includes('android:name=".GameCaptureService"') &&
        manifestSrc.includes('network_security_config') &&
        netCfgSrc.includes('127.0.0.1'),
      'AndroidManifest and network_security_config must configure MediaProjection foreground service and localhost-only loopback WS'
    );
    assert(
      serviceSrc.includes('MediaProjection') &&
        serviceSrc.includes('AudioPlaybackCaptureConfiguration') &&
        pluginSrc.includes('@CapacitorPlugin(name = "LonkindGameCapture")') &&
        mainActivitySrc.includes('registerPlugin(LonkindGameCapturePlugin.class)'),
      'Android native Java plugin and foreground service must expose LonkindGameCapture with MediaProjection & game audio capture'
    );
    assert(
      bridgeSrc.includes('startGameLiveCaptureStream') &&
        preLiveSrc.includes("videoSourceMode === 'game_screen'") &&
        liveSrc.includes('startGameLiveCaptureStream'),
      'PreLiveStudio and LiveStreamView must support 1-tap Gaming screen capture over Android native bridge or browser getDisplayMedia'
    );
  });

  await runTest('40. Feed video first-frame preview, opaque players, native MediaSaver download, full-screen Live + instant exit, quiet refresh, and Support redirect hold', async () => {
    const mediaSaverJava = readSrc('android/app/src/main/java/com/lonkind/app/LonkindMediaSaverPlugin.java');
    const mediaDownloadSrc = readSrc('src/lib/lonkind-media-download.ts');
    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    const videosViewSrc = readSrc('src/components/social/videos-view.tsx');
    const liveSrc = readSrc('src/components/social/live-stream-view.tsx');
    const ptrSrc = readSrc('src/components/ui/pull-to-refresh.tsx');
    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    const settingsPageSrc = readSrc('src/app/settings/page.tsx');
    const controlsSrc = readSrc('src/app/api/admin/platform-controls/route.ts');

    assert(
      mediaSaverJava.includes('saveBase64Media') &&
        mediaSaverJava.includes('downloadFromUrl') &&
        mediaDownloadSrc.includes('LonkindMediaSaver'),
      'Downloads must route through native LonkindMediaSaver on Android APK and attachment/blob save on Web'
    );
    assert(
      postCardSrc.includes('#t=0.001') &&
        postCardSrc.includes('w-screen h-[100dvh] z-[9995] bg-black') &&
        videosViewSrc.includes('w-screen h-[100dvh] bg-black') &&
        videosViewSrc.includes('#t=0.001'),
      'Feed and Reels videos must decode frame 0 via #t=0.001 and play over solid opaque black backgrounds'
    );
    assert(
      liveSrc.includes('createPortal(liveStageElement, document.body)') &&
        liveSrc.includes('w-screen h-[100dvh] z-[9990] bg-black') &&
        !liveSrc.includes('Back to Feed ({endedCountdown}s)') &&
        liveSrc.includes("'s live has ended"),
      'LiveStreamView must render fullscreen via body portal and immediately exit viewers when host ends live'
    );
    assert(
      !ptrSrc.includes('Refreshing...') &&
        !ptrSrc.includes('Pull down to refresh') &&
        !homeFeedSrc.includes('Showing fresh posts on your feed.'),
      'PullToRefresh and HomeFeed refresh must show only spinner and complete silently without toast/text noise'
    );
    assert(
      settingsPageSrc.includes('account: true') &&
        settingsPageSrc.includes('legal: true') &&
        controlsSrc.includes("action === 'set_support_forward_email'"),
      'Settings groups must be open & structured by default and Admin must support dynamic Support forward email routing'
    );
  });

  await runTest('41. Promotions author.uid query, posts index, Messages Groups Search + underlined Create Group, and hardened groups/spaces rules hold', async () => {
    const promoSrc = readSrc('src/components/social/my-promotions-view.tsx');
    const indexesSrc = readSrc('firestore.indexes.json');
    const messagingSrc = readSrc('src/components/social/messaging-view.tsx');
    const rulesSrc = readSrc('firestore.rules');

    assert(
      !promoSrc.includes("where('authorId'") &&
        promoSrc.includes("where('author.uid', '==', currentUser.uid)") &&
        indexesSrc.includes('"fieldPath": "author.uid"'),
      'Promotions post picker must query author.uid + timestamp and have matching Firestore index'
    );
    assert(
      messagingSrc.includes('Search or create group') &&
        messagingSrc.includes('Do you search existing groups?') &&
        messagingSrc.includes('underline underline-offset-4') &&
        messagingSrc.includes('Create group'),
      'Messages header must expose a top Group icon opening Search existing groups dialog with underlined Create group trigger'
    );
    assert(
      rulesSrc.includes("hasOnly(['members', 'memberCount'])") &&
        rulesSrc.includes("hasOnly(['speakers', 'listeners', 'listenerCount', 'pendingSpeakers'])"),
      'Firestore rules must scope non-owner updates on groups and spaces strictly to membership/audience fields'
    );
  });

  await runTest('42. Post public view counter, time-series tracking, and author-only hours/weeks/months analytics dashboard are enforced', async () => {
    const analyticsHelperSrc = readSrc('src/lib/post-view-analytics.ts');
    const engagementSrc = readSrc('src/app/api/engagement/route.ts');
    const analyticsApiSrc = readSrc('src/app/api/posts/analytics/route.ts');
    const dialogSrc = readSrc('src/components/social/post-views-analytics-dialog.tsx');
    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    const videosSrc = readSrc('src/components/social/videos-view.tsx');
    const profileSrc = readSrc('src/components/social/profile-view.tsx');

    assert(
      analyticsHelperSrc.includes('last1h') &&
        analyticsHelperSrc.includes('last24h') &&
        analyticsHelperSrc.includes('last7d') &&
        analyticsHelperSrc.includes('last30d') &&
        analyticsHelperSrc.includes('last90d') &&
        analyticsHelperSrc.includes('allTime'),
      'post-view-analytics helper must aggregate past hours (1h/24h), weeks (7d), months (30d/90d), and all-time views'
    );
    assert(
      engagementSrc.includes("collection('analytics').doc('timeseries')") &&
        engagementSrc.includes('hourlyCounts') &&
        engagementSrc.includes('dailyCounts'),
      'POST /api/engagement view handler must persist hourlyCounts and dailyCounts time-series buckets'
    );
    assert(
      analyticsApiSrc.includes('verifyIdToken') &&
        analyticsApiSrc.includes('authorUid !== uid') &&
        analyticsApiSrc.includes('403') &&
        analyticsApiSrc.includes("where('author.uid', '==', uid)"),
      'GET /api/posts/analytics must authenticate callers and restrict single-post and overview stats strictly to the post author'
    );
    assert(
      dialogSrc.includes('Past Hours') &&
        dialogSrc.includes('Past Weeks') &&
        dialogSrc.includes('Past Months') &&
        postCardSrc.includes('formatCompactViews(optimisticViewsCount)') &&
        postCardSrc.includes('PostViewsAnalyticsDialog') &&
        videosSrc.includes('formatCompactViews(optimisticViews)') &&
        profileSrc.includes('Post Views'),
      'UI must display public view counts on posts/Reels and expose the Author Post Views Dashboard'
    );
  });

  await runTest('43. Onboarding stops sending Welcome DM messages and delivers Welcome Email instead', async () => {
    const welcomeRouteSrc = readSrc('src/app/api/onboarding/welcome-pack/route.ts');
    const templatesSrc = readSrc('src/lib/email-templates.ts');
    const emailServiceSrc = readSrc('src/lib/email-otp-service.ts');

    assert(
      !welcomeRouteSrc.includes("collection('conversations')") &&
        !welcomeRouteSrc.includes('welcome_msg_') &&
        !welcomeRouteSrc.includes("type: 'new_message'"),
      'Welcome pack route must not create DM conversations, welcome_msg_ records, or new_message notifications'
    );
    assert(
      welcomeRouteSrc.includes('sendWelcomeEmail') &&
        emailServiceSrc.includes('export async function sendWelcomeEmail') &&
        templatesSrc.includes('export function renderWelcomeEmail'),
      'Onboarding must dispatch branded Welcome Email via sendWelcomeEmail and renderWelcomeEmail'
    );
  });

  await runTest('44. Phone number is primary sign-up method with optional suggested email preserved and gated safely', async () => {
    const signUpSrc = readSrc('src/components/social/sign-up-form.tsx');
    const phoneVerifySrc = readSrc('src/app/api/sendchamp/verify-otp/route.ts');
    const signupPageSrc = readSrc('src/app/signup/page.tsx');
    const homePageSrc = readSrc('src/components/social/social-home-page.tsx');
    const emailGateSrc = readSrc('src/lib/email-verification-gate.ts');

    assert(
      signUpSrc.includes("useState<'email' | 'phone'>(\n    phoneLocked ? 'email' : 'phone'") &&
        signUpSrc.includes('signup-suggested-email-input') &&
        signUpSrc.includes('suggestedEmail'),
      'SignUpForm must default to phone when unlocked and provide an optional suggested email field'
    );
    assert(
      phoneVerifySrc.includes('validateLegitEmail') &&
        phoneVerifySrc.includes('suggestedEmail: validatedSuggestedEmail') &&
        phoneVerifySrc.includes("signupMethod: 'phone'"),
      'Phone OTP signup verification must validate and store optional suggested email without requiring it'
    );
    assert(
      signupPageSrc.includes('!hasVerifiedPhone') &&
        homePageSrc.includes('!hasVerifiedPhone') &&
        emailGateSrc.includes('userData?.phoneVerified === true'),
      'Phone-verified users who suggested an optional email must not be locked behind email OTP walls'
    );
  });

  await runTest('45. Social relationship buttons replace Add Friend/Friend Request with Follow while keeping Connect copy intact', async () => {
    const profileSrc = readSrc('src/components/social/profile-view.tsx');
    const friendsViewSrc = readSrc('src/components/social/friends-view.tsx');
    const suggestionSrc = readSrc('src/components/social/SuggestionCard.tsx');
    const requestCardSrc = readSrc('src/components/social/FriendRequestCard.tsx');
    const dashboardSrc = readSrc('src/components/social/social-dashboard.tsx');
    const layoutSrc = readSrc('src/app/layout.tsx');

    assert(
      !profileSrc.includes('Add Friend') &&
        !friendsViewSrc.includes('Add Friend') &&
        !suggestionSrc.includes('Add Friend') &&
        profileSrc.includes('Follow') &&
        friendsViewSrc.includes('Follow') &&
        suggestionSrc.includes('Follow'),
      'All Add Friend buttons must be updated to Follow'
    );
    assert(
      !dashboardSrc.includes('Friend Requests') &&
        !dashboardSrc.includes('Suggested Friends') &&
        dashboardSrc.includes('Follow Requests') &&
        dashboardSrc.includes('Suggested to Follow'),
      'Dashboard headings must use Follow terminology'
    );
    assert(
      friendsViewSrc.includes('Following & Connections') &&
        requestCardSrc.includes('wants to connect') &&
        layoutSrc.includes('Connect, Share, Chat & Go Live'),
      'Signature Lonkind Connect terminology must remain preserved'
    );
  });

  await runTest('46. Strict 1-unique-view-per-user (no author or repeat views), Gallery video downloads & top clickable notifications hold', async () => {
    const engagementSrc = readSrc('src/app/api/engagement/route.ts');
    const uniqueViewClientSrc = readSrc('src/lib/unique-post-view-client.ts');
    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    const videosSrc = readSrc('src/components/social/videos-view.tsx');
    const javaSaverSrc = readSrc('android/app/src/main/java/com/lonkind/app/LonkindMediaSaverPlugin.java');
    const commentSheetSrc = readSrc('src/components/social/comment-sheet.tsx');
    const dashboardSrc = readSrc('src/components/social/social-dashboard.tsx');
    const soundSrc = readSrc('src/lib/notification-sound.ts');

    assert(
      engagementSrc.includes("collection('unique_views').doc(actorUid)") &&
        engagementSrc.includes('viewerSnap.exists') &&
        engagementSrc.includes('skippedDuplicateView: true') &&
        engagementSrc.includes('skippedAuthorView: true') &&
        uniqueViewClientSrc.includes('lonkind_viewed_posts_v1_') &&
        postCardSrc.includes('submitUniquePostView') &&
        videosSrc.includes('submitUniquePostView'),
      'Each post must count strictly at most 1 view per unique non-author user across revisits and refreshes'
    );
    assert(
      javaSaverSrc.includes('MediaStore.Video.Media.EXTERNAL_CONTENT_URI') &&
        javaSaverSrc.includes('DIRECTORY_MOVIES + "/Lonkind"') &&
        javaSaverSrc.includes('savedToGallery'),
      'Native media saver plugin must write downloaded videos directly into Android Video Gallery (Movies/Lonkind)'
    );
    assert(
      soundSrc.includes('audio.volume = 1.0') &&
        soundSrc.includes('/sounds/notification.wav?v=2') &&
        dashboardSrc.includes('showTopPhoneBanner') &&
        dashboardSrc.includes('openNotificationTarget') &&
        dashboardSrc.includes('commentId: newCommentRef.id') &&
        commentSheetSrc.includes('highlightedCommentId') &&
        commentSheetSrc.includes('data-comment-id={comment.id}'),
      'Top-of-phone notification popup, loud updated chime, and click-to-exact-comment navigation must be wired'
    );
  });

  await runTest('47. Lonki AI voice chat uses 16kHz WAV + valid live Gemini audio endpoints, and Admin 2FA routes to active personal email with renewal support', async () => {
    const lonkiRouteSrc = readSrc('src/app/api/personal-ai/route.ts');
    const lonkiViewSrc = readSrc('src/components/social/personal-ai-view.tsx');
    const lonkiVoiceSrc = readSrc('src/lib/lonkind-ai-voice.ts');
    const admin2faSrc = readSrc('src/lib/admin-2fa.ts');
    const alertEmailSrc = readSrc('src/lib/admin-alert-email.ts');
    const controlsSrc = readSrc('src/app/api/admin/platform-controls/route.ts');

    assert(
      !lonkiRouteSrc.includes('gemini-helium') &&
        lonkiRouteSrc.includes('gemini-3.8-flash') &&
        lonkiRouteSrc.includes('callDirectAudioGenerateContent') &&
        lonkiVoiceSrc.includes('convertAudioBlobToWavDataUrl') &&
        lonkiViewSrc.includes('convertAudioBlobToWavDataUrl'),
      'Lonki AI voice chat must normalize recordings to WAV and use valid live Gemini endpoints with inlineData audio'
    );
    assert(
      admin2faSrc.includes('resolveAdminAlertRecipients') &&
        admin2faSrc.includes("'support@lonkind.com'") &&
        admin2faSrc.includes('isExpiredSupportMailbox') &&
        alertEmailSrc.includes('alsoDeliverToSupport') &&
        !alertEmailSrc.includes("new Set(['support@lonkind.com'])") &&
        controlsSrc.includes('alsoDeliverToSupport'),
      'Admin 2FA and Support alerts must route directly to renewed support@lonkind.com alongside active backup email'
    );
  });

  await runTest('48. Android Gaming Live keeps WebView, WakeLock, and frame-on-demand capture alive when minimized behind games', async () => {
    const mainActivitySrc = readSrc('android/app/src/main/java/com/lonkind/app/MainActivity.java');
    const gameServiceSrc = readSrc('android/app/src/main/java/com/lonkind/app/GameCaptureService.java');
    const gamePluginSrc = readSrc('android/app/src/main/java/com/lonkind/app/LonkindGameCapturePlugin.java');
    const manifestSrc = readSrc('android/app/src/main/AndroidManifest.xml');
    const captureHelperSrc = readSrc('src/lib/android-game-capture.ts');
    const liveViewSrc = readSrc('src/components/social/live-stream-view.tsx');

    assert(
      mainActivitySrc.includes('keepWebViewActiveIfGameLive') &&
        mainActivitySrc.includes('RENDERER_PRIORITY_IMPORTANT') &&
        gameServiceSrc.includes('PARTIAL_WAKE_LOCK') &&
        gameServiceSrc.includes('FOREGROUND_SERVICE_TYPE_MICROPHONE') &&
        manifestSrc.includes('mediaProjection|microphone') &&
        manifestSrc.includes('supportsPictureInPicture="true"'),
      'Android native shell must keep WebView, WakeLock, and mic+projection FGS active in background while playing CODM/games'
    );
    assert(
      gamePluginSrc.includes('minimizeApp') &&
        captureHelperSrc.includes('canvas.captureStream(0)') &&
        captureHelperSrc.includes('requestFrame') &&
        captureHelperSrc.includes('minimizeAppForGame') &&
        (liveViewSrc.includes('Minimize &amp; Play') || liveViewSrc.includes('launchGameOrMinimize')) &&
        liveViewSrc.includes("if (videoSourceMode === 'game_screen')"),
      'Gaming capture stream must pump frames in background and provide 1-tap game launcher/minimize without camera override on resume'
    );
  });

  await runTest('49. Zero-lag Gaming Live Engine supports per-game profiles, reusable native buffers, 1-tap game launcher, and zero-drop track switching', async () => {
    const profilesSrc = readSrc('src/lib/game-streaming-profiles.ts');
    const manifestSrc = readSrc('android/app/src/main/AndroidManifest.xml');
    const gameServiceSrc = readSrc('android/app/src/main/java/com/lonkind/app/GameCaptureService.java');
    const gamePluginSrc = readSrc('android/app/src/main/java/com/lonkind/app/LonkindGameCapturePlugin.java');
    const captureHelperSrc = readSrc('src/lib/android-game-capture.ts');
    const preLiveSrc = readSrc('src/components/social/pre-live-studio.tsx');
    const liveViewSrc = readSrc('src/components/social/live-stream-view.tsx');

    assert(
      profilesSrc.includes("id: 'codm'") &&
        profilesSrc.includes("id: 'pubg'") &&
        profilesSrc.includes("id: 'freefire'") &&
        profilesSrc.includes('resolveGameCaptureConfig') &&
        manifestSrc.includes('<queries>') &&
        manifestSrc.includes('com.activision.callofduty.shooter'),
      'Game streaming catalog and Android 11+ manifest queries must declare CODM/PUBG/Free Fire game packages'
    );
    assert(
      gameServiceSrc.includes('reusableFullBitmap') &&
        gameServiceSrc.includes('isVideoFrameInFlight') &&
        gameServiceSrc.includes('DisplayManager.DisplayListener') &&
        gameServiceSrc.includes('EXTRA_MAX_LONG_EDGE') &&
        gameServiceSrc.includes('EXTRA_TARGET_FPS') &&
        gamePluginSrc.includes('launchGame') &&
        gamePluginSrc.includes('getLaunchIntentForPackage'),
      'Native GameCaptureService must reuse Bitmaps, drop backpressure frames, auto-resize on rotation, and launch selected games directly'
    );
    assert(
      captureHelperSrc.includes('launchGameOrMinimize') &&
        captureHelperSrc.includes('applyGameWebRtcEncoding') &&
        captureHelperSrc.includes('maintain-framerate') &&
        preLiveSrc.includes('POPULAR_MOBILE_GAMES') &&
        preLiveSrc.includes('gameQualityTier') &&
        liveViewSrc.includes('switchVideoSourceMode') &&
        liveViewSrc.includes('sender.replaceTrack(nextVideo)') &&
        liveViewSrc.includes('applyGameWebRtcEncoding'),
      'PreLiveStudio and LiveStreamView must configure per-game WebRTC pacing and switch camera <-> game without dropping peers'
    );
  });

  await runTest('50. Paid Partnership post disclosure, Nigeria ARCON/ASP ad compliance & Next.js patch level hold', async () => {
    const createPostSrc = readSrc('src/components/social/create-post-card.tsx');
    const homeFeedSrc = readSrc('src/components/social/home-feed.tsx');
    const groupDetailsSrc = readSrc('src/components/social/group-details-view.tsx');
    const postCardSrc = readSrc('src/components/social/post-card.tsx');
    const adsSchemaSrc = readSrc('src/lib/ads-schema.ts');
    const adsSchemaMod = loadTsModule('src/lib/ads-schema.ts');
    const adReviewSrc = readSrc('src/lib/automated-ad-review.ts');
    const adsPromoteSrc = readSrc('src/app/api/ads/promote/route.ts');
    const adsFlwSrc = readSrc('src/app/api/ads/flutterwave/initialize/route.ts');
    const promoteDialogSrc = readSrc('src/components/social/promote-dialog.tsx');
    const adminAdSrc = readSrc('src/components/social/admin-ad-manager.tsx');
    const termsSrc = readSrc('src/app/terms/page.tsx');
    const rulesSrc = readSrc('src/app/rules/page.tsx');
    const creatorsSrc = readSrc('src/app/creators/page.tsx');
    const pkgJson = JSON.parse(readSrc('package.json'));

    assert(
      createPostSrc.includes('isPaidPartnership') &&
        homeFeedSrc.includes('isSponsoredPost') &&
        groupDetailsSrc.includes('isSponsoredPost') &&
        postCardSrc.includes('post.isSponsoredPost') &&
        postCardSrc.includes('Paid Partnership'),
      'Creator posts must support Paid Partnership / Sponsored toggle and visible disclosure badge'
    );
    assert(
      adsSchemaSrc.includes('AD_TARGET_REGIONS') &&
        adsSchemaSrc.includes('sanitizeArconVettingCode') &&
        adReviewSrc.includes('evaluateNigeriaArconPolicy') &&
        adsPromoteSrc.includes('arconComplianceConfirmed') &&
        adsFlwSrc.includes('arconComplianceConfirmed') &&
        promoteDialogSrc.includes('ARCON') &&
        adminAdSrc.includes('camp.arconVettingNumber') &&
        termsSrc.includes('ARCON') &&
        rulesSrc.includes('ARCON'),
      'Ads system and legal policies must enforce Nigeria ARCON / ASP compliance and Sponsored disclosure'
    );

    const missingArconConfirm = adsSchemaMod.evaluateNigeriaArconPolicy({
      ctaLabel: 'Shop Now',
      budgetUsd: 5,
      targetRegion: 'nigeria',
      arconComplianceConfirmed: false,
    });
    assert.strictEqual(missingArconConfirm.decision, 'auto_rejected', 'Nigeria ad without ARCON confirmation must reject');

    const unvettedCommercialNg = adsSchemaMod.evaluateNigeriaArconPolicy({
      ctaLabel: 'Shop Now',
      budgetUsd: 15,
      targetRegion: 'nigeria',
      arconVettingNumber: null,
      arconComplianceConfirmed: true,
    });
    assert.strictEqual(
      unvettedCommercialNg.decision,
      'escalated_admin',
      'Nigeria commercial ad without ARCON cert must escalate for compliance review'
    );

    const vettedCommercialNg = adsSchemaMod.evaluateNigeriaArconPolicy({
      ctaLabel: 'Shop Now',
      budgetUsd: 15,
      targetRegion: 'nigeria',
      arconVettingNumber: 'ASP/2026/00123',
      arconComplianceConfirmed: true,
    });
    assert.strictEqual(
      vettedCommercialNg.decision,
      'pass',
      'Nigeria commercial ad with valid ARCON cert and confirmation must pass ARCON gate'
    );

    assert(
      creatorsSrc.includes('NGN') && creatorsSrc.includes('NUBAN'),
      'Creators page must highlight Nigeria NGN local bank payouts'
    );
    assert(
      String(pkgJson.dependencies?.next || '').startsWith('16.5.3'),
      'Next.js dependency must stay on patched 16.5.3+'
    );
  });

  await runTest('51. News reporter cron/admin auth, validate-email/name IP rate limit, and XSS-safe JSON-LD hold', async () => {
    const newsRouteSrc = readSrc('src/app/api/news-reporter/route.ts');
    const adminDashSrc = readSrc('src/components/social/admin-dashboard-view.tsx');
    const autoNewsSrc = readSrc('src/components/social/auto-news-bot-view.tsx');
    const valEmailSrc = readSrc('src/app/api/auth/validate-email/route.ts');
    const valNameSrc = readSrc('src/app/api/auth/validate-name/route.ts');
    const jsonLdMod = loadTsModule('src/lib/safe-json-ld.ts');
    const layoutSrc = readSrc('src/app/layout.tsx');
    const postPageSrc = readSrc('src/app/posts/[postId]/page.tsx');
    const commPageSrc = readSrc('src/app/communities/[groupId]/page.tsx');

    assert(
      newsRouteSrc.includes('verifySuperAdminRequest') &&
        newsRouteSrc.includes('verifyWebhookSignatureTimingSafe') &&
        newsRouteSrc.includes('checkRateLimit') &&
        adminDashSrc.includes('/api/news-reporter') &&
        adminDashSrc.includes('Authorization') &&
        autoNewsSrc.includes('/api/news-reporter') &&
        autoNewsSrc.includes('Authorization'),
      '/api/news-reporter must require Super-Admin or CRON_SECRET auth with rate limiting and callers must send Bearer token'
    );
    assert(
      valEmailSrc.includes('checkRateLimit') &&
        valEmailSrc.includes('rateLimitExceededResponse') &&
        valNameSrc.includes('checkRateLimit'),
      '/api/auth/validate-email and /api/auth/validate-name must enforce IP rate limiting'
    );
    const escaped = jsonLdMod.safeJsonLd({ text: '</script><script>alert(1)&' });
    assert(
      !escaped.includes('</script>') &&
        escaped.includes('\\u003c') &&
        escaped.includes('\\u003e') &&
        escaped.includes('\\u0026') &&
        layoutSrc.includes('safeJsonLd(') &&
        postPageSrc.includes('safeJsonLd(') &&
        commPageSrc.includes('safeJsonLd('),
      'Public JSON-LD scripts must escape <, >, and & via safeJsonLd()'
    );
  });

  await runTest('52. Media downloader handles octet-stream MIME fallback, Android 9 storage permissions, and MediaStore cleanup', async () => {
    const dlRouteSrc = readSrc('src/app/api/media/download/route.ts');
    const dlClientSrc = readSrc('src/lib/lonkind-media-download.ts');
    const saverPluginSrc = readSrc('android/app/src/main/java/com/lonkind/app/LonkindMediaSaverPlugin.java');
    const manifestSrc = readSrc('android/app/src/main/AndroidManifest.xml');

    assert(
      dlRouteSrc.includes('inferFallbackMimeType') &&
        dlRouteSrc.includes('lonkind.com') &&
        dlClientSrc.includes('resolveAbsoluteMediaUrl') &&
        dlClientSrc.includes("typeof (ctx as any).roundRect === 'function'") &&
        dlClientSrc.includes("mediaType: 'video'"),
      '/api/media/download and client downloader must support octet-stream inference, safe canvas fallback, and native fallback'
    );
    assert(
      manifestSrc.includes('WRITE_EXTERNAL_STORAGE') &&
        saverPluginSrc.includes('ensureLegacyStoragePermission') &&
        saverPluginSrc.includes('getContentResolver().delete(insertedUri'),
      'Android media saver must request legacy storage permission on API <= 28 and clean up failed pending MediaStore entries'
    );
  });

  await runTest('53. Standalone compressed APK runs from local assets without remote server.url and bridges /api/* cleanly', async () => {
    const capCfg = JSON.parse(readSrc('android/app/src/main/assets/capacitor.config.json'));
    const buildGradleSrc = readSrc('android/app/build.gradle');
    const proguardSrc = readSrc('android/app/proguard-rules.pro');
    const bridgeSrc = readSrc('src/lib/capacitor-api-bridge.ts');
    const proxySrc = readSrc('src/proxy.ts');
    const bundledIndexExists = fs.existsSync(
      path.resolve(__dirname, '..', '..', 'android/app/src/main/assets/public/index.html')
    );

    assert(
      !capCfg.server?.url &&
        capCfg.server?.hostname === 'localhost' &&
        capCfg.server?.androidScheme === 'https' &&
        bundledIndexExists,
      'Capacitor APK must load from local bundled assets/public/index.html instead of server.url'
    );
    assert(
      buildGradleSrc.includes('minifyEnabled true') &&
        buildGradleSrc.includes('shrinkResources true') &&
        proguardSrc.includes('com.lonkind.app.**') &&
        proguardSrc.includes('PluginMethod'),
      'Android release build must enable R8 shrinking & resource shrinking with Capacitor keep rules'
    );
    assert(
      bridgeSrc.includes('LONKIND_PUBLIC_ORIGIN') &&
        bridgeSrc.includes('resolveLonkindRemoteUrl') &&
        bridgeSrc.includes('CapacitorHttp') &&
        proxySrc.includes('capacitor:'),
      'Capacitor bridge and proxy CORS policy must route /api/* and /gifts/* cleanly for standalone APKs'
    );
  });

  await runTest('54. Security locks (PK spoof block, Termii admin guard, AI UID auth, Search RL) + Gaming capture + Synced PK fixes hold', async () => {
    const pkRouteSrc = readSrc('src/app/api/live/pk-battle/route.ts');
    const giftCoinsSrc = readSrc('src/app/api/gift-coins/route.ts');
    const streamGiftSrc = readSrc('src/app/api/streams/send-gift/route.ts');
    const termiiBalSrc = readSrc('src/app/api/termii/balance/route.ts');
    const avatarSrc = readSrc('src/app/api/ai/avatar/route.ts');
    const voiceTransSrc = readSrc('src/app/api/ai/voice-translator/route.ts');
    const searchSrc = readSrc('src/app/api/explore/search/route.ts');
    const preLiveSrc = readSrc('src/components/social/pre-live-studio.tsx');
    const gameCapTsSrc = readSrc('src/lib/android-game-capture.ts');
    const gameCapSvcSrc = readSrc('android/app/src/main/java/com/lonkind/app/GameCaptureService.java');
    const liveViewSrc = readSrc('src/components/social/live-stream-view.tsx');

    assert(
      pkRouteSrc.includes("action === 'add_points'") &&
        pkRouteSrc.includes('403') &&
        giftCoinsSrc.includes('computePkPoints') &&
        streamGiftSrc.includes('computePkPoints'),
      'Client add_points spoofing must return 403 and PK scores must advance atomically inside paid gift transactions'
    );
    assert(
      termiiBalSrc.includes('verifySuperAdminRequest') &&
        avatarSrc.includes("actorKey.startsWith('uid:')") &&
        voiceTransSrc.includes("actorKey.startsWith('uid:')") &&
        searchSrc.includes('checkRateLimit'),
      'Termii balance, AI routes, and explore search must enforce admin/user auth and rate limiting'
    );
    assert(
      preLiveSrc.includes("if (tag.id === 'gaming')") &&
        preLiveSrc.includes("setVideoSourceMode('game_screen')") &&
        gameCapTsSrc.includes('decodeAndDrawFrame') &&
        gameCapTsSrc.includes('Timed out connecting to Android game screen recorder') &&
        gameCapSvcSrc.includes('lastEncodedJpegFrame') &&
        gameCapSvcSrc.includes('buffer.rewind()'),
      'Gaming topic selection must auto-arm game_screen and native capture must await WS & buffer first frame safely'
    );
    assert(
      liveViewSrc.includes('endingPkBattleIdRef') &&
        !liveViewSrc.includes("action: 'add_points'") &&
        liveViewSrc.includes('syncedPkBattle?.host1Name'),
      'PK Battle UI must use real host names, guard end calls, and avoid direct client add_points requests'
    );
  });

  const failed = results.filter((r) => !r.passed).length;
  console.log(`AUTH POLICIES SUITE: ${results.length - failed}/${results.length} passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
