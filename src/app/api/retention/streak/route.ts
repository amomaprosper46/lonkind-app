import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  checkRateLimit,
  rateLimitExceededResponse,
} from '@/lib/security-shield';
import {
  computeCreatorLevel,
  computeNextCheckInState,
  DAILY_MISSIONS,
  getPreviousUtcDayKey,
  getUtcDayKey,
  type DailyMissionId,
} from '@/lib/daily-streaks';

export const dynamic = 'force-dynamic';

async function authenticateUid(req: NextRequest): Promise<string | null> {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
    return decoded.uid;
  } catch {
    return null;
  }
}

function buildClientPayload(data: Record<string, any> | undefined, now = new Date()) {
  const today = getUtcDayKey(now);
  const yesterday = getPreviousUtcDayKey(now);
  const lastDay = data?.lastCheckInDay ? String(data.lastCheckInDay) : null;
  const rawStreak = Math.max(0, Number(data?.currentStreak || 0));
  // Effective displayed streak stays alive if checked in today or yesterday, otherwise 0
  const effectiveStreak = lastDay === today || lastDay === yesterday ? rawStreak : 0;
  const longestStreak = Math.max(effectiveStreak, Number(data?.longestStreak || 0));
  const totalXp = Math.max(0, Number(data?.totalXp || 0));
  const level = computeCreatorLevel(totalXp);
  const checkedInToday = lastDay === today;
  const claimedToday: DailyMissionId[] =
    data?.claimedMissionsDay === today && Array.isArray(data?.claimedMissionsToday)
      ? (data.claimedMissionsToday as DailyMissionId[])
      : [];
  if (checkedInToday && !claimedToday.includes('check_in')) {
    claimedToday.push('check_in');
  }

  return {
    today,
    currentStreak: effectiveStreak,
    longestStreak,
    totalXp,
    level,
    checkedInToday,
    unlockedBadges: Array.isArray(data?.unlockedBadges) ? data.unlockedBadges : [],
    missions: DAILY_MISSIONS.map((m) => ({
      ...m,
      claimed: claimedToday.includes(m.id),
    })),
  };
}

/**
 * GET /api/retention/streak
 * Returns the signed-in user's live Daily Streak, Creator Level, XP, and Daily Missions.
 */
export async function GET(req: NextRequest) {
  const uid = await authenticateUid(req);
  if (!uid) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  try {
    const snap = await adminDb.collection('user_retention').doc(uid).get();
    return NextResponse.json({
      success: true,
      ...buildClientPayload(snap.exists ? snap.data() : undefined),
    });
  } catch (err) {
    console.error('[GET /api/retention/streak] Error:', err);
    return NextResponse.json({ error: 'Unable to load daily streak right now.' }, { status: 500 });
  }
}

/**
 * POST /api/retention/streak
 * Actions:
 *  - { action: 'check_in' } -> Atomic 1-per-UTC-day streak check-in + XP + badge award
 *  - { action: 'claim_mission', missionId } -> Atomic 1-per-UTC-day mission XP award
 */
export async function POST(req: NextRequest) {
  const uid = await authenticateUid(req);
  if (!uid) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const rl = checkRateLimit({
    namespace: 'retention_streak',
    key: uid,
    maxRequests: 30,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds);
  }

  const body = await req.json().catch(() => null);
  const action = String(body?.action || 'check_in').trim();
  const retRef = adminDb.collection('user_retention').doc(uid);
  const userRef = adminDb.collection('users').doc(uid);

  try {
    if (action === 'check_in') {
      const outcome = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(retRef);
        const prev = snap.exists ? snap.data() : undefined;
        const result = computeNextCheckInState(prev);
        const level = computeCreatorLevel(result.nextState.totalXp);

        if (!result.alreadyCheckedIn) {
          tx.set(
            retRef,
            {
              uid,
              ...result.nextState,
              creatorLevel: level.level,
              creatorLevelTitle: level.title,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
          tx.set(
            userRef,
            {
              streakDays: result.nextState.currentStreak,
              creatorXp: result.nextState.totalXp,
              creatorLevelTitle: level.title,
            },
            { merge: true }
          );
        }

        return result;
      });

      return NextResponse.json({
        success: true,
        alreadyCheckedIn: outcome.alreadyCheckedIn,
        xpAwarded: outcome.xpAwarded,
        unlockedBadge: outcome.unlockedBadge,
        ...buildClientPayload(outcome.nextState),
      });
    }

    if (action === 'claim_mission') {
      const missionId = String(body?.missionId || '').trim() as DailyMissionId;
      const spec = DAILY_MISSIONS.find((m) => m.id === missionId);
      if (!spec || spec.id === 'check_in') {
        return NextResponse.json({ error: 'Invalid daily mission.' }, { status: 400 });
      }

      const today = getUtcDayKey();
      const outcome = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(retRef);
        const prev = snap.exists ? snap.data() || {} : {};
        const prevClaimed: DailyMissionId[] =
          prev.claimedMissionsDay === today && Array.isArray(prev.claimedMissionsToday)
            ? [...prev.claimedMissionsToday]
            : [];

        if (prevClaimed.includes(missionId)) {
          return { alreadyClaimed: true, xpAwarded: 0, state: prev };
        }

        const nextClaimed = Array.from(new Set<DailyMissionId>([...prevClaimed, missionId]));
        const nextTotalXp = Math.max(0, Number(prev.totalXp || 0)) + spec.xpReward;
        const level = computeCreatorLevel(nextTotalXp);

        const nextState = {
          ...prev,
          uid,
          totalXp: nextTotalXp,
          claimedMissionsDay: today,
          claimedMissionsToday: nextClaimed,
          creatorLevel: level.level,
          creatorLevelTitle: level.title,
        };

        tx.set(
          retRef,
          {
            ...nextState,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        tx.set(
          userRef,
          {
            creatorXp: nextTotalXp,
            creatorLevelTitle: level.title,
          },
          { merge: true }
        );

        return { alreadyClaimed: false, xpAwarded: spec.xpReward, state: nextState };
      });

      return NextResponse.json({
        success: true,
        alreadyClaimed: outcome.alreadyClaimed,
        xpAwarded: outcome.xpAwarded,
        ...buildClientPayload(outcome.state),
      });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    console.error('[POST /api/retention/streak] Error:', err);
    return NextResponse.json({ error: 'Unable to update daily streak.' }, { status: 500 });
  }
}
