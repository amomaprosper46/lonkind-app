import { NextRequest, NextResponse } from 'next/server';
import { autonomousNewsReporter } from '@/ai/flows/news-reporter';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  verifyWebhookSignatureTimingSafe,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

export const dynamic = 'force-dynamic';

async function authorizeNewsReporterTrigger(
  req: NextRequest
): Promise<{ ok: true; actor: string; ip: string } | { ok: false; response: NextResponse }> {
  const ip = getClientIp(req);
  const cronSecret = process.env.CRON_SECRET || '';
  const authHeader = req.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  const isValidCron =
    Boolean(cronSecret && bearer) && verifyWebhookSignatureTimingSafe(bearer, cronSecret);

  let actor = 'system_cron';
  if (!isValidCron) {
    const adminCheck = await verifySuperAdminRequest(req);
    if (!adminCheck.authorized) {
      await writeSecurityAuditLog({
        action: 'rate_limit_exceeded',
        actorUid: 'anonymous',
        ipAddress: ip,
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: '/api/news-reporter', reason: adminCheck.error },
      }).catch(() => {});
      return {
        ok: false,
        response: NextResponse.json({ error: 'Unauthorized: Super-Admin or valid Cron secret required.' }, { status: adminCheck.status }),
      };
    }
    actor = adminCheck.uid;
  }

  const rl = checkRateLimit({
    namespace: 'admin_news_reporter',
    key: `${actor}:${ip}`,
    ...RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
  });
  if (!rl.allowed) {
    return { ok: false, response: rateLimitExceededResponse(rl.retryAfterSeconds) };
  }

  return { ok: true, actor, ip };
}

export async function POST(req: NextRequest) {
  const authz = await authorizeNewsReporterTrigger(req);
  if (!authz.ok) return authz.response;

  try {
    const result = await autonomousNewsReporter();
    return NextResponse.json({ success: true, message: 'Autonomous News Reporter published successfully!', ...result });
  } catch (error: any) {
    console.error('News reporter AI error:', error);
    return NextResponse.json(
      { error: error?.message || 'AI news reporter service failed.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const authz = await authorizeNewsReporterTrigger(req);
  if (!authz.ok) return authz.response;

  try {
    const result = await autonomousNewsReporter();
    return NextResponse.json({ success: true, message: 'Autonomous News Reporter published successfully via GET trigger!', ...result });
  } catch (error: any) {
    console.error('News reporter AI error:', error);
    return NextResponse.json(
      { error: error?.message || 'AI news reporter service failed.' },
      { status: 500 }
    );
  }
}
