'use strict';

const assert = require('assert');
const { InMemoryFirestore, loadTsModule } = require('./helpers.cjs');

process.env.OTP_HMAC_SECRET = 'ci-phone-otp-fixture';
process.env.SENDCHAMP_API_KEY = 'ci-sendchamp-fixture';
process.env.TERMII_API_KEY = 'ci-termii-fixture';

const mockDb = new InMemoryFirestore();
const router = loadTsModule('src/services/otpFailoverRouter.ts', {
  '@/lib/firebase-admin': { adminDb: mockDb },
  '@/lib/security-shield': { writeSecurityAuditLog: async () => {} },
  'firebase-admin/firestore': {
    FieldValue: { serverTimestamp: () => '__SERVER_TIMESTAMP__', increment: (n) => n },
    Timestamp: { fromDate: (d) => ({ toMillis: () => d.getTime() }) },
  },
});

let gatewayBehavior = { whatsapp: 'ok', sendchamp: 'ok', termii: 'ok' };
const dispatched = [];

globalThis.fetch = async (url, init) => {
  const u = String(url);
  const body = JSON.parse(init.body || '{}');

  if (u.includes('sendchamp.com/api/v1/whatsapp')) {
    if (gatewayBehavior.whatsapp === 'fail') {
      return { ok: false, status: 503, json: async () => ({ message: 'WhatsApp unavailable' }) };
    }
    dispatched.push({ provider: 'sendchamp_whatsapp', text: body.message });
    return { ok: true, status: 200, json: async () => ({ status: 'success', code: 200 }) };
  }
  if (u.includes('sendchamp.com/api/v1/sms')) {
    if (gatewayBehavior.sendchamp === 'fail') {
      return { ok: false, status: 503, json: async () => ({ message: 'SendChamp low credit' }) };
    }
    dispatched.push({ provider: 'sendchamp_sms', text: body.message });
    return { ok: true, status: 200, json: async () => ({ status: 'success', code: 200 }) };
  }
  if (u.includes('termii.com/api/sms/send')) {
    if (gatewayBehavior.termii === 'fail') {
      return { ok: false, status: 503, json: async () => ({ message: 'Termii unavailable' }) };
    }
    dispatched.push({ provider: 'termii_sms', text: body.sms });
    return { ok: true, status: 200, json: async () => ({ message_id: 'tm_1', code: 'ok' }) };
  }
  throw new Error(`Unexpected URL: ${u}`);
};

function extractCode(msg) {
  const m = String(msg.text || '').match(/\b(\d{6})\b/);
  assert(m, 'Missing 6-digit OTP');
  return m[1];
}

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS [phone-otp]: ${name}`);
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
    console.error(`FAIL [phone-otp]: ${name} -> ${err.message}`);
  }
}

async function main() {
  await runTest('1. Failover (WhatsApp -> SendChamp SMS -> Termii) & zero plaintext in Firestore', async () => {
    dispatched.length = 0;
    gatewayBehavior = { whatsapp: 'fail', sendchamp: 'fail', termii: 'ok' };
    const res = await router.sendPhoneAuthOtp({
      rawPhone: '+2348011112222',
      channel: 'whatsapp',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.providerUsed, 'backup_sms');
    const code = extractCode(dispatched[0]);

    const docId = router.buildPhoneAuthDocId('+2348011112222');
    const stored = mockDb._getCol('security_phone_auth_otps').get(docId);
    assert(!JSON.stringify(stored).includes(code));

    assert.strictEqual((await router.verifyPhoneAuthOtp({ rawPhone: '+2348011112222', code })).ok, true);
    assert.strictEqual((await router.verifyPhoneAuthOtp({ rawPhone: '+2348011112222', code })).ok, false);
  });

  await runTest('2. Total outage rolls back cooldown so immediate retry succeeds', async () => {
    gatewayBehavior = { whatsapp: 'fail', sendchamp: 'fail', termii: 'fail' };
    const fail = await router.sendPhoneAuthOtp({
      rawPhone: '+2348011113333',
      channel: 'sms',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    assert.strictEqual(fail.ok, false);
    assert.strictEqual(fail.status, 502);

    gatewayBehavior = { whatsapp: 'ok', sendchamp: 'ok', termii: 'ok' };
    const retry = await router.sendPhoneAuthOtp({
      rawPhone: '+2348011113333',
      channel: 'sms',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    assert.strictEqual(retry.ok, true);
  });

  await runTest('3. verifyPhoneAuthOtp enforces 5-attempt lockout (429)', async () => {
    dispatched.length = 0;
    const sent = await router.sendPhoneAuthOtp({
      rawPhone: '+2348011114444',
      channel: 'sms',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    assert.strictEqual(sent.ok, true);
    const realCode = extractCode(dispatched[0]);
    const wrongCode = realCode === '123456' ? '654321' : '123456';

    for (let i = 1; i <= 5; i++) {
      const r = await router.verifyPhoneAuthOtp({ rawPhone: '+2348011114444', code: wrongCode });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, i < 5 ? 400 : 429);
    }
    const afterLock = await router.verifyPhoneAuthOtp({ rawPhone: '+2348011114444', code: realCode });
    assert.strictEqual(afterLock.ok, false);
    assert.strictEqual(afterLock.status, 429);
  });

  await runTest('4. Concurrent verifyPhoneAuthOtp race (10 parallel -> strictly 1 wins)', async () => {
    dispatched.length = 0;
    await router.sendPhoneAuthOtp({
      rawPhone: '+2348011115555',
      channel: 'sms',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    const code = extractCode(dispatched[0]);
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () => router.verifyPhoneAuthOtp({ rawPhone: '+2348011115555', code }))
    );
    assert.strictEqual(outcomes.filter((o) => o.ok).length, 1);
    assert.strictEqual(outcomes.filter((o) => !o.ok).length, 9);
  });

  await runTest('5. verifyMandatoryOtp persists wrong attempts & locks out after 5 tries', async () => {
    dispatched.length = 0;
    const sent = await router.sendMandatoryOtp({
      uid: 'uid_payout_ci',
      rawPhone: '+2348011116666',
      skipProviders: ['firebase'],
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    assert.strictEqual(sent.success, true);
    const realCode = extractCode(dispatched[0]);
    const wrongCode = realCode === '111111' ? '222222' : '111111';

    for (let i = 1; i <= 5; i++) {
      const r = await router.verifyMandatoryOtp({
        uid: 'uid_payout_ci',
        rawPhone: '+2348011116666',
        code: wrongCode,
      });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, i < 5 ? 400 : 429);
    }
    const afterLock = await router.verifyMandatoryOtp({
      uid: 'uid_payout_ci',
      rawPhone: '+2348011116666',
      code: realCode,
    });
    assert.strictEqual(afterLock.ok, false);
  });

  await runTest('6. Cooldown enforced (429) & replacement invalidates prior code', async () => {
    dispatched.length = 0;
    await router.sendPhoneAuthOtp({
      rawPhone: '+2348011117777',
      channel: 'sms',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    const code1 = extractCode(dispatched[0]);

    const tooSoon = await router.sendPhoneAuthOtp({
      rawPhone: '+2348011117777',
      channel: 'sms',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    assert.strictEqual(tooSoon.ok, false);
    assert.strictEqual(tooSoon.status, 429);

    const docId = router.buildPhoneAuthDocId('+2348011117777');
    mockDb._getCol('security_phone_auth_otps').get(docId).lastSentAtMs = Date.now() - 61_000;

    await router.sendPhoneAuthOtp({
      rawPhone: '+2348011117777',
      channel: 'sms',
      ipAddress: '127.0.0.1',
      userAgent: 'ci',
    });
    const code2 = extractCode(dispatched[1]);

    assert.strictEqual((await router.verifyPhoneAuthOtp({ rawPhone: '+2348011117777', code: code1 })).ok, false);
    assert.strictEqual((await router.verifyPhoneAuthOtp({ rawPhone: '+2348011117777', code: code2 })).ok, true);
  });

  const failed = results.filter((r) => !r.passed).length;
  console.log(`PHONE OTP SUITE: ${results.length - failed}/${results.length} passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
