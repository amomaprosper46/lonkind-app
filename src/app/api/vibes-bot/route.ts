import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  verifyWebhookSignatureTimingSafe,
  writeSecurityAuditLog,
} from '@/lib/security-shield';
import {
  evaluateVibesBotQuota,
  type VibesBotStateDoc,
  type VibesCategory,
  type VibesFormat,
} from '@/lib/vibes-bot-policy';
import { runVibesContentBot } from '@/ai/flows/vibes-content-bot';

export const dynamic = 'force-dynamic';

async function authorizeVibesRequest(req: NextRequest): Promise<
  | { authorized: true; trigger: 'cron' | 'admin'; actorUid: string }
  | { authorized: false; status: 401 | 403; error: string }
> {
  const cronSecret = process.env.CRON_SECRET || '';
  const authHeader = req.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (cronSecret && bearer && verifyWebhookSignatureTimingSafe(bearer, cronSecret)) {
    return { authorized: true, trigger: 'cron', actorUid: 'system_cron' };
  }

  const adminCheck = await verifySuperAdminRequest(req);
  if (adminCheck.authorized) {
    return { authorized: true, trigger: 'admin', actorUid: adminCheck.uid };
  }

  return {
    authorized: false,
    status: adminCheck.status,
    error: adminCheck.error,
  };
}

/**
 * GET /api/vibes-bot
 * Returns daily quota state & recent run logs for Super Admin Studio.
 */
export async function GET(req: NextRequest) {
  const adminCheck = await verifySuperAdminRequest(req);
  if (!adminCheck.authorized) {
    return NextResponse.json({ error: adminCheck.error }, { status: adminCheck.status });
  }

  try {
    const [stateSnap, logsSnap] = await Promise.all([
      adminDb.collection('platform_settings').doc('vibes_bot_state').get(),
      adminDb
        .collection('vibes_bot_logs')
        .orderBy('timestamp', 'desc')
        .limit(12)
        .get(),
    ]);

    const stateData = (stateSnap.exists ? stateSnap.data() : {}) as VibesBotStateDoc;
    const quota = evaluateVibesBotQuota(stateData);
    const logs = logsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        timestampMs: data?.timestamp?.toDate?.()?.getTime?.() || null,
      };
    });

    return NextResponse.json({
      success: true,
      quota,
      lastCategory: stateData.lastCategory || null,
      logs,
    });
  } catch (err: any) {
    console.error('[GET /api/vibes-bot] error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to load Vibes Bot status.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/vibes-bot
 * Publishes a social entertainment/pop-culture post via Lonkind Vibes (@lonkindvibes).
 * Strictly gated by Super Admin Firebase Auth OR `Authorization: Bearer <CRON_SECRET>`.
 */
export async function POST(req: NextRequest) {
  const ipAddress = getClientIp(req);
  const authResult = await authorizeVibesRequest(req);
  if (!authResult.authorized) {
    return NextResponse.json({ error: authResult.error }, { status: authResult.status });
  }

  const rl = checkRateLimit({
    namespace: 'vibes_bot',
    key: `${authResult.actorUid}:${ipAddress}`,
    ...RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const category = (typeof body?.category === 'string' ? body.category : 'auto') as VibesCategory;
    const format = (typeof body?.format === 'string' ? body.format : 'auto') as VibesFormat;
    // Cron triggers strictly respect cooldown & daily cap; only Super Admin can pass force=true
    const force = authResult.trigger === 'admin' && body?.force === true;

    // Optional quota setting updates from Admin Studio
    if (
      authResult.trigger === 'admin' &&
      (typeof body?.maxDailyPosts === 'number' || typeof body?.cooldownMinutes === 'number')
    ) {
      const patch: Record<string, number> = {};
      if (typeof body.maxDailyPosts === 'number') {
        patch.maxDailyPosts = Math.max(1, Math.min(20, Math.round(body.maxDailyPosts)));
      }
      if (typeof body.cooldownMinutes === 'number') {
        patch.cooldownMinutes = Math.max(0, Math.min(720, Math.round(body.cooldownMinutes)));
      }
      await adminDb
        .collection('platform_settings')
        .doc('vibes_bot_state')
        .set(patch, { merge: true });
    }

    const result = await runVibesContentBot({
      category,
      format,
      force,
      trigger: authResult.trigger,
      actorUid: authResult.actorUid,
    });

    await writeSecurityAuditLog({
      action: 'vibes_bot_published',
      actorUid: authResult.actorUid,
      ipAddress,
      userAgent: req.headers.get('user-agent') || '',
      status: 'success',
      details: {
        postId: result.postId,
        category: result.category,
        format: result.format,
        trigger: authResult.trigger,
      },
    }).catch(() => {});

    return NextResponse.json(result);
  } catch (err: any) {
    const message = err?.message || 'Lonkind Vibes Bot failed.';
    const isQuotaBlock =
      message.includes('Daily limit reached') || message.includes('Cooldown active');
    return NextResponse.json(
      { error: message },
      { status: isQuotaBlock ? 429 : 500 }
    );
  }
}
