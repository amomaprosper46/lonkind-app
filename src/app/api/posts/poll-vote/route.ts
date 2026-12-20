import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { checkRateLimit } from '@/lib/security-shield';
import type { FeedPollData } from '@/lib/post-polls';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!adminAuth || !adminDb) {
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;

    const rl = checkRateLimit({
      namespace: 'poll_vote_uid',
      key: uid,
      maxRequests: 30,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Slow down a moment before voting again.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const postId = typeof body.postId === 'string' ? body.postId.trim() : '';
    const optionId = typeof body.optionId === 'string' ? body.optionId.trim() : '';
    if (!postId || !optionId) {
      return NextResponse.json({ error: 'Missing postId or optionId.' }, { status: 400 });
    }

    const postRef = adminDb.collection('posts').doc(postId);
    const voteRef = postRef.collection('poll_votes').doc(uid);

    type PollVoteTxResult =
      | { ok: true; poll: FeedPollData; selectedOptionId: string }
      | { ok: false; status: number; error: string; selectedOptionId?: string; poll?: FeedPollData };

    const result: PollVoteTxResult = await adminDb.runTransaction(async (tx: any): Promise<PollVoteTxResult> => {
      const [postSnap, existingVoteSnap] = await Promise.all([
        tx.get(postRef),
        tx.get(voteRef),
      ]);

      if (!postSnap.exists) {
        return { ok: false, status: 404, error: 'Post not found.' };
      }

      const postData = postSnap.data() || {};
      const poll = postData.poll as FeedPollData | undefined;
      if (!poll || !Array.isArray(poll.options)) {
        return { ok: false, status: 400, error: 'This post does not contain a poll.' };
      }

      if (existingVoteSnap.exists) {
        return {
          ok: false,
          status: 409,
          error: 'You already voted on this poll.',
          selectedOptionId: String(existingVoteSnap.data()?.optionId || ''),
          poll,
        };
      }

      const targetIndex = poll.options.findIndex((o) => o.id === optionId);
      if (targetIndex < 0) {
        return { ok: false, status: 400, error: 'Invalid poll option.' };
      }

      const nextOptions = poll.options.map((opt, idx) =>
        idx === targetIndex
          ? { ...opt, votes: Math.max(0, Number(opt.votes || 0)) + 1 }
          : { ...opt, votes: Math.max(0, Number(opt.votes || 0)) }
      );
      const nextTotal = nextOptions.reduce((sum, o) => sum + o.votes, 0);
      const updatedPoll: FeedPollData = {
        question: String(poll.question || ''),
        options: nextOptions,
        totalVotes: nextTotal,
      };

      tx.update(postRef, { poll: updatedPoll });
      tx.set(voteRef, {
        uid,
        optionId,
        votedAt: FieldValue.serverTimestamp(),
      });

      return { ok: true, poll: updatedPoll, selectedOptionId: optionId };
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          ...(result.selectedOptionId ? { selectedOptionId: result.selectedOptionId } : {}),
          ...(result.poll ? { poll: result.poll } : {}),
        },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      poll: result.poll,
      selectedOptionId: result.selectedOptionId,
    });
  } catch (err: any) {
    console.error('[Poll Vote API] Error:', err);
    return NextResponse.json({ error: 'Failed to submit vote.' }, { status: 500 });
  }
}
