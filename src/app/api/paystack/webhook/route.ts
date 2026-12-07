import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb as db } from '@/lib/firebase-admin';
import crypto from 'crypto';
import {
  buildIdempotencyKey,
  commitDoubleEntryJournalInTx,
  DoubleEntryLeg,
} from '@/lib/ledger';
import { settleCoinPurchaseWithFirstTimeBonus } from '@/lib/first-purchase-bonus';
import { CURRENCY_RATE_PER_COIN } from '@/lib/monetization-regions';
import {
  getClientIp,
  verifyWebhookSignatureTimingSafe,
  writeSecurityAuditLog,
} from '@/lib/security-shield';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';

/**
 * POST: Paystack Webhook Handler (ACID Double-Entry Ledger, Timing-Safe HMAC)
 */
export async function POST(req: NextRequest) {
  try {
    if (!PAYSTACK_SECRET_KEY || PAYSTACK_SECRET_KEY.includes('xxxxxxx')) {
      return NextResponse.json({ error: 'Paystack webhook not configured' }, { status: 503 });
    }

    const rawBody = await req.text();
    const signature = req.headers.get('x-paystack-signature') || '';

    const expectedSig = crypto
      .createHmac('sha512', PAYSTACK_SECRET_KEY)
      .update(rawBody)
      .digest('hex');

    if (!signature || !verifyWebhookSignatureTimingSafe(signature, expectedSig)) {
      console.warn('[Paystack Webhook] Invalid signature — request rejected');
      await writeSecurityAuditLog({
        action: 'webhook_signature_rejected',
        ipAddress: getClientIp(req),
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: '/api/paystack/webhook', hasHeader: Boolean(signature) },
      });
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const { event, data } = payload;

    if (!data?.reference) {
      return NextResponse.json({ received: true });
    }

    const webhookLogRef = db.collection('webhookLogs').doc(`ps_${data.reference}_${event}`);

    // =========================================================================
    // CASE 1: COIN PURCHASE (`charge.success`)
    // =========================================================================
    if (event === 'charge.success' && data?.status === 'success') {
      const reference = String(data.reference);
      const meta = data.metadata || {};
      let userId = meta.userId;
      let numCoins = Number(meta.coinAmount || meta.coins || 0);
      const amountPaid = Number(data.amount || 0) / 100;
      const currency = (data.currency || 'NGN').toUpperCase();

      if (!userId || !numCoins) {
        const pendingSnap = await db.collection('transactions').doc(reference).get();
        if (pendingSnap.exists) {
          const p = pendingSnap.data() || {};
          if (!userId && p.userId) userId = p.userId;
          if (!numCoins && p.coinsAdded) numCoins = Number(p.coinsAdded);
        }
      }

      if (userId && numCoins > 0) {
        const rate = CURRENCY_RATE_PER_COIN[currency] || CURRENCY_RATE_PER_COIN.NGN;
        const expectedMinAmount = Number((numCoins * rate * 0.55).toFixed(2));
        if (amountPaid + 0.01 < expectedMinAmount) {
          console.error(
            `[Paystack Webhook] Price tamper rejected for ${userId}: paid ${currency} ${amountPaid}, expected minimum ${expectedMinAmount} for ${numCoins} coins.`
          );
          await writeSecurityAuditLog({
            action: 'webhook_amount_mismatch_blocked',
            actorUid: String(userId),
            ipAddress: getClientIp(req),
            userAgent: req.headers.get('user-agent') || '',
            status: 'blocked',
            details: { endpoint: '/api/paystack/webhook', reference, currency, amountPaid, expectedMinAmount, numCoins },
          });
          return NextResponse.json({ error: 'Payment amount mismatch' }, { status: 400 });
        }

        await settleCoinPurchaseWithFirstTimeBonus(db, {
          gateway: 'paystack',
          providerTransactionId: String(data.id || reference),
          reference,
          userId,
          baseCoins: numCoins,
          amountPaid,
          currency,
          purpose: 'coin_purchase',
          source: 'paystack_webhook',
          webhookLogDocId: `ps_${data.reference}_${event}`,
          webhookEvent: event,
        });
      }

      return NextResponse.json({ received: true, credited: true });
    }

    const payoutId = String(data.reference).replace(/_exec$/, '');
    const payoutRef = db.collection('payoutRequests').doc(payoutId);
    const mirrorPayoutRef = db.collection('payout_requests').doc(payoutId);

    if (event === 'transfer.success') {
      await db.runTransaction(async (tx) => {
        const [webhookSnap, payoutSnap, mirrorSnap] = await Promise.all([
          tx.get(webhookLogRef),
          tx.get(payoutRef),
          tx.get(mirrorPayoutRef),
        ]);
        if (webhookSnap.exists || !payoutSnap.exists) return;

        const payoutData = payoutSnap.data()!;
        if (payoutData.status === 'completed') return;

        const userRef = db.collection('users').doc(payoutData.userId);
        const diamondAmount = Number(payoutData.diamondAmount || 0);
        const idempotencyKey = buildIdempotencyKey('payout_settled_ps', payoutId);
        const settleIdemSnap = await tx.get(db.collection('ledger_idempotency').doc(idempotencyKey));

        if (diamondAmount > 0 && !settleIdemSnap.exists) {
          const legs: DoubleEntryLeg[] = [
            {
              accountId: 'LONKIND_PAYOUT_ESCROW_DIAMONDS',
              accountKind: 'SYSTEM_ESCROW',
              asset: 'DIAMONDS',
              direction: 'DEBIT',
              amount: diamondAmount,
              balanceBefore: diamondAmount,
              balanceAfter: 0,
            },
            {
              accountId: 'EXTERNAL_GATEWAY_PAYSTACK',
              accountKind: 'EXTERNAL_GATEWAY',
              asset: 'DIAMONDS',
              direction: 'CREDIT',
              amount: diamondAmount,
              balanceBefore: 0,
              balanceAfter: diamondAmount,
            },
          ];

          commitDoubleEntryJournalInTx(db, tx, {
            journalType: 'PAYOUT_SETTLED',
            idempotencyKey,
            reference: payoutId,
            actorUid: payoutData.userId,
            description: `Paystack transfer settled for payout ${payoutId}`,
            legs,
            metadata: { transferCode: data.transfer_code || null, event },
          });
        }

        tx.set(webhookLogRef, {
          event,
          reference: data.reference,
          processedAt: FieldValue.serverTimestamp(),
        });

        const settledFields = {
          status: 'completed',
          paystackTransferCode: data.transfer_code || payoutData.paystackTransferCode || null,
          webhookConfirmedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        tx.update(payoutRef, settledFields);
        if (mirrorSnap.exists) {
          tx.update(mirrorPayoutRef, settledFields);
        }

        const notifRef = userRef.collection('notifications').doc();
        tx.set(notifRef, {
          type: 'payout_approved',
          amount: payoutData.amount,
          currency: payoutData.currency || 'NGN',
          timestamp: FieldValue.serverTimestamp(),
          read: false,
        });
      });
    } else if (event === 'transfer.failed' || event === 'transfer.reversed') {
      const terminalStatus = event === 'transfer.reversed' ? 'reversed' : 'failed';
      await db.runTransaction(async (tx) => {
        const [webhookSnap, payoutSnap, mirrorSnap] = await Promise.all([
          tx.get(webhookLogRef),
          tx.get(payoutRef),
          tx.get(mirrorPayoutRef),
        ]);
        if (webhookSnap.exists || !payoutSnap.exists) return;

        const payoutData = payoutSnap.data()!;
        // Guard against double-refund if already failed/reversed/rejected
        if (['failed', 'reversed', 'rejected', 'cancelled'].includes(payoutData.status)) return;

        const userRef = db.collection('users').doc(payoutData.userId);
        const userSnap = await tx.get(userRef);
        const diamondsBefore = Number(userSnap.data()?.diamonds || 0);
        const refundDiamonds = Number(payoutData.diamondAmount || 0);
        const diamondsAfter = diamondsBefore + refundDiamonds;
        const idempotencyKey = buildIdempotencyKey('payout_refund_ps', payoutId);
        const refundIdemSnap = await tx.get(db.collection('ledger_idempotency').doc(idempotencyKey));

        if (refundDiamonds > 0 && !refundIdemSnap.exists) {
          const legs: DoubleEntryLeg[] = [
            {
              accountId: 'LONKIND_PAYOUT_ESCROW_DIAMONDS',
              accountKind: 'SYSTEM_ESCROW',
              asset: 'DIAMONDS',
              direction: 'DEBIT',
              amount: refundDiamonds,
              balanceBefore: refundDiamonds,
              balanceAfter: 0,
            },
            {
              accountId: payoutData.userId,
              accountKind: 'USER',
              asset: 'DIAMONDS',
              direction: 'CREDIT',
              amount: refundDiamonds,
              balanceBefore: diamondsBefore,
              balanceAfter: diamondsAfter,
            },
          ];

          commitDoubleEntryJournalInTx(db, tx, {
            journalType: 'PAYOUT_REFUND',
            idempotencyKey,
            reference: payoutId,
            actorUid: payoutData.userId,
            description: `Paystack transfer ${terminalStatus} — refunded ${refundDiamonds} diamonds`,
            legs,
            metadata: { reason: data.reason || event, event, terminalStatus },
          });
        }

        tx.set(webhookLogRef, {
          event,
          reference: data.reference,
          processedAt: FieldValue.serverTimestamp(),
        });

        const failFields = {
          status: terminalStatus,
          failureReason:
            data.reason ||
            (terminalStatus === 'reversed'
              ? 'Transfer was reversed by the receiving bank.'
              : 'Transfer could not be completed by Paystack.'),
          webhookFailedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        tx.update(payoutRef, failFields);
        if (mirrorSnap.exists) {
          tx.update(mirrorPayoutRef, failFields);
        }

        tx.update(userRef, {
          diamonds: diamondsAfter,
          updatedAt: FieldValue.serverTimestamp(),
        });

        const notifRef = userRef.collection('notifications').doc();
        tx.set(notifRef, {
          type: 'payout_rejected',
          amount: payoutData.amount,
          currency: payoutData.currency || 'NGN',
          reason:
            terminalStatus === 'reversed'
              ? 'Your bank reversed this transfer. Your full Diamond balance has been refunded.'
              : 'Payment gateway declined the transfer. Your diamonds have been refunded.',
          timestamp: FieldValue.serverTimestamp(),
          read: false,
        });
      });
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error('[Paystack Webhook] Error:', error);
    return NextResponse.json({ received: true, error: 'Processing error' });
  }
}
