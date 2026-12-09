'use strict';

const assert = require('assert');
const { InMemoryFirestore, loadTsModule } = require('./helpers.cjs');

process.env.OTP_HMAC_SECRET = 'ci-phone-otp-fixture';
process.env.SENDCHAMP_API_KEY = 'ci-sendchamp-fixture';
process.env.TERMII_API_KEY = 'ci-termii-fixture';

const mockDb = new InMemoryFirestore();
const waGateway = loadTsModule('src/lib/whatsapp-otp-gateway.ts');
const router = loadTsModule('src/services/otpFailoverRouter.ts', {
  '@/lib/firebase-admin': { adminDb: mockDb },
  '@/lib/security-shield': { writeSecurityAuditLog: async () => {} },
  '@/lib/whatsapp-otp-gateway': waGateway,
  'firebase-admin/firestore': {
    FieldValue: { serverTimestamp: () => '__SERVER_TIMESTAMP__', increment: (n) => n },
    Timestamp: { fromDate: (d) => ({ toMillis: () => d.getTime() }) },
  },
});

let gatewayBehavior = { directWa: 'ok', infobipWa: 'ok', infobipSms: 'ok', whatsapp: 'ok', sendchamp: 'ok', termii: 'ok' };
const dispatched = [];

globalThis.fetch = async (url, init) => {
  const u = String(url);
  const body = JSON.parse(init.body || '{}');

  if (u.includes('api.infobip.com/whatsapp/1/message/template')) {
    if (gatewayBehavior.infobipWa === 'fail') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          messages: [{ status: { groupName: 'REJECTED', description: 'Recipient not registered on WhatsApp' } }],
        }),
      };
    }
    const code = body?.messages?.[0]?.content?.templateData?.body?.placeholders?.[0] || '';
    dispatched.push({ provider: 'infobip_whatsapp', text: code, authHeader: init?.headers?.Authorization, payload: body });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        messages: [{ messageId: 'ib_wa_1', status: { groupName: 'PENDING', name: 'PENDING_ENROUTE' } }],
      }),
    };
  }
  if (u.includes('api.infobip.com/sms/2/text/advanced')) {
    if (gatewayBehavior.infobipSms === 'fail') {
      return {
        ok: false,
        status: 503,
        json: async () => ({ requestError: { serviceException: { text: 'Infobip SMS unavailable' } } }),
      };
    }
    const text = body?.messages?.[0]?.text || '';
    dispatched.push({ provider: 'infobip_sms', text, authHeader: init?.headers?.Authorization, payload: body });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        messages: [{ messageId: 'ib_sms_1', status: { groupName: 'PENDING', name: 'PENDING_ENROUTE' } }],
      }),
    };
  }
  if (u.includes('graph.facebook.com')) {
    if (gatewayBehavior.directWa === 'fail') {
      return { ok: false, status: 503, json: async () => ({ error: { message: 'Meta WhatsApp rate limit' } }) };
    }
    const text = body?.text?.body || body?.template?.components?.[0]?.parameters?.[0]?.text || '';
    dispatched.push({ provider: 'direct_whatsapp_meta', text, payload: body });
    return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.test_1' }] }) };
  }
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

  await runTest('7. Direct WhatsApp Business API primary dispatch & silent SMS failover', async () => {
    dispatched.length = 0;
    process.env.WHATSAPP_API_URL = 'https://graph.facebook.com/v22.0/1234567890/messages';
    process.env.WHATSAPP_API_KEY = 'ci-meta-whatsapp-token';
    try {
      gatewayBehavior = { directWa: 'ok', whatsapp: 'ok', sendchamp: 'ok', termii: 'ok' };
      const sent = await router.sendPhoneAuthOtp({
        rawPhone: '+2348011118888',
        channel: 'sms',
        ipAddress: '127.0.0.1',
        userAgent: 'ci',
      });
      assert.strictEqual(sent.ok, true);
      assert.strictEqual(sent.providerUsed, 'whatsapp');
      assert.strictEqual(sent.channelUsed, 'whatsapp');
      assert.strictEqual(dispatched[0].provider, 'direct_whatsapp_meta');
      assert.strictEqual(dispatched[0].payload.messaging_product, 'whatsapp');
      const code = extractCode(dispatched[0]);
      assert.strictEqual((await router.verifyPhoneAuthOtp({ rawPhone: '+2348011118888', code })).ok, true);

      // Now simulate Direct WhatsApp outage -> must silently fail over to SendChamp SMS
      dispatched.length = 0;
      gatewayBehavior = { directWa: 'fail', whatsapp: 'fail', sendchamp: 'ok', termii: 'ok' };
      const failover = await router.sendPhoneAuthOtp({
        rawPhone: '+2348011119999',
        channel: 'sms',
        ipAddress: '127.0.0.1',
        userAgent: 'ci',
      });
      assert.strictEqual(failover.ok, true);
      assert.strictEqual(failover.providerUsed, 'sendchamp');
      assert.strictEqual(dispatched[0].provider, 'sendchamp_sms');
    } finally {
      delete process.env.WHATSAPP_API_URL;
      delete process.env.WHATSAPP_API_KEY;
    }
  });

  await runTest('8. Infobip WhatsApp authentication template (App auth) & instant Infobip SMS failover', async () => {
    dispatched.length = 0;
    process.env.WHATSAPP_API_URL = 'https://vyznpv.api.infobip.com';
    process.env.WHATSAPP_API_KEY = 'ci-infobip-api-key';
    process.env.WHATSAPP_SENDER = '447860088970';
    process.env.WHATSAPP_OTP_TEMPLATE_NAME = 'authentication';
    process.env.WHATSAPP_OTP_TEMPLATE_LANG = 'en';
    process.env.INFOBIP_SMS_SENDER = '16017168752';
    try {
      gatewayBehavior = { directWa: 'ok', infobipWa: 'ok', infobipSms: 'ok', whatsapp: 'ok', sendchamp: 'ok', termii: 'ok' };
      const sent = await router.sendPhoneAuthOtp({
        rawPhone: '+2348022221111',
        channel: 'sms',
        ipAddress: '127.0.0.1',
        userAgent: 'ci',
      });
      assert.strictEqual(sent.ok, true);
      assert.strictEqual(sent.providerUsed, 'whatsapp');
      assert.strictEqual(sent.channelUsed, 'whatsapp');
      assert.strictEqual(dispatched[0].provider, 'infobip_whatsapp');
      assert.strictEqual(dispatched[0].authHeader, 'App ci-infobip-api-key');
      assert.strictEqual(dispatched[0].payload.messages[0].content.templateName, 'authentication');
      const code = extractCode(dispatched[0]);
      assert.strictEqual((await router.verifyPhoneAuthOtp({ rawPhone: '+2348022221111', code })).ok, true);

      // Simulate WhatsApp REJECTED -> must auto-failover to Infobip SMS on same Infobip balance
      dispatched.length = 0;
      gatewayBehavior = { directWa: 'fail', infobipWa: 'fail', infobipSms: 'ok', whatsapp: 'fail', sendchamp: 'fail', termii: 'fail' };
      const smsFallback = await router.sendPhoneAuthOtp({
        rawPhone: '+2348022223333',
        channel: 'sms',
        ipAddress: '127.0.0.1',
        userAgent: 'ci',
      });
      assert.strictEqual(smsFallback.ok, true);
      assert.strictEqual(smsFallback.channelUsed, 'sms');
      assert.strictEqual(dispatched[0].provider, 'infobip_sms');
      const smsCode = extractCode(dispatched[0]);
      assert.strictEqual((await router.verifyPhoneAuthOtp({ rawPhone: '+2348022223333', code: smsCode })).ok, true);
    } finally {
      delete process.env.WHATSAPP_API_URL;
      delete process.env.WHATSAPP_API_KEY;
      delete process.env.WHATSAPP_SENDER;
      delete process.env.WHATSAPP_OTP_TEMPLATE_NAME;
      delete process.env.WHATSAPP_OTP_TEMPLATE_LANG;
      delete process.env.INFOBIP_SMS_SENDER;
    }
  });

  const failed = results.filter((r) => !r.passed).length;
  console.log(`PHONE OTP SUITE: ${results.length - failed}/${results.length} passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
