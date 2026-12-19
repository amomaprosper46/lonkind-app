import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb as db } from '@/lib/firebase-admin';
import {
  buildIdempotencyKey,
  commitDoubleEntryJournalInTx,
  DoubleEntryLeg,
} from '@/lib/ledger';
import { settleCoinPurchaseWithFirstTimeBonus } from '@/lib/first-purchase-bonus';
import { CURRENCY_RATE_PER_COIN } from '@/lib/monetization-regions';
import {
  computeExtendedProExpiryMs,
  PRO_PLANS,
  resolveTimestampMs,
  type ProPlanId,
} from '@/lib/pro-membership';
import {
  getClientIp,
  verifyWebhookSignatureTimingSafe,
  writeSecurityAuditLog,
} from '@/lib/security-shield';
import { verifyAndActivateFlutterwaveAdPayment } from '@/lib/ad-flutterwave-verify';
import { buildPromoRedemptionDocId, normalizePromoCode } from '@/lib/promo-codes';

const FLW_SECRET_KEY = process.env.FLW_SECRET_KEY || process.env.FLUTTERWAVE_SECRET_KEY || '';
const FLW_WEBHOOK_HASH =
  process.env.FLW_WEBHOOK_HASH ||
  process.env.FLUTTERWAVE_SECRET_HASH ||
  process.env.FLW_SECRET_HASH ||
  '';

/**
 * POST: Flutterwave Webhook Handler (ACID Double-Entry Ledger, Fail-Closed)
 * Handles:
 *  - `charge.completed` for Coins (`flw_tx_*`), Lonkind Pro (`LONKIND_PRO_*`), and Ads Credits (`LONKIND_ADCRED_*`)
 *  - `transfer.completed` / `transfer.failed` / `transfer.reversed` for Creator Payouts
 */
export async function POST(req: NextRequest) {
  try {
    const verifHash = req.headers.get('verif-hash') || req.headers.get('verif_hash') || '';

    // Strict constant-time webhook signature verification (`crypto.timingSafeEqual`)
    if (
      !FLW_WEBHOOK_HASH ||
      !verifHash ||
      !verifyWebhookSignatureTimingSafe(verifHash, FLW_WEBHOOK_HASH)
    ) {
      console.warn('[Flutterwave Webhook] Missing or invalid verif-hash — request rejected');
      await writeSecurityAuditLog({
        action: 'webhook_signature_rejected',
        ipAddress: getClientIp(req),
        userAgent: req.headers.get('user-agent') || '',
        status: 'blocked',
        details: { endpoint: '/api/flutterwave/webhook', hasHeader: Boolean(verifHash) },
      });
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const payload = await req.json();
    const { event, data } = payload;

    if (!data?.reference && !data?.tx_ref && !data?.id) {
      return NextResponse.json({ received: true });
    }

    const rawTxRef = data.reference || data.tx_ref || String(data.id);
    const txRef = String(rawTxRef).replace(/_exec$/, '');
    const webhookLogRef = db.collection('webhookLogs').doc(`flw_${txRef}_${event}`);

    // =========================================================================
    // CASE 1: INCOMING PAYMENT (`charge.completed`)
    // =========================================================================
    if (event === 'charge.completed' && data?.status === 'successful') {
      // Fail-CLOSED server-to-server verification with Flutterwave API
      if (!FLW_SECRET_KEY || !data?.id) {
        console.error('[Flutterwave Webhook] Missing FLW_SECRET_KEY or transaction id for verify');
        return NextResponse.json({ error: 'Verification unavailable' }, { status: 503 });
      }

      let verifiedData: any;
      try {
        const vRes = await fetch(
          `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(data.id))}/verify`,
          {
            headers: { Authorization: `Bearer ${FLW_SECRET_KEY}` },
          }
        );
        const vJson = await vRes.json();
        if (!vRes.ok || vJson.status !== 'success' || vJson.data?.status !== 'successful') {
          return NextResponse.json({ error: 'Transaction verification failed' }, { status: 400 });
        }
        verifiedData = vJson.data;
      } catch (vErr) {
        console.error('[Flutterwave Webhook] Verify call failed (failing closed for retry):', vErr);
        return NextResponse.json({ error: 'Upstream verification unavailable' }, { status: 502 });
      }

      const verifiedTxRef = String(verifiedData.tx_ref || txRef);
      const paidAmount = Number(verifiedData.amount || 0);
      const paidCurrency = String(verifiedData.currency || 'NGN').toUpperCase();
      const flwTxId = String(verifiedData.id || data.id);

      // ── 1-AD. Direct Flutterwave Ad Campaign (`LONKIND_AD_*`) unified routing ──
      if (verifiedTxRef.startsWith('LONKIND_AD_')) {
        const adResult = await verifyAndActivateFlutterwaveAdPayment(flwTxId, verifiedTxRef);
        if (!adResult.success) {
          return NextResponse.json({ error: adResult.error }, { status: adResult.status });
        }
        return NextResponse.json({
          received: true,
          processed: 'direct_ad_campaign',
          campaignId: adResult.campaignId,
          alreadyProcessed: adResult.alreadyProcessed,
        });
      }

      // ── 1A. Lonkind Pro Membership fallback settlement ─────────────────────
      if (verifiedTxRef.startsWith('LONKIND_PRO_')) {
        const orderSnap = await db
          .collection('pro_subscriptions')
          .where('txRef', '==', verifiedTxRef)
          .limit(1)
          .get();

        if (!orderSnap.empty) {
          const orderDoc = orderSnap.docs[0];
          const orderData = orderDoc.data();
          const uid = String(orderData.uid || '');
          const planId = String(orderData.planId || 'pro_monthly') as ProPlanId;
          const plan = PRO_PLANS[planId] || PRO_PLANS.pro_monthly;
          const expectedAmount = Number(orderData.expectedAmount || 0);
          const expectedCurrency = String(orderData.currency || 'NGN').toUpperCase();

          if (uid && paidCurrency === expectedCurrency && paidAmount + 0.01 >= expectedAmount) {
            const userRef = db.collection('users').doc(uid);
            const revenueRef = db.collection('pro_revenue_ledger').doc(`flw_${flwTxId}`);
            const orderPromoCode = normalizePromoCode(orderData.promoCode);
            const promoRedemptionRef = orderPromoCode
              ? db.collection('promo_redemptions').doc(buildPromoRedemptionDocId(orderPromoCode, uid))
              : null;

            await db.runTransaction(async (tx) => {
              const [freshOrder, freshUser, freshRev, freshPromoSnap] = await Promise.all([
                tx.get(orderDoc.ref),
                tx.get(userRef),
                tx.get(revenueRef),
                promoRedemptionRef ? tx.get(promoRedemptionRef) : Promise.resolve(null),
              ]);
              if (freshOrder.data()?.status === 'active' || freshRev.exists) return;

              const existingExpiryMs = freshUser.exists
                ? resolveTimestampMs(freshUser.data()?.proExpiresAt)
                : null;
              const nextExpiryMs = computeExtendedProExpiryMs(existingExpiryMs, plan.durationDays);
              const expiresTs = Timestamp.fromMillis(nextExpiryMs);

              tx.update(userRef, {
                isPro: true,
                proTier: 'pro',
                proPlan: plan.id,
                proExpiresAt: expiresTs,
                proActivatedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              });
              tx.update(orderDoc.ref, {
                status: 'active',
                flutterwaveTransactionId: flwTxId,
                amountPaid: paidAmount,
                currencyPaid: paidCurrency,
                expiresAt: expiresTs,
                activatedAt: FieldValue.serverTimestamp(),
              });
              tx.set(revenueRef, {
                provider: 'flutterwave',
                transactionId: flwTxId,
                txRef: verifiedTxRef,
                orderId: orderDoc.id,
                uid,
                planId: plan.id,
                promoCode: orderPromoCode || null,
                originalAmount: Number(orderData.originalAmount || expectedAmount),
                amount: paidAmount,
                currency: paidCurrency,
                source: 'flutterwave_webhook',
                createdAt: FieldValue.serverTimestamp(),
              });
              if (promoRedemptionRef && orderPromoCode && !freshPromoSnap?.exists) {
                tx.set(promoRedemptionRef, {
                  code: orderPromoCode,
                  uid,
                  orderId: orderDoc.id,
                  planId: plan.id,
                  transactionId: flwTxId,
                  discountPercent: Number(orderData.promoDiscountPercent || 0),
                  originalAmount: Number(orderData.originalAmount || expectedAmount),
                  amountPaid: paidAmount,
                  currency: paidCurrency,
                  redeemedAt: FieldValue.serverTimestamp(),
                });
              }
              tx.set(webhookLogRef, {
                event,
                reference: verifiedTxRef,
                purpose: 'lonkind_pro',
                status: 'successful',
                processedAt: FieldValue.serverTimestamp(),
              });
            });
          }
        }
        return NextResponse.json({ received: true, purpose: 'lonkind_pro' });
      }

      // ── 1B. Ads Credit Wallet Top-Up fallback settlement ───────────────────
      if (verifiedTxRef.startsWith('LONKIND_ADCRED_')) {
        const topupSnap = await db
          .collection('ad_credit_topups')
          .where('txRef', '==', verifiedTxRef)
          .limit(1)
          .get();

        if (!topupSnap.empty) {
          const topupDoc = topupSnap.docs[0];
          const topupData = topupDoc.data();
          const uid = String(topupData.uid || '');
          const amountUsd = Number(Number(topupData.amountUsd || 0).toFixed(2));
          const expectedAmount = Number(topupData.expectedAmount || 0);
          const expectedCurrency = String(topupData.currency || 'USD').toUpperCase();

          if (uid && amountUsd > 0 && paidCurrency === expectedCurrency && paidAmount + 0.01 >= expectedAmount) {
            const userRef = db.collection('users').doc(uid);
            const ledgerRef = db.collection('ad_credit_ledger').doc(`topup_${flwTxId}`);
            const revRef = db.collection('ad_revenue_ledger').doc(`adcred_${flwTxId}`);

            await db.runTransaction(async (tx) => {
              const [freshTopup, freshUser, freshLedger] = await Promise.all([
                tx.get(topupDoc.ref),
                tx.get(userRef),
                tx.get(ledgerRef),
              ]);
              if (freshTopup.data()?.status === 'completed' || freshLedger.exists) return;

              const prevCredit = Number(freshUser.exists ? freshUser.data()?.adCreditUsd || 0 : 0);
              const nextCredit = Number((prevCredit + amountUsd).toFixed(2));

              tx.set(
                userRef,
                { adCreditUsd: nextCredit, updatedAt: FieldValue.serverTimestamp() },
                { merge: true }
              );
              tx.update(topupDoc.ref, {
                status: 'completed',
                flutterwaveTransactionId: flwTxId,
                amountPaid: paidAmount,
                currencyPaid: paidCurrency,
                completedAt: FieldValue.serverTimestamp(),
              });
              tx.set(ledgerRef, {
                uid,
                type: 'topup',
                amountUsd,
                balanceBeforeUsd: prevCredit,
                balanceAfterUsd: nextCredit,
                amountPaid: paidAmount,
                currencyPaid: paidCurrency,
                reference: verifiedTxRef,
                transactionId: flwTxId,
                description: `Ads Credit Top-Up (+$${amountUsd.toFixed(2)} USD via Flutterwave)`,
                source: 'flutterwave_webhook',
                createdAt: FieldValue.serverTimestamp(),
              });
              tx.set(revRef, {
                transactionId: flwTxId,
                txRef: verifiedTxRef,
                type: 'direct_ad_revenue',
                provider: 'flutterwave',
                campaignId: `ad_credit_topup_${topupDoc.id}`,
                payerUid: uid,
                payerHandle: String(topupData.payerHandle || 'advertiser'),
                amount: paidAmount,
                currency: paidCurrency,
                status: 'settled',
                refundStatus: 'none',
                createdAt: FieldValue.serverTimestamp(),
              });
              tx.set(webhookLogRef, {
                event,
                reference: verifiedTxRef,
                purpose: 'ad_credit_topup',
                status: 'successful',
                processedAt: FieldValue.serverTimestamp(),
              });
            });
          }
        }
        return NextResponse.json({ received: true, purpose: 'ad_credit_topup' });
      }

      // ── 1C. Standard Lonkind Coin Purchase settlement ──────────────────────
      const meta = verifiedData.meta || data.meta || {};
      let userId = meta.userId;
      let coinAmount = Number(meta.coinAmount || meta.coins || 0);

      if (!userId && verifiedTxRef.startsWith('flw_tx_')) {
        const parts = verifiedTxRef.split('_');
        if (parts.length >= 3) {
          userId = parts[2];
        }
      }

      if (!userId || !coinAmount) {
        const pendingSnap = await db.collection('transactions').doc(verifiedTxRef).get();
        if (pendingSnap.exists) {
          const p = pendingSnap.data() || {};
          if (!userId && p.userId) userId = p.userId;
          if (!coinAmount && p.coinsAdded) coinAmount = Number(p.coinsAdded);
        }
      }

      if (userId && coinAmount > 0) {
        const unitRate = CURRENCY_RATE_PER_COIN[paidCurrency] || CURRENCY_RATE_PER_COIN.NGN;
        const expectedMinAmount = Number((coinAmount * unitRate * 0.55).toFixed(2));
        if (paidAmount + 0.01 < expectedMinAmount) {
          console.error(
            `[Flutterwave Webhook] Amount mismatch for ${verifiedTxRef}: paid ${paidCurrency} ${paidAmount}, min ${expectedMinAmount}`
          );
          return NextResponse.json({ error: 'Amount mismatch' }, { status: 400 });
        }

        await settleCoinPurchaseWithFirstTimeBonus(db, {
          gateway: 'flutterwave',
          providerTransactionId: flwTxId,
          reference: verifiedTxRef,
          userId,
          baseCoins: coinAmount,
          amountPaid: paidAmount,
          currency: paidCurrency,
          purpose: meta.purpose || 'coin_purchase',
          source: 'flutterwave_webhook',
          webhookLogDocId: `flw_${verifiedTxRef}_${event}`,
          webhookEvent: event,
        });
      }

      return NextResponse.json({ received: true, credited: true });
    }

    // =========================================================================
    // CASE 2: CREATOR PAYOUT TRANSFERS (transfer.completed / failed / reversed)
    // =========================================================================
    const payoutRef = db.collection('payoutRequests').doc(txRef);
    const mirrorPayoutRef = db.collection('payout_requests').doc(txRef);

    const isSuccess =
      event === 'transfer.completed' ||
      (event === 'transfer' && String(data?.status || '').toUpperCase() === 'SUCCESSFUL');

    const isReversed =
      event === 'transfer.reversed' ||
      (event === 'transfer' && String(data?.status || '').toUpperCase() === 'REVERSED');

    const isFailure =
      isReversed ||
      event === 'transfer.failed' ||
      (event === 'transfer' && String(data?.status || '').toUpperCase() === 'FAILED');

    if (isSuccess) {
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
        const idempotencyKey = buildIdempotencyKey('payout_settled_flw', txRef);
        const settleIdemRef = db.collection('ledger_idempotency').doc(idempotencyKey);
        const settleIdemSnap = await tx.get(settleIdemRef);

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
              accountId: 'EXTERNAL_GATEWAY_FLUTTERWAVE',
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
            reference: txRef,
            actorUid: payoutData.userId,
            description: `Flutterwave transfer settled for payout ${txRef}`,
            legs,
            metadata: { flutterwaveTransferId: data.id || null, event },
          });
        }

        tx.set(webhookLogRef, {
          event,
          reference: txRef,
          status: data?.status || 'SUCCESSFUL',
          processedAt: FieldValue.serverTimestamp(),
        });

        const settledFields = {
          status: 'completed',
          flutterwaveTransferId: data.id || payoutData.flutterwaveTransferId || null,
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
    } else if (isFailure) {
      const terminalStatus = isReversed ? 'reversed' : 'failed';
      await db.runTransaction(async (tx) => {
        const [webhookSnap, payoutSnap, mirrorSnap] = await Promise.all([
          tx.get(webhookLogRef),
          tx.get(payoutRef),
          tx.get(mirrorPayoutRef),
        ]);
        if (webhookSnap.exists || !payoutSnap.exists) return;

        const payoutData = payoutSnap.data()!;
        if (['failed', 'reversed', 'rejected', 'cancelled'].includes(payoutData.status)) return;

        const userRef = db.collection('users').doc(payoutData.userId);
        const userSnap = await tx.get(userRef);
        const diamondsBefore = Number(userSnap.data()?.diamonds || 0);
        const refundDiamonds = Number(payoutData.diamondAmount || 0);
        const diamondsAfter = diamondsBefore + refundDiamonds;
        const idempotencyKey = buildIdempotencyKey('payout_refund_flw', txRef);
        const refundIdemRef = db.collection('ledger_idempotency').doc(idempotencyKey);
        const refundIdemSnap = await tx.get(refundIdemRef);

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
            reference: txRef,
            actorUid: payoutData.userId,
            description: `Flutterwave transfer ${terminalStatus} — refunded ${refundDiamonds} diamonds`,
            legs,
            metadata: { failureReason: data?.complete_message || event, event, terminalStatus },
          });
        }

        tx.set(webhookLogRef, {
          event,
          reference: txRef,
          status: data?.status || terminalStatus.toUpperCase(),
          processedAt: FieldValue.serverTimestamp(),
        });

        const failFields = {
          status: terminalStatus,
          failureReason:
            data?.complete_message ||
            (isReversed
              ? 'Transfer was reversed by the receiving bank.'
              : 'Transfer could not be completed by the payment provider.'),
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
          reason: isReversed
            ? 'Your bank reversed this transfer. Your full Diamond balance has been refunded.'
            : 'The payment provider declined this transfer. Your full Diamond balance has been refunded.',
          timestamp: FieldValue.serverTimestamp(),
          read: false,
        });
      });
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error('[Flutterwave Webhook] Error:', error);
    return NextResponse.json({ received: true, error: 'Processing error' });
  }
}
