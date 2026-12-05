import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { assertAdultUserForAction } from '@/lib/age-gate-server';
import { assertSpendingSafeguardsForCoins, recordDailyCoinSpend } from '@/lib/spending-safeguards';
import { verifyAppCheckRequest } from '@/lib/app-check-server';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
  sanitizePlainText,
} from '@/lib/security-shield';
import {
  buildIdempotencyKey,
  commitDoubleEntryJournalInTx,
  type DoubleEntryLeg,
} from '@/lib/ledger';
import {
  calculateMarketplaceSplit,
  isSafeDeliveryUrl,
  MARKETPLACE_MAX_COINS,
  MARKETPLACE_MIN_COINS,
  sanitizeMarketplaceCategory,
} from '@/lib/creator-monetization';

export const dynamic = 'force-dynamic';

/**
 * GET /api/marketplace
 * - `?scope=purchases`: Authenticated buyer's purchased items with unlocked delivery links/instructions.
 * - `?scope=sales`: Authenticated creator's listings and recent sales.
 * - Default: Public active listings (NEVER leaks private deliveryUrl or deliveryInstructions!).
 */
export async function GET(req: NextRequest) {
  try {
    const scope = req.nextUrl.searchParams.get('scope') || '';
    const category = req.nextUrl.searchParams.get('category') || '';
    const creatorUidFilter = req.nextUrl.searchParams.get('creatorUid') || '';

    let viewerUid = '';
    const authHeader = req.headers.get('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
        viewerUid = decoded.uid;
      } catch {
        // Public browse allowed
      }
    }

    if (scope === 'purchases') {
      if (!viewerUid) {
        return NextResponse.json({ error: 'Sign in required to view purchases.' }, { status: 401 });
      }
      const snap = await adminDb
        .collection('marketplace_orders')
        .where('buyerUid', '==', viewerUid)
        .limit(50)
        .get();
      const orders = snap.docs
        .map((d) => ({
          id: d.id,
          ...d.data(),
          createdAt: d.data().createdAt?.toDate?.()?.toISOString?.() || null,
        }))
        .sort((a: any, b: any) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      return NextResponse.json({ orders });
    }

    if (scope === 'sales') {
      if (!viewerUid) {
        return NextResponse.json({ error: 'Sign in required to view creator sales.' }, { status: 401 });
      }
      const [listingsSnap, salesSnap] = await Promise.all([
        adminDb.collection('marketplace_listings').where('creatorUid', '==', viewerUid).limit(50).get(),
        adminDb.collection('marketplace_orders').where('creatorUid', '==', viewerUid).limit(50).get(),
      ]);

      const listings = listingsSnap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        createdAt: d.data().createdAt?.toDate?.()?.toISOString?.() || null,
      }));
      const sales = salesSnap.docs
        .map((d) => ({
          id: d.id,
          ...d.data(),
          createdAt: d.data().createdAt?.toDate?.()?.toISOString?.() || null,
        }))
        .sort((a: any, b: any) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      return NextResponse.json({ listings, sales });
    }

    let queryRef: FirebaseFirestore.Query = adminDb
      .collection('marketplace_listings')
      .where('status', '==', 'active');

    if (creatorUidFilter) {
      queryRef = queryRef.where('creatorUid', '==', creatorUidFilter);
    }

    const snap = await queryRef.limit(50).get();
    const listings = snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          creatorUid: data.creatorUid,
          creatorName: data.creatorName || 'Creator',
          creatorHandle: data.creatorHandle || 'creator',
          creatorAvatar: data.creatorAvatar || '',
          title: data.title || '',
          description: data.description || '',
          category: data.category || 'Digital Downloads',
          coverImageUrl: data.coverImageUrl || '',
          priceCoins: Number(data.priceCoins || 0),
          salesCount: Number(data.salesCount || 0),
          status: data.status || 'active',
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() || null,
        };
      })
      .filter((item) => (!category || category === 'All' ? true : item.category === category))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    return NextResponse.json({ listings });
  } catch (err: any) {
    console.error('[GET /api/marketplace] Error:', err);
    return NextResponse.json({ error: 'Unable to load marketplace listings.' }, { status: 500 });
  }
}

/**
 * POST /api/marketplace
 * - `action: 'create_listing'`: Creator publishes a digital product or paid service.
 * - `action: 'toggle_listing'`: Creator pauses/reactivates their listing.
 * - `action: 'purchase'`: Buyer buys a listing via Coins in an ACID Double-Entry Ledger transaction
 *   (90% Creator Diamonds / 10% Lonkind Platform Revenue) and receives instant unlocked delivery details.
 */
export async function POST(req: NextRequest) {
  const appCheck = await verifyAppCheckRequest(req, 'marketplace');
  if (!appCheck.ok) return appCheck.response;

  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 });
    }
    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    }

    const rl = checkRateLimit({
      namespace: 'marketplace',
      key: uid,
      ...RATE_LIMIT_PRESETS.FINANCIAL_ACTION,
    });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    const body = await req.json().catch(() => null);
    if (!body) return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });

    const action = String(body.action || '');

    if (action === 'create_listing') {
      const creatorAgeGate = await assertAdultUserForAction(uid, 'creator marketplace monetization');
      if (!creatorAgeGate.allowed) {
        return NextResponse.json({ error: creatorAgeGate.error }, { status: 403 });
      }
      const title = sanitizePlainText(body.title, 90);
      const description = sanitizePlainText(body.description, 400);
      const category = sanitizeMarketplaceCategory(body.category);
      const priceCoins = Math.floor(Number(body.priceCoins || 0));
      const coverImageUrl = String(body.coverImageUrl || '').trim();
      const deliveryUrl = String(body.deliveryUrl || '').trim();
      const deliveryInstructions = sanitizePlainText(body.deliveryInstructions, 400);

      if (!title || title.length < 3) {
        return NextResponse.json({ error: 'Product or service title must be at least 3 characters.' }, { status: 400 });
      }
      if (priceCoins < MARKETPLACE_MIN_COINS || priceCoins > MARKETPLACE_MAX_COINS) {
        return NextResponse.json(
          {
            error: `Price must be between ${MARKETPLACE_MIN_COINS.toLocaleString()} and ${MARKETPLACE_MAX_COINS.toLocaleString()} Coins.`,
          },
          { status: 400 }
        );
      }
      if (deliveryUrl && !isSafeDeliveryUrl(deliveryUrl)) {
        return NextResponse.json(
          { error: 'Delivery URL must be a safe https:// link (executable files are blocked).' },
          { status: 400 }
        );
      }
      if (!deliveryUrl && !deliveryInstructions) {
        return NextResponse.json(
          { error: 'Provide either a safe https:// download link or fulfillment instructions for buyers.' },
          { status: 400 }
        );
      }

      const userSnap = await adminDb.collection('users').doc(uid).get();
      const userData = userSnap.exists ? userSnap.data()! : {};
      const listingRef = adminDb.collection('marketplace_listings').doc();

      await listingRef.set({
        creatorUid: uid,
        creatorName: userData.name || 'Creator',
        creatorHandle: userData.handle || userData.username || 'creator',
        creatorAvatar: userData.avatarUrl || '',
        title,
        description,
        category,
        coverImageUrl: coverImageUrl.startsWith('https://') || coverImageUrl.startsWith('/') ? coverImageUrl : '',
        priceCoins,
        deliveryUrl,
        deliveryInstructions,
        salesCount: 0,
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return NextResponse.json({
        success: true,
        listingId: listingRef.id,
        message: `"${title}" is now live in the Lonkind Creator Marketplace (you keep 90% of every sale!).`,
      });
    }

    if (action === 'toggle_listing') {
      const listingId = String(body.listingId || '').trim();
      const nextStatus = body.status === 'paused' ? 'paused' : 'active';
      if (!listingId) return NextResponse.json({ error: 'Listing ID required.' }, { status: 400 });

      const ref = adminDb.collection('marketplace_listings').doc(listingId);
      const snap = await ref.get();
      if (!snap.exists || snap.data()?.creatorUid !== uid) {
        return NextResponse.json({ error: 'Listing not found or unauthorized.' }, { status: 404 });
      }
      await ref.update({ status: nextStatus, updatedAt: FieldValue.serverTimestamp() });
      return NextResponse.json({ success: true, listingId, status: nextStatus });
    }

    if (action === 'purchase') {
      const listingId = String(body.listingId || '').trim();
      if (!listingId) return NextResponse.json({ error: 'Listing ID required.' }, { status: 400 });

      const [buyerAgeGate, preListingSnap] = await Promise.all([
        assertAdultUserForAction(uid, 'marketplace purchases'),
        adminDb.collection('marketplace_listings').doc(listingId).get(),
      ]);
      if (!buyerAgeGate.allowed) {
        return NextResponse.json({ error: buyerAgeGate.error }, { status: 403 });
      }
      if (preListingSnap.exists && preListingSnap.data()?.status === 'active') {
        const spendGuard = await assertSpendingSafeguardsForCoins(
          adminDb,
          uid,
          Number(preListingSnap.data()?.priceCoins || 0)
        );
        if (!spendGuard.allowed) {
          return NextResponse.json({ error: spendGuard.error, code: spendGuard.code }, { status: 403 });
        }
      }

      const listingRef = adminDb.collection('marketplace_listings').doc(listingId);
      const buyerRef = adminDb.collection('users').doc(uid);
      const orderRef = adminDb.collection('marketplace_orders').doc();
      const txRef = adminDb.collection('transactions').doc();

      let remainingCoins = 0;
      let spentCoins = 0;
      let unlockedDelivery = { deliveryUrl: '', deliveryInstructions: '', title: '' };

      await adminDb.runTransaction(async (tx) => {
        const [listingSnap, buyerSnap] = await Promise.all([
          tx.get(listingRef),
          tx.get(buyerRef),
        ]);
        if (!listingSnap.exists || listingSnap.data()?.status !== 'active') {
          throw new Error('LISTING_NOT_AVAILABLE');
        }
        if (!buyerSnap.exists) throw new Error('BUYER_NOT_FOUND');

        const listing = listingSnap.data()!;
        const creatorUid = String(listing.creatorUid || '');
        if (!creatorUid || creatorUid === uid) {
          throw new Error('CANNOT_BUY_OWN_LISTING');
        }

        const creatorRef = adminDb.collection('users').doc(creatorUid);
        const creatorSnap = await tx.get(creatorRef);
        if (!creatorSnap.exists) throw new Error('CREATOR_NOT_FOUND');

        const split = calculateMarketplaceSplit(Number(listing.priceCoins || 0));
        const buyerCoinsBefore = Math.floor(Number(buyerSnap.data()?.coins || 0));
        if (buyerCoinsBefore < split.totalCoins) {
          const err: any = new Error('INSUFFICIENT_COINS');
          err.code = 'INSUFFICIENT_COINS';
          err.requiredCoins = split.totalCoins;
          err.currentCoins = buyerCoinsBefore;
          throw err;
        }
        remainingCoins = buyerCoinsBefore - split.totalCoins;

        const creatorDiamondsBefore = Number(creatorSnap.data()?.diamonds || 0);
        const creatorDiamondsAfter = creatorDiamondsBefore + split.creatorDiamonds;

        const legs: DoubleEntryLeg[] = [
          {
            accountId: uid,
            accountKind: 'USER',
            asset: 'COINS',
            direction: 'DEBIT',
            amount: split.totalCoins,
            balanceBefore: buyerCoinsBefore,
            balanceAfter: remainingCoins,
          },
          {
            accountId: 'LONKIND_MARKETPLACE_FEE_COINS',
            accountKind: 'SYSTEM_TREASURY',
            asset: 'COINS',
            direction: 'CREDIT',
            amount: split.platformFeeCoins,
            balanceBefore: 0,
            balanceAfter: split.platformFeeCoins,
          },
          {
            accountId: 'LONKIND_TREASURY_COINS',
            accountKind: 'SYSTEM_TREASURY',
            asset: 'COINS',
            direction: 'CREDIT',
            amount: split.creatorDiamonds,
            balanceBefore: 0,
            balanceAfter: split.creatorDiamonds,
          },
          {
            accountId: 'LONKIND_TREASURY_DIAMONDS',
            accountKind: 'SYSTEM_TREASURY',
            asset: 'DIAMONDS',
            direction: 'DEBIT',
            amount: split.creatorDiamonds,
            balanceBefore: split.creatorDiamonds,
            balanceAfter: 0,
          },
          {
            accountId: creatorUid,
            accountKind: 'USER',
            asset: 'DIAMONDS',
            direction: 'CREDIT',
            amount: split.creatorDiamonds,
            balanceBefore: creatorDiamondsBefore,
            balanceAfter: creatorDiamondsAfter,
          },
        ];

        commitDoubleEntryJournalInTx(adminDb, tx, {
          journalType: 'MARKETPLACE_PURCHASE',
          idempotencyKey: buildIdempotencyKey('mkt_buy', orderRef.id, uid, listingId),
          reference: orderRef.id,
          actorUid: uid,
          description: `Marketplace purchase "${listing.title}" (${split.totalCoins} Coins: ${split.creatorDiamonds} Creator Diamonds / ${split.platformFeeCoins} Platform Fee)`,
          legs,
          metadata: {
            listingId,
            creatorUid,
            buyerUid: uid,
            ...split,
          },
        });

        tx.update(buyerRef, {
          coins: remainingCoins,
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(creatorRef, {
          diamonds: creatorDiamondsAfter,
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(listingRef, {
          salesCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.set(orderRef, {
          listingId,
          title: listing.title || 'Digital Product',
          category: listing.category || 'Digital Downloads',
          buyerUid: uid,
          buyerName: buyerSnap.data()?.name || 'Buyer',
          creatorUid,
          creatorName: listing.creatorName || creatorSnap.data()?.name || 'Creator',
          creatorHandle: listing.creatorHandle || creatorSnap.data()?.handle || 'creator',
          priceCoins: split.totalCoins,
          creatorDiamonds: split.creatorDiamonds,
          platformFeeCoins: split.platformFeeCoins,
          deliveryUrl: listing.deliveryUrl || '',
          deliveryInstructions: listing.deliveryInstructions || '',
          status: 'fulfilled',
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(txRef, {
          userId: uid,
          creatorUid,
          type: 'marketplace_purchase',
          status: 'completed',
          coins: -split.totalCoins,
          creatorDiamonds: split.creatorDiamonds,
          platformFeeCoins: split.platformFeeCoins,
          listingId,
          orderId: orderRef.id,
          description: `Purchased "${listing.title}" from @${listing.creatorHandle || 'creator'}`,
          time: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(creatorRef.collection('notifications').doc(), {
          type: 'marketplace_sale',
          senderId: uid,
          senderName: buyerSnap.data()?.name || 'A buyer',
          message: `bought "${listing.title}" (+${split.creatorDiamonds.toLocaleString()} Diamonds)!`,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });

        unlockedDelivery = {
          title: listing.title || 'Digital Product',
          deliveryUrl: listing.deliveryUrl || '',
          deliveryInstructions: listing.deliveryInstructions || '',
        };
        spentCoins = split.totalCoins;
      });

      if (spentCoins > 0) {
        void recordDailyCoinSpend(adminDb, uid, spentCoins);
      }

      return NextResponse.json({
        success: true,
        orderId: orderRef.id,
        remainingCoins,
        delivery: unlockedDelivery,
        message: `Purchase complete! "${unlockedDelivery.title}" is now unlocked in Your Purchases.`,
      });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err: any) {
    if (err?.code === 'INSUFFICIENT_COINS') {
      return NextResponse.json(
        {
          error: `You need ${err.requiredCoins.toLocaleString()} Coins (current balance: ${err.currentCoins.toLocaleString()} Coins).`,
          code: 'INSUFFICIENT_COINS',
        },
        { status: 402 }
      );
    }
    if (err?.message === 'CANNOT_BUY_OWN_LISTING') {
      return NextResponse.json({ error: 'You cannot purchase your own listing.' }, { status: 400 });
    }
    if (err?.message === 'LISTING_NOT_AVAILABLE') {
      return NextResponse.json({ error: 'This listing is no longer available.' }, { status: 404 });
    }
    console.error('[POST /api/marketplace] Error:', err);
    return NextResponse.json({ error: 'Unable to complete marketplace request.' }, { status: 500 });
  }
}
