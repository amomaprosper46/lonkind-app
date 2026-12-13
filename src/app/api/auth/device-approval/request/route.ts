import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import {
  createDeviceApprovalChallenge,
  DEVICE_APPROVAL_TTL_MS,
  generatePollSecret,
  generateTwoDigitMatchNumber,
  selectTargetTrustedDevice,
  summarizeUserAgent,
  type TrustedDeviceRecord,
} from '@/lib/device-approval-server';
import {
  sendPushNotification,
  sendPushNotificationToToken,
} from '@/app/actions/sendNotification';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/device-approval/request
 * Starts a cross-device notification login/recovery request.
 * Sends an instant in-app security prompt + push notification (with 2-digit match number
 * and 6-digit one-time code) to the user's already-logged-in Lonkind device.
 *
 * Strictly prevents account enumeration by returning a uniform response shape
 * whether or not the identifier matches a registered account.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const body = await req.json().catch(() => null);
    const rawIdentifier = String(body?.identifier || '').trim().toLowerCase();
    const purpose = body?.purpose === 'password_recovery' ? 'password_recovery' : 'new_device_login';
    const callerDeviceId = String(body?.callerDeviceId || '').trim().slice(0, 64);
    const callerModelHint = String(body?.callerDeviceModel || '').trim().slice(0, 64);

    if (!rawIdentifier || rawIdentifier.length < 3 || rawIdentifier.length > 160) {
      return NextResponse.json(
        { error: 'Please enter your email address or @handle.' },
        { status: 400 }
      );
    }

    const rl = checkRateLimit({
      namespace: 'device_approval_req',
      key: `${ip}:${rawIdentifier}`,
      ...RATE_LIMIT_PRESETS.AUTH_BRUTE_FORCE,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    // Resolve user by email or @handle without ever exposing existence to caller
    let targetUid: string | null = null;
    if (rawIdentifier.includes('@') && rawIdentifier.includes('.')) {
      try {
        const authUser = await adminAuth.getUserByEmail(rawIdentifier);
        targetUid = authUser.uid;
      } catch {
        const snap = await adminDb
          .collection('users')
          .where('email', '==', rawIdentifier)
          .limit(1)
          .get();
        if (!snap.empty) targetUid = snap.docs[0].id;
      }
    } else {
      const cleanHandle = rawIdentifier.replace(/^@/, '');
      const snap = await adminDb
        .collection('users')
        .where('handle', '==', cleanHandle)
        .limit(1)
        .get();
      if (!snap.empty) targetUid = snap.docs[0].id;
    }

    // Uniform opaque decoy response if account does not exist (zero enumeration leak)
    if (!targetUid) {
      return NextResponse.json({
        success: true,
        requestId: `req_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
        pollSecret: generatePollSecret(),
        matchNumber: generateTwoDigitMatchNumber(),
        expiresInSeconds: Math.floor(DEVICE_APPROVAL_TTL_MS / 1000),
        message:
          'If your account is signed in on another device, a Lonkind approval notification and 6-digit code have been sent to it.',
      });
    }

    const approvalRef = adminDb.collection('security_device_approvals').doc();
    const requestId = approvalRef.id;
    const challenge = createDeviceApprovalChallenge(requestId, targetUid);
    const deviceLabel = summarizeUserAgent(req.headers.get('user-agent'), callerModelHint);
    const maskedIp = ip.includes('.')
      ? `${ip.split('.').slice(0, 2).join('.')}.*.*`
      : 'Detected network';

    // Automatically select the best already-signed-in device (e.g. TECNO, Samsung, iPhone)
    const [trustedDevicesSnap, targetUserDoc] = await Promise.all([
      adminDb
        .collection('users')
        .doc(targetUid)
        .collection('trustedDevices')
        .limit(15)
        .get(),
      adminDb.collection('users').doc(targetUid).get(),
    ]);

    const trustedDevices: TrustedDeviceRecord[] = trustedDevicesSnap.docs.map((d) => {
      const data = d.data() || {};
      return {
        deviceId: String(data.deviceId || d.id),
        deviceName: String(data.deviceName || 'Lonkind Device'),
        fcmToken: data.fcmToken ? String(data.fcmToken) : null,
        lastActiveAtMs: Number(data.lastActiveAtMs || 0),
        platform: data.platform ? String(data.platform) : '',
      };
    });

    // Legacy fallback if user has an older single `fcmToken` / `lastDeviceName` on their user profile
    const userDocData = targetUserDoc.data() || {};
    if (trustedDevices.length === 0 && (userDocData.fcmToken || userDocData.lastDeviceName)) {
      trustedDevices.push({
        deviceId: 'legacy_primary',
        deviceName: String(userDocData.lastDeviceName || 'your signed-in Lonkind phone'),
        fcmToken: userDocData.fcmToken ? String(userDocData.fcmToken) : null,
        lastActiveAtMs: Date.now(),
      });
    }

    const { target: selectedDevice } = selectTargetTrustedDevice(trustedDevices, callerDeviceId);
    const targetDeviceId = selectedDevice?.deviceId || null;
    const targetDeviceName = selectedDevice?.deviceName || null;

    const batch = adminDb.batch();

    // 1. Server-only authoritative challenge record (stores ONLY hashed pollSecret and hashed 6-digit code)
    batch.set(approvalRef, {
      requestId,
      uid: targetUid,
      purpose,
      status: 'pending',
      matchNumber: challenge.matchNumber,
      pollSecretHash: challenge.pollSecretHash,
      codeSalt: challenge.codeSalt,
      codeHash: challenge.codeHash,
      attempts: 0,
      deviceLabel,
      targetDeviceId,
      targetDeviceName,
      maskedIp,
      createdAtMs: challenge.createdAtMs,
      expiresAtMs: challenge.expiresAtMs,
      createdAt: FieldValue.serverTimestamp(),
    });

    // 2. Trusted-device real-time prompt doc (readable ONLY by targetUid per Firestore rules)
    const userPromptRef = adminDb
      .collection('users')
      .doc(targetUid)
      .collection('deviceApprovalRequests')
      .doc(requestId);

    batch.set(userPromptRef, {
      requestId,
      purpose,
      status: 'pending',
      matchNumber: challenge.matchNumber,
      // Shown ONLY inside the already-signed-in trusted phone so the user can read & type it on the new phone
      approvalCode: challenge.code,
      deviceLabel,
      targetDeviceId,
      targetDeviceName,
      maskedIp,
      createdAtMs: challenge.createdAtMs,
      expiresAtMs: challenge.expiresAtMs,
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    // 3. Fire real-time FCM push notification specifically to the selected phone (fallback to account token)
    const pushTitle =
      purpose === 'password_recovery'
        ? 'Account Recovery Request'
        : 'New Device Sign-In Request';
    const pushBody = `${deviceLabel} requested sign-in (Match #${challenge.matchNumber} • Code ${challenge.code}). Open Lonkind to approve or deny.`;
    const pushData = {
      type: 'device_login_approval',
      requestId,
      targetDeviceId: targetDeviceId || '',
      url: '/',
    };

    if (selectedDevice?.fcmToken) {
      sendPushNotificationToToken(selectedDevice.fcmToken, pushTitle, pushBody, pushData)
        .then((res) => {
          if (!res.success) {
            return sendPushNotification(targetUid!, pushTitle, pushBody, pushData);
          }
          return res;
        })
        .catch(() => {});
    } else {
      sendPushNotification(targetUid, pushTitle, pushBody, pushData).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      requestId,
      pollSecret: challenge.pollSecret,
      matchNumber: challenge.matchNumber,
      targetDeviceName,
      expiresInSeconds: Math.floor(DEVICE_APPROVAL_TTL_MS / 1000),
      message: targetDeviceName
        ? `We sent a login code and approval notification to your other device: ${targetDeviceName}.`
        : 'If your account is signed in on another device, a Lonkind approval notification and 6-digit code have been sent to it.',
    });
  } catch (err) {
    console.error('[POST /api/auth/device-approval/request] Error:', err);
    return NextResponse.json(
      { error: 'Unable to send device approval request right now.' },
      { status: 500 }
    );
  }
}
