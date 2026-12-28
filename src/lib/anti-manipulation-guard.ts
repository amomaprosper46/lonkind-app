import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import { isAutomatedBotUserAgent } from '@/lib/ad-viewability-guard';
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

/**
 * ============================================================================
 * LONKIND ANTI-MANIPULATION & ANTI-THIRD-PARTY ENGAGEMENT GUARD
 * Enforces Lonkind Technologies' "Genuine Interest-Based Reach & Zero
 * Follower-Selling" policy across follow, like, and view APIs:
 * 1. Verified Firebase Auth Bearer token + Firebase App Check verification
 * 2. Automated bot / headless script / external SMM client blocking
 * 3. Strict per-user sliding-window rate limits per engagement type
 * 4. Abnormal follow/unfollow spike detection, auto-throttling & immutable
 *    `security_audit_logs` reporting for Super-Admin (`mow`) review
 * ============================================================================
 */

export type EngagementGuardType = 'follow' | 'like' | 'view';

const FOLLOW_SPIKE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const FOLLOW_SPIKE_HOURLY_MS = 60 * 60 * 1000; // 1 hour
const FOLLOW_SPIKE_MAX_10MIN = 15; // 15 follow/unfollow ops in 10 min triggers auto-throttle
const FOLLOW_SPIKE_MAX_HOURLY = 40; // 40 follow/unfollow ops in 1 hr triggers auto-throttle
const FOLLOW_THROTTLE_COOLDOWN_MS = 30 * 60 * 1000; // 30-minute automatic cooldown

const ENGAGEMENT_RATE_LIMITS: Record<
  EngagementGuardType,
  { maxRequests: number; windowMs: number }
> = {
  follow: { maxRequests: 15, windowMs: 10 * 60 * 1000 },
  like: { maxRequests: 40, windowMs: 60 * 1000 },
  view: { maxRequests: 120, windowMs: 60 * 1000 },
};

const SCRIPT_CLIENT_UA_RE =
  /(python-requests|python-urllib|axios\/|node-fetch|got\/|okhttp|curl\/|wget\/|postmanruntime|insomnia|scrapy|httpclient|java\/|go-http-client|libwww-perl|aiohttp|playwright|puppeteer|selenium|headlesschrome|phantomjs)/i;

export function isUnauthorizedAutomationUserAgent(userAgent: string): boolean {
  if (!userAgent || !userAgent.trim()) return true;
  return isAutomatedBotUserAgent(userAgent) || SCRIPT_CLIENT_UA_RE.test(userAgent);
}

async function isSuperAdminAccount(
  uid: string,
  decodedToken: Record<string, any>
): Promise<{ isSuperAdmin: boolean; handle: string | null }> {
  if (decodedToken?.superAdmin === true || decodedToken?.role === 'super_admin') {
    return { isSuperAdmin: true, handle: null };
  }
  const userSnap = await adminDb.collection('users').doc(uid).get().catch(() => null);
  const data = userSnap?.exists ? userSnap.data() : null;
  const handle = typeof data?.handle === 'string' ? data.handle : null;
  const isAdmin = Boolean(
    data?.role === 'super_admin' ||
      data?.isAdmin === true ||
      (handle && handle.toLowerCase() === 'mow')
  );
  return { isSuperAdmin: isAdmin, handle };
}

export interface EngagementGuardResult {
  ok: true;
  uid: string;
  isSuperAdmin: boolean;
  actorHandle: string | null;
}

/**
 * Protects follow, like, and view API endpoints behind:
 * - Verified Firebase Auth Bearer token
 * - Firebase App Check verification
 * - Automated bot / external script blocking
 * - Per-user rate limiting + abnormal follow-spike auto-throttling
 */
export async function guardEngagementEndpoint(
  req: NextRequest,
  endpointName: string,
  kind: EngagementGuardType
): Promise<EngagementGuardResult | { ok: false; response: NextResponse }> {
  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || '';

  // 1. Block external automated scripts, headless browsers & SMM bots
  if (isUnauthorizedAutomationUserAgent(userAgent)) {
    await writeSecurityAuditLog({
      action: 'unauthorized_automation_blocked',
      actorUid: 'anonymous',
      ipAddress: clientIp,
      userAgent,
      status: 'blocked',
      details: {
        endpoint: endpointName,
        kind,
        reason: 'BOT_USER_AGENT',
      },
    });
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            'Automated scripts and unauthorized third-party tools are prohibited on Lonkind.',
          code: 'AUTOMATION_BLOCKED',
        },
        { status: 403 }
      ),
    };
  }

  // 2. Verify Firebase App Check
  const appCheck = await verifyAppCheckRequest(req, endpointName);
  if (!appCheck.ok) return appCheck;

  // 3. Require verified Firebase Auth ID token
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Valid Lonkind account authentication is required.' },
        { status: 401 }
      ),
    };
  }

  let decoded: any;
  try {
    decoded = await adminAuth.verifyIdToken(bearer);
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Session expired or invalid authentication token.' },
        { status: 401 }
      ),
    };
  }

  const uid = String(decoded.uid || '');
  if (!uid) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Invalid user identity.' }, { status: 401 }),
    };
  }

  const { isSuperAdmin, handle } = await isSuperAdminAccount(uid, decoded);

  // Never throttle mow super-admin
  if (isSuperAdmin) {
    return { ok: true, uid, isSuperAdmin: true, actorHandle: handle };
  }

  // 4. Sliding-window rate limit per user
  const preset = ENGAGEMENT_RATE_LIMITS[kind];
  const rl = checkRateLimit({
    namespace: `engagement_${kind}`,
    key: uid,
    maxRequests: preset.maxRequests,
    windowMs: preset.windowMs,
  });

  if (!rl.allowed) {
    await writeSecurityAuditLog({
      action: kind === 'follow' ? 'abnormal_follow_spike' : 'rate_limit_exceeded',
      actorUid: uid,
      actorHandle: handle,
      ipAddress: clientIp,
      userAgent,
      status: 'blocked',
      details: {
        endpoint: endpointName,
        kind,
        reason: 'ENGAGEMENT_RATE_LIMIT_EXCEEDED',
      },
    });
    return {
      ok: false,
      response: rateLimitExceededResponse(rl.retryAfterSeconds),
    };
  }

  // 5. Persistent Abnormal Follow-Spike Detection & Auto-Throttle in Firestore
  if (kind === 'follow') {
    const spikeResult = await checkAndRecordFollowVelocity({
      uid,
      actorHandle: handle,
      ipAddress: clientIp,
      userAgent,
      endpointName,
    });
    if (!spikeResult.allowed) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error:
              'Unusual follow activity detected. Your follow actions are temporarily paused to protect genuine community engagement.',
            code: 'FOLLOW_SPIKE_THROTTLED',
            retryAfterSeconds: spikeResult.retryAfterSeconds,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(spikeResult.retryAfterSeconds) },
          }
        ),
      };
    }
  }

  return { ok: true, uid, isSuperAdmin: false, actorHandle: handle };
}

/**
 * Atomically tracks follow/unfollow velocity in server-only `engagement_velocity/{uid}`.
 * Flags and auto-throttles accounts showing abnormal follow-spike behavior and logs
 * suspicious activity to `security_audit_logs` for `mow`'s Admin Dashboard.
 */
export async function checkAndRecordFollowVelocity(params: {
  uid: string;
  actorHandle: string | null;
  ipAddress: string;
  userAgent: string;
  endpointName: string;
}): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const velocityRef = adminDb.collection('engagement_velocity').doc(params.uid);
  const userRef = adminDb.collection('users').doc(params.uid);
  const nowMs = Date.now();

  let blocked = false;
  let retryAfterSeconds = 60;
  let spikeReason = '';
  let tenMinCount = 0;
  let hourCount = 0;

  try {
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(velocityRef);
      const data = snap.exists ? snap.data() || {} : {};
      const throttleUntilMs = Number(data.throttleUntilMs || 0);

      if (throttleUntilMs > nowMs) {
        blocked = true;
        retryAfterSeconds = Math.max(1, Math.ceil((throttleUntilMs - nowMs) / 1000));
        spikeReason = 'ACTIVE_FOLLOW_THROTTLE_COOLDOWN';
        return;
      }

      const rawTimestamps: number[] = Array.isArray(data.followTimestamps)
        ? data.followTimestamps.filter((t: any) => typeof t === 'number' && nowMs - t < FOLLOW_SPIKE_HOURLY_MS)
        : [];

      const recent10Min = rawTimestamps.filter((t) => nowMs - t < FOLLOW_SPIKE_WINDOW_MS);
      tenMinCount = recent10Min.length + 1;
      hourCount = rawTimestamps.length + 1;

      if (recent10Min.length >= FOLLOW_SPIKE_MAX_10MIN || rawTimestamps.length >= FOLLOW_SPIKE_MAX_HOURLY) {
        blocked = true;
        const nextThrottleUntil = nowMs + FOLLOW_THROTTLE_COOLDOWN_MS;
        retryAfterSeconds = Math.ceil(FOLLOW_THROTTLE_COOLDOWN_MS / 1000);
        spikeReason =
          recent10Min.length >= FOLLOW_SPIKE_MAX_10MIN
            ? 'ABNORMAL_FOLLOW_BURST_10MIN'
            : 'ABNORMAL_FOLLOW_VOLUME_1HR';

        tx.set(
          velocityRef,
          {
            uid: params.uid,
            followTimestamps: rawTimestamps,
            throttleUntilMs: nextThrottleUntil,
            spikeCount: FieldValue.increment(1),
            lastSpikeReason: spikeReason,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        // Flag user document for admin visibility (protected field, server-only write)
        tx.set(
          userRef,
          {
            velocityFlagged: true,
            lastVelocityFlagAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return;
      }

      tx.set(
        velocityRef,
        {
          uid: params.uid,
          followTimestamps: [...rawTimestamps, nowMs],
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });
  } catch (err) {
    console.warn('[AntiManipulationGuard] Velocity check warning:', err);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (blocked) {
    await writeSecurityAuditLog({
      action: 'abnormal_follow_spike',
      actorUid: params.uid,
      actorHandle: params.actorHandle,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      status: 'blocked',
      details: {
        endpoint: params.endpointName,
        reason: spikeReason,
        tenMinCount,
        hourCount,
        cooldownMinutes: Math.round(FOLLOW_THROTTLE_COOLDOWN_MS / 60000),
      },
    });
    return { allowed: false, retryAfterSeconds };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
