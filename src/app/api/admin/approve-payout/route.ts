import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb as db } from '@/lib/firebase-admin';
import { verifySuperAdminRequest } from '@/lib/admin-auth';
import {
  admin2faRequiredResponse,
  checkAdminStepUpSession,
  extractAuditRequestMeta,
} from '@/lib/admin-2fa';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  writeSecurityAuditLog,
} from '@/lib/security-shield';
import {
  buildIdempotencyKey,
  commitDoubleEntryJournalInTx,
  DoubleEntryLeg,
} from '@/lib/ledger';
import {
  computeBankBeneficiaryHash,
  markBankBeneficiaryVerified,
} from '@/lib/payout-security-guard';
import { normalizeAdminPayoutRequest } from '@/lib/admin-payout-normalize';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const FLW_SECRET_KEY = process.env.FLW_SECRET_KEY || process.env.FLUTTERWAVE_SECRET_KEY || '';
const REVIEWABLE_STATUSES = ['pending_review', 'flagged_velocity'];

async function authenticateAdmin(req: NextRequest): Promise<string | null> {
  const result = await verifySuperAdminRequest(req);
  return result.authorized ? result.uid : null;
}

/**
 * Resolves raw bank details from server-only `payout_bank_vault` (or legacy payout field).
 */
async function resolveRawBankDetails(payoutId: string, payoutData: any) {
  const vaultSnap = await db.collection('payout_bank_vault').doc(payoutId).get();
  const vaultData = vaultSnap.exists ? vaultSnap.data() || {} : {};
  return {
    accountNumber: String(vaultData.rawAccountNumber || payoutData.rawAccountNumber || payoutData.accountNumber || ''),
    accountName: String(vaultData.accountName || payoutData.accountName || ''),
    bankCode: String(vaultData.bankCode || payoutData.bankCode || ''),
    currency: String(vaultData.currency || payoutData.currency || 'NGN').toUpperCase(),
    routingCode: vaultData.routingCode ? String(vaultData.routingCode) : null,
  };
}

async function executePaystackTransfer(
  payoutData: any,
  bankDetails: Awaited<ReturnType<typeof resolveRawBankDetails>>,
  reference: string
): Promise<{ success: boolean; transferCode?: string; error?: string }> {
  try {
    if (bankDetails.currency !== 'NGN') {
      return { success: false, error: 'Paystack automated transfers only support NGN NUBAN accounts.' };
    }
    const recipientRes = await fetch('https://api.paystack.co/transferrecipient', {
      method: 'POST',
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'nuban',
        name: bankDetails.accountName,
        account_number: bankDetails.accountNumber,
        bank_code: bankDetails.bankCode,
        currency: 'NGN',
      }),
    });
    const recipientData = await recipientRes.json();
    if (!recipientData.status) throw new Error(recipientData.message || 'Failed to create transfer recipient');

    const transferRes = await fetch('https://api.paystack.co/transfer', {
      method: 'POST',
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'balance',
        amount: Math.round(payoutData.amount * 100),
        reference: `${reference}_exec`,
        recipient: recipientData.data.recipient_code,
        reason: 'Lonkind Creator Payout',
      }),
    });
    const transferData = await transferRes.json();
    if (!transferData.status) throw new Error(transferData.message || 'Transfer initiation failed');
    return { success: true, transferCode: transferData.data.transfer_code };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function executeFlutterwaveTransfer(
  payoutData: any,
  bankDetails: Awaited<ReturnType<typeof resolveRawBankDetails>>,
  reference: string
): Promise<{ success: boolean; transferId?: number; error?: string }> {
  try {
    if (bankDetails.currency !== 'NGN') {
      return {
        success: false,
        error: `Automated Flutterwave dispatch is currently verified for NGN only. For ${bankDetails.currency}, settle manually and use action="mark_settled".`,
      };
    }
    const transferRes = await fetch('https://api.flutterwave.com/v3/transfers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${FLW_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_bank: bankDetails.bankCode,
        account_number: bankDetails.accountNumber,
        amount: payoutData.amount,
        narration: 'Lonkind Creator Payout',
        currency: bankDetails.currency,
        reference: `${reference}_exec`,
        beneficiary_name: bankDetails.accountName,
      }),
    });
    const transferData = await transferRes.json();
    if (transferData.status !== 'success' || !transferData.data) {
      throw new Error(transferData.message || 'Flutterwave transfer failed');
    }
    return { success: true, transferId: transferData.data.id };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * POST: Securely Processes Admin Payout Decisions (`approve` | `reject` | `mark_settled`)
 * Requires Super-Admin auth + active 2FA step-up session.
 */
export async function POST(req: NextRequest) {
  try {
    const verifiedAdminUid = await authenticateAdmin(req);
    if (!verifiedAdminUid) {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const auditMeta = extractAuditRequestMeta(req);
    const rl = checkRateLimit({
      namespace: 'admin_approve_payout',
      key: verifiedAdminUid,
      ...RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const stepUp = await checkAdminStepUpSession(req, verifiedAdminUid);
    if (!stepUp.verified) {
      await writeSecurityAuditLog({
        action: 'admin_payout_decision',
        actorUid: verifiedAdminUid,
        ...auditMeta,
        status: 'blocked',
        details: { reason: 'ADMIN_2FA_REQUIRED' },
      });
      return admin2faRequiredResponse(stepUp.reason);
    }

    const body = await req.json();
    const { payoutId, action, rejectReason, externalReference } = body;

    await writeSecurityAuditLog({
      action: 'admin_payout_decision',
      actorUid: verifiedAdminUid,
      ...auditMeta,
      status: 'success',
      details: { payoutId, decision: action },
    });

    if (!payoutId || !action || !['approve', 'reject', 'mark_settled'].includes(action)) {
      return NextResponse.json({ error: 'Invalid request parameters.' }, { status: 400 });
    }

    const payoutRef = db.collection('payoutRequests').doc(payoutId);
    const mirrorRef = db.collection('payout_requests').doc(payoutId);
    const payoutDoc = await payoutRef.get();
    if (!payoutDoc.exists) {
      return NextResponse.json({ error: 'Payout request not found.' }, { status: 404 });
    }

    const payoutData = payoutDoc.data()!;
    const allowedForAction =
      action === 'mark_settled'
        ? [...REVIEWABLE_STATUSES, 'processing']
        : REVIEWABLE_STATUSES;
    if (!allowedForAction.includes(payoutData.status)) {
      return NextResponse.json(
        { error: `Cannot process. Current status: ${payoutData.status}` },
        { status: 400 }
      );
    }

    const userRef = db.collection('users').doc(payoutData.userId);

    // ── REJECT: Refund Diamonds atomically via Double-Entry Ledger ───────────
    if (action === 'reject') {
      const idempotencyKey = buildIdempotencyKey('payout_refund_admin', payoutId);
      const idempotencyRef = db.collection('ledger_idempotency').doc(idempotencyKey);

      await db.runTransaction(async (tx) => {
        const [idemSnap, freshPayoutSnap, mirrorSnap, freshUserSnap] = await Promise.all([
          tx.get(idempotencyRef),
          tx.get(payoutRef),
          tx.get(mirrorRef),
          tx.get(userRef),
        ]);

        if (idemSnap.exists) return;
        const freshPayout = freshPayoutSnap.data();
        if (!freshPayout || !REVIEWABLE_STATUSES.includes(freshPayout.status)) {
          throw new Error(`Cannot reject. Current status: ${freshPayout?.status}`);
        }

        const currentDiamonds = Number(freshUserSnap.data()?.diamonds || 0);
        const refundDiamonds = Number(freshPayout.diamondAmount || 0);
        const diamondsAfter = currentDiamonds + refundDiamonds;

        if (refundDiamonds > 0) {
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
              balanceBefore: currentDiamonds,
              balanceAfter: diamondsAfter,
            },
          ];

          commitDoubleEntryJournalInTx(db, tx, {
            journalType: 'PAYOUT_REFUND',
            idempotencyKey,
            reference: payoutId,
            actorUid: verifiedAdminUid,
            description: `Admin rejected payout ${payoutId} — refunded ${refundDiamonds} diamonds`,
            legs,
            metadata: {
              rejectReason:
                rejectReason || 'Your payout request could not be completed with the provided details.',
              reviewedBy: verifiedAdminUid,
            },
          });
        }

        const rejectPatch = {
          status: 'rejected',
          rejectReason:
            rejectReason || 'Your payout request could not be completed with the provided details.',
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedBy: verifiedAdminUid,
          updatedAt: FieldValue.serverTimestamp(),
        };
        tx.update(userRef, {
          diamonds: diamondsAfter,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.update(payoutRef, rejectPatch);
        if (mirrorSnap.exists) {
          tx.update(mirrorRef, rejectPatch);
        }
        const notifRef = userRef.collection('notifications').doc();
        tx.set(notifRef, {
          type: 'payout_rejected',
          amount: payoutData.amount,
          currency: payoutData.currency || 'NGN',
          reason:
            rejectReason || 'Your payout request could not be completed with the provided details.',
          timestamp: FieldValue.serverTimestamp(),
          read: false,
        });
      });

      return NextResponse.json({
        success: true,
        message: `Payout rejected. ${payoutData.diamondAmount} diamonds returned to creator.`,
      });
    }

    // ── MARK SETTLED (for verified manual international transfers or settled disbursements) ──
    if (action === 'mark_settled') {
      const settleIdempotencyKey = buildIdempotencyKey('payout_settled_admin', payoutId);
      const settleIdempotencyRef = db.collection('ledger_idempotency').doc(settleIdempotencyKey);
      const method = payoutData.payoutMethod || 'flutterwave';

      await db.runTransaction(async (tx) => {
        const [idemSnap, freshPayoutSnap, mirrorSnap] = await Promise.all([
          tx.get(settleIdempotencyRef),
          tx.get(payoutRef),
          tx.get(mirrorRef),
        ]);
        if (!freshPayoutSnap.exists || freshPayoutSnap.data()?.status === 'completed') return;

        if (!idemSnap.exists) {
          const diamondAmount = Number(payoutData.diamondAmount || 0);
          if (diamondAmount > 0) {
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
                accountId:
                  method === 'flutterwave'
                    ? 'EXTERNAL_GATEWAY_FLUTTERWAVE'
                    : 'EXTERNAL_GATEWAY_PAYSTACK',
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
              idempotencyKey: settleIdempotencyKey,
              reference: payoutId,
              actorUid: verifiedAdminUid,
              description: `Admin confirmed settlement for payout ${payoutId}`,
              legs,
              metadata: {
                payoutMethod: method,
                externalReference: externalReference || null,
              },
            });
          }
        }

        const settledPatch = {
          status: 'completed',
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedBy: verifiedAdminUid,
          updatedAt: FieldValue.serverTimestamp(),
          ...(externalReference ? { externalSettlementRef: String(externalReference) } : {}),
        };
        tx.update(payoutRef, settledPatch);
        if (mirrorSnap.exists) {
          tx.update(mirrorRef, settledPatch);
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

      const settledBank = await resolveRawBankDetails(payoutId, payoutData).catch(() => null);
      if (settledBank?.bankCode && settledBank?.accountNumber) {
        const settledCountry =
          settledBank.currency === 'NGN'
            ? 'NG'
            : payoutData.country || settledBank.currency;
        const hash = computeBankBeneficiaryHash(
          settledCountry,
          settledBank.bankCode,
          settledBank.accountNumber
        );
        await markBankBeneficiaryVerified(payoutData.userId, hash);
      }

      return NextResponse.json({
        success: true,
        message: `Payout of ${payoutData.currency} ${payoutData.amount.toLocaleString()} marked as settled.`,
      });
    }

    // ── APPROVE: Atomically lock status to 'processing' and dispatch verified NGN transfer ──
    await db.runTransaction(async (tx) => {
      const [freshSnap, mirrorSnap] = await Promise.all([tx.get(payoutRef), tx.get(mirrorRef)]);
      if (!freshSnap.exists || !REVIEWABLE_STATUSES.includes(freshSnap.data()?.status)) {
        throw new Error(`Cannot process. Current status: ${freshSnap.data()?.status}`);
      }
      tx.update(payoutRef, { status: 'processing', updatedAt: FieldValue.serverTimestamp() });
      if (mirrorSnap.exists) {
        tx.update(mirrorRef, { status: 'processing', updatedAt: FieldValue.serverTimestamp() });
      }
    });

    const bankDetails = await resolveRawBankDetails(payoutId, payoutData);
    const method = payoutData.payoutMethod || 'flutterwave';
    const result =
      method === 'flutterwave'
        ? await executeFlutterwaveTransfer(payoutData, bankDetails, payoutId)
        : await executePaystackTransfer(payoutData, bankDetails, payoutId);

    if (!result.success) {
      const revertPatch = {
        status: 'pending_review',
        lastError: result.error,
        updatedAt: FieldValue.serverTimestamp(),
      };
      await Promise.all([
        payoutRef.update(revertPatch),
        mirrorRef.update(revertPatch).catch(() => {}),
      ]);
      return NextResponse.json({ error: `Transfer failed: ${result.error}` }, { status: 400 });
    }

    const dispatchedPatch = {
      status: 'processing',
      reviewedAt: FieldValue.serverTimestamp(),
      reviewedBy: verifiedAdminUid,
      dispatchedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      ...((result as any).transferCode ? { paystackTransferCode: (result as any).transferCode } : {}),
      ...((result as any).transferId ? { flutterwaveTransferId: (result as any).transferId } : {}),
    };
    await Promise.all([
      payoutRef.update(dispatchedPatch),
      mirrorRef.update(dispatchedPatch).catch(() => {}),
      db.collection('wallet_audit_logs').doc().set({
        userId: payoutData.userId,
        type: 'payout_admin_dispatched',
        delta: 0,
        currency: 'diamonds',
        reference: payoutId,
        gatewayRef: (result as any).transferCode || String((result as any).transferId || ''),
        payoutMethod: method,
        timestamp: FieldValue.serverTimestamp(),
        ip: `admin:${verifiedAdminUid}`,
      }),
      markBankBeneficiaryVerified(
        payoutData.userId,
        computeBankBeneficiaryHash(
          bankDetails.currency === 'NGN'
            ? 'NG'
            : payoutData.country || bankDetails.currency,
          bankDetails.bankCode,
          bankDetails.accountNumber
        )
      ),
    ]);

    return NextResponse.json({
      success: true,
      status: 'processing',
      message: `Payout of ${bankDetails.currency} ${Number(payoutData.amount ?? payoutData.amountNaira ?? 0).toLocaleString()} dispatched to ${method}. Final completion will confirm via settlement webhook.`,
    });
  } catch (error: any) {
    console.error('Admin payout processing error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error.' }, { status: 500 });
  }
}

async function queryQueueByStatus(status: string, limitCount: number) {
  try {
    return await db
      .collection('payoutRequests')
      .where('status', '==', status)
      .orderBy('createdAt', 'asc')
      .limit(limitCount)
      .get();
  } catch {
    return await db
      .collection('payoutRequests')
      .where('status', '==', status)
      .limit(limitCount)
      .get()
      .catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));
  }
}

/**
 * GET: Strictly Read-Only Queue of Pending & Flagged Payout Requests.
 * Never auto-disburses funds during a GET read (all disbursements require POST + Admin 2FA).
 */
export async function GET(req: NextRequest) {
  try {
    const verifiedAdminUid = await authenticateAdmin(req);
    if (!verifiedAdminUid) {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const [pendingSnap, flaggedSnap] = await Promise.all([
      queryQueueByStatus('pending_review', 100),
      queryQueueByStatus('flagged_velocity', 50),
    ]);

    const seen = new Set<string>();
    const requests = [...pendingSnap.docs, ...flaggedSnap.docs]
      .filter((d) => {
        if (seen.has(d.id)) return false;
        seen.add(d.id);
        return true;
      })
      .map((d) => {
        const data = d.data() || {};
        return normalizeAdminPayoutRequest(
          { ...data, rawAccountNumber: undefined },
          d.id
        );
      })
      .sort((a, b) => {
        const aMs = a.createdAt ? Date.parse(a.createdAt) : 0;
        const bMs = b.createdAt ? Date.parse(b.createdAt) : 0;
        return aMs - bMs;
      });

    return NextResponse.json({ requests });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Internal server error.' }, { status: 500 });
  }
}
