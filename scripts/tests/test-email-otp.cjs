'use strict';

const assert = require('assert');
const { InMemoryFirestore, loadTsModule } = require('./helpers.cjs');

process.env.OTP_HMAC_SECRET = 'ci-email-otp-fixture';
process.env.RESEND_API_KEY = 'ci-resend-fixture';
process.env.RESEND_FROM_EMAIL = 'Lonkind <noreply@lonkind.com>';

const mockDb = new InMemoryFirestore();
const emailTemplates = loadTsModule('src/lib/email-templates.ts');
const otpService = loadTsModule('src/lib/email-otp-service.ts', {
  '@/lib/email-templates': emailTemplates,
  '@/lib/firebase-admin': { adminDb: mockDb },
  'firebase-admin/firestore': {
    FieldValue: { serverTimestamp: () => '__SERVER_TIMESTAMP__' },
  },
});

let resendMode = 'ok';
const sentEmails = [];

globalThis.fetch = async (url, init) => {
  assert.strictEqual(url, 'https://api.resend.com/emails');
  const body = JSON.parse(init.body);
  if (resendMode === 'fail_500') {
    return { ok: false, status: 500, json: async () => ({ message: 'Simulated outage' }) };
  }
  sentEmails.push(body);
  return { ok: true, status: 200, json: async () => ({ id: `mock_${sentEmails.length}` }) };
};

function extractSixDigitCode(emailObj) {
  const match = String(emailObj.text || '').match(/\b(\d{6})\b/);
  assert(match, 'Could not find 6-digit OTP in email text');
  return match[1];
}

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS [email-otp]: ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.error(`FAIL [email-otp]: ${name} -> ${err.message}`);
  }
}

async function main() {
  await runTest('1. CSPRNG 6-digit OTP generation format (1000 samples)', async () => {
    const unique = new Set();
    for (let i = 0; i < 1000; i++) {
      const code = otpService.generateSixDigitOtp();
      assert(/^\d{6}$/.test(code));
      const num = Number(code);
      assert(num >= 100000 && num <= 999999);
      unique.add(code);
    }
    assert(unique.size > 950);
  });

  await runTest('2. Keyed HMAC strictly binds uid, email, purpose, requestId, salt & code', async () => {
    const base = {
      uid: 'uid_alice',
      email: 'alice@gmail.com',
      purpose: 'forgot_password',
      requestId: 'req-123',
      salt: 'abcdef0123456789',
      code: '482910',
    };
    const hBase = otpService.computeBoundOtpHmac(base);
    assert.strictEqual(hBase.length, 64);
    assert(!hBase.includes(base.code));
    assert.strictEqual(otpService.timingSafeHexEqual(hBase, otpService.computeBoundOtpHmac({ ...base })), true);
    for (const [k, v] of [
      ['uid', 'uid_bob'],
      ['email', 'bob@gmail.com'],
      ['purpose', 'email_change'],
      ['requestId', 'req-456'],
      ['salt', '9999999999999999'],
      ['code', '482911'],
    ]) {
      const mutated = otpService.computeBoundOtpHmac({ ...base, [k]: v });
      assert.strictEqual(otpService.timingSafeHexEqual(hBase, mutated), false);
    }
  });

  await runTest('3. Branded templates cover all 8 purposes + 4 security alerts + XSS escaping', async () => {
    for (const purpose of otpService.VALID_OTP_PURPOSES) {
      const out = emailTemplates.renderOtpVerificationEmail({
        purpose,
        code: '739201',
        recipientName: '<script>alert(1)</script>Jordan',
        expiresInMinutes: 10,
      });
      assert(out.subject.includes('Lonkind') && out.subject.includes('739201'));
      assert(out.html.includes('739 201'));
      assert(out.text.includes('739201'));
      assert(/never share/i.test(out.html));
      assert(/expires in <strong>10 minutes<\/strong>/i.test(out.html));
      assert(/expires in:\s*10 minutes/i.test(out.text));
      assert(!out.html.includes('<script>'));
    }
    for (const type of ['password_changed', 'email_changed', 'suspicious_login_verified', 'account_recovered']) {
      const out = emailTemplates.renderSecurityNotificationEmail({
        type,
        recipientName: 'Alex',
        timestampIso: new Date().toISOString(),
        detail: 'Test security alert',
      });
      assert(out.subject.includes('Lonkind') && out.html.includes('Lonkind') && out.text.length > 40);
    }
  });

  await runTest('4. Zero plaintext OTP in Firestore; single-use grant; replay blocked', async () => {
    resendMode = 'ok';
    sentEmails.length = 0;
    const issue = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_4',
      email: 'user4@gmail.com',
      purpose: 'registration_verification',
      recipientName: 'Jordan Taylor',
    });
    assert.strictEqual(issue.ok, true);
    const code = extractSixDigitCode(sentEmails[0]);

    const docId = otpService.buildChallengeDocId({
      uid: 'u_test_4',
      email: 'user4@gmail.com',
      purpose: 'registration_verification',
    });
    const stored = mockDb._getCol('security_email_otps').get(docId);
    assert(!JSON.stringify(stored).includes(code));

    const ver = await otpService.verifyEmailOtpChallenge({
      uid: 'u_test_4',
      email: 'user4@gmail.com',
      purpose: 'registration_verification',
      code,
      requestId: issue.requestId,
    });
    assert.strictEqual(ver.ok, true);

    const replay = await otpService.verifyEmailOtpChallenge({
      uid: 'u_test_4',
      email: 'user4@gmail.com',
      purpose: 'registration_verification',
      code,
      requestId: issue.requestId,
    });
    assert.strictEqual(replay.ok, false);

    const wrongPurpose = await otpService.consumeOtpGrant({
      grantToken: ver.grantToken,
      expectedPurpose: 'forgot_password',
      expectedUid: 'u_test_4',
    });
    assert.strictEqual(wrongPurpose.ok, false);

    const consumed = await otpService.consumeOtpGrant({
      grantToken: ver.grantToken,
      expectedPurpose: 'registration_verification',
      expectedUid: 'u_test_4',
    });
    assert.strictEqual(consumed.ok, true);

    const replayGrant = await otpService.consumeOtpGrant({
      grantToken: ver.grantToken,
      expectedPurpose: 'registration_verification',
      expectedUid: 'u_test_4',
    });
    assert.strictEqual(replayGrant.ok, false);
  });

  await runTest('5. Incorrect codes enforce max 5 attempts & lock out valid code', async () => {
    sentEmails.length = 0;
    const issue = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_5',
      email: 'user5@gmail.com',
      purpose: 'forgot_password',
    });
    const validCode = extractSixDigitCode(sentEmails[0]);
    const wrongCode = validCode === '111111' ? '222222' : '111111';

    for (let i = 1; i <= 5; i++) {
      const r = await otpService.verifyEmailOtpChallenge({
        uid: 'u_test_5',
        email: 'user5@gmail.com',
        purpose: 'forgot_password',
        code: wrongCode,
        requestId: issue.requestId,
      });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, i < 5 ? 400 : 429);
    }

    const afterLock = await otpService.verifyEmailOtpChallenge({
      uid: 'u_test_5',
      email: 'user5@gmail.com',
      purpose: 'forgot_password',
      code: validCode,
      requestId: issue.requestId,
    });
    assert.strictEqual(afterLock.ok, false);
    assert.strictEqual(afterLock.status, 429);
  });

  await runTest('6. Expired OTP code rejected cleanly', async () => {
    sentEmails.length = 0;
    const issue = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_6',
      email: 'user6@gmail.com',
      purpose: 'two_factor_auth',
    });
    const code = extractSixDigitCode(sentEmails[0]);
    const docId = otpService.buildChallengeDocId({
      uid: 'u_test_6',
      email: 'user6@gmail.com',
      purpose: 'two_factor_auth',
    });
    mockDb._getCol('security_email_otps').get(docId).expiresAtMs = Date.now() - 1000;

    const ver = await otpService.verifyEmailOtpChallenge({
      uid: 'u_test_6',
      email: 'user6@gmail.com',
      purpose: 'two_factor_auth',
      code,
      requestId: issue.requestId,
    });
    assert.strictEqual(ver.ok, false);
    assert(/expired/i.test(ver.error));
  });

  await runTest('7. Concurrent verification race (10 parallel -> strictly 1 wins)', async () => {
    sentEmails.length = 0;
    const issue = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_7',
      email: 'user7@gmail.com',
      purpose: 'password_change',
    });
    const code = extractSixDigitCode(sentEmails[0]);

    const attempts = await Promise.all(
      Array.from({ length: 10 }, () =>
        otpService.verifyEmailOtpChallenge({
          uid: 'u_test_7',
          email: 'user7@gmail.com',
          purpose: 'password_change',
          code,
          requestId: issue.requestId,
        })
      )
    );
    assert.strictEqual(attempts.filter((r) => r.ok).length, 1);
    assert.strictEqual(attempts.filter((r) => !r.ok).length, 9);
  });

  await runTest('8. Cooldown enforced (429) & replacement invalidates prior code', async () => {
    sentEmails.length = 0;
    const issue1 = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_8',
      email: 'user8@gmail.com',
      purpose: 'email_change',
      pendingEmail: 'user8@gmail.com',
    });
    const code1 = extractSixDigitCode(sentEmails[0]);

    const tooSoon = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_8',
      email: 'user8@gmail.com',
      purpose: 'email_change',
      pendingEmail: 'user8@gmail.com',
    });
    assert.strictEqual(tooSoon.ok, false);
    assert.strictEqual(tooSoon.status, 429);

    const docId = otpService.buildChallengeDocId({
      uid: 'u_test_8',
      email: 'user8@gmail.com',
      purpose: 'email_change',
    });
    mockDb._getCol('security_email_otps').get(docId).lastSentAtMs = Date.now() - 61_000;

    const issue2 = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_8',
      email: 'user8@gmail.com',
      purpose: 'email_change',
      pendingEmail: 'user8@gmail.com',
    });
    const code2 = extractSixDigitCode(sentEmails[1]);

    assert.strictEqual(
      (
        await otpService.verifyEmailOtpChallenge({
          uid: 'u_test_8',
          email: 'user8@gmail.com',
          purpose: 'email_change',
          code: code1,
          requestId: issue1.requestId,
        })
      ).ok,
      false
    );
    assert.strictEqual(
      (
        await otpService.verifyEmailOtpChallenge({
          uid: 'u_test_8',
          email: 'user8@gmail.com',
          purpose: 'email_change',
          code: code2,
          requestId: issue2.requestId,
        })
      ).ok,
      true
    );
  });

  await runTest('9. Delivery failure rolls back cooldown & invalidates challenge', async () => {
    resendMode = 'fail_500';
    const fail = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_9',
      email: 'user9@gmail.com',
      purpose: 'account_recovery',
    });
    assert.strictEqual(fail.ok, false);
    assert.strictEqual(fail.status, 502);

    resendMode = 'ok';
    const retry = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_9',
      email: 'user9@gmail.com',
      purpose: 'account_recovery',
    });
    assert.strictEqual(retry.ok, true);
  });

  await runTest('10. Hourly rate limit blocks 7th request with 429', async () => {
    resendMode = 'ok';
    const docId = otpService.buildChallengeDocId({
      uid: 'u_test_10',
      email: 'user10@gmail.com',
      purpose: 'suspicious_login',
    });
    for (let i = 1; i <= 6; i++) {
      const r = await otpService.issueEmailOtpChallenge({
        uid: 'u_test_10',
        email: 'user10@gmail.com',
        purpose: 'suspicious_login',
      });
      assert.strictEqual(r.ok, true);
      mockDb._getCol('security_email_otps').get(docId).lastSentAtMs = Date.now() - 61_000;
    }
    const seventh = await otpService.issueEmailOtpChallenge({
      uid: 'u_test_10',
      email: 'user10@gmail.com',
      purpose: 'suspicious_login',
    });
    assert.strictEqual(seventh.ok, false);
    assert.strictEqual(seventh.status, 429);
  });

  await runTest('11. Cross-account & cross-purpose verification rejected', async () => {
    sentEmails.length = 0;
    const issue = await otpService.issueEmailOtpChallenge({
      uid: 'u_victim',
      email: 'victim@gmail.com',
      purpose: 'sensitive_operation',
    });
    const code = extractSixDigitCode(sentEmails[0]);
    assert.strictEqual(
      (
        await otpService.verifyEmailOtpChallenge({
          uid: 'u_attacker',
          email: 'victim@gmail.com',
          purpose: 'sensitive_operation',
          code,
          requestId: issue.requestId,
        })
      ).ok,
      false
    );
    assert.strictEqual(
      (
        await otpService.verifyEmailOtpChallenge({
          uid: 'u_victim',
          email: 'victim@gmail.com',
          purpose: 'password_change',
          code,
          requestId: issue.requestId,
        })
      ).ok,
      false
    );
  });

  const failed = results.filter((r) => !r.passed).length;
  console.log(`EMAIL OTP SUITE: ${results.length - failed}/${results.length} passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
