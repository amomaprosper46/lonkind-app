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
  sanitizeItemCondition,
  sanitizeListingType,
  sanitizeMarketplaceCategory,
  sanitizeMarketplaceCurrency,
  sanitizeMarketplaceImages,
  sanitizePhysicalMarketplaceCategory,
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
    const listingTypeFilter = (req.nextUrl.searchParams.get('listingType') || 'all').toLowerCase();
    const creatorUidFilter = req.nextUrl.searchParams.get('creatorUid') || '';
    const searchQuery = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();
    const locationFilter = (req.nextUrl.searchParams.get('location') || '').trim().toLowerCase();
    const sortBy = (req.nextUrl.searchParams.get('sort') || 'newest').toLowerCase();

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

    const snap = await queryRef.limit(120).get();
    let listings = snap.docs
      .map((d) => {
        const data = d.data();
        const listingType = sanitizeListingType(data.listingType);
        const images = sanitizeMarketplaceImages(data.images, data.coverImageUrl);
        return {
          id: d.id,
          listingType,
          creatorUid: data.creatorUid,
          creatorName: data.creatorName || 'Creator',
          creatorHandle: data.creatorHandle || 'creator',
          creatorAvatar: data.creatorAvatar || '',
          creatorVerified: Boolean(data.creatorVerified),
          title: data.title || '',
          description: data.description || '',
          category: data.category || (listingType === 'physical' ? 'Other Items' : 'Digital Downloads'),
          coverImageUrl: images[0] || data.coverImageUrl || '',
          images,
          priceCoins: Number(data.priceCoins || 0),
          fiatPrice: Number(data.fiatPrice || 0),
          fiatCurrency: sanitizeMarketplaceCurrency(data.fiatCurrency || 'NGN'),
          condition: listingType === 'physical' ? sanitizeItemCondition(data.condition) : null,
          location: listingType === 'physical' ? String(data.location || '') : '',
          salesCount: Number(data.salesCount || 0),
          inquiriesCount: Number(data.inquiriesCount || 0),
          status: data.status || 'active',
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() || null,
        };
      })
      .filter((item) => {
        if (listingTypeFilter === 'digital' || listingTypeFilter === 'physical') {
          if (item.listingType !== listingTypeFilter) return false;
        }
        if (category && category !== 'All' && item.category !== category) return false;
        if (locationFilter) {
          const locHay = (item.location || '').toLowerCase();
          if (!locHay.includes(locationFilter)) return false;
        }
        if (searchQuery) {
          const hay = `${item.title} ${item.description} ${item.category} ${item.creatorName} ${item.creatorHandle} ${item.location}`.toLowerCase();
          if (!hay.includes(searchQuery)) return false;
        }
        return true;
      });

    if (sortBy === 'popular') {
      listings = listings.sort(
        (a, b) => (b.salesCount + b.inquiriesCount) - (a.salesCount + a.inquiriesCount)
      );
    } else if (sortBy === 'price_low') {
      listings = listings.sort((a, b) => {
        const pa = a.listingType === 'physical' ? a.fiatPrice : a.priceCoins;
        const pb = b.listingType === 'physical' ? b.fiatPrice : b.priceCoins;
        return pa - pb;
      });
    } else if (sortBy === 'price_high') {
      listings = listings.sort((a, b) => {
        const pa = a.listingType === 'physical' ? a.fiatPrice : a.priceCoins;
        const pb = b.listingType === 'physical' ? b.fiatPrice : b.priceCoins;
        return pb - pa;
      });
    } else {
      listings = listings.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }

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
      const creatorAgeGate = await assertAdultUserForAction(uid, 'marketplace selling');
      if (!creatorAgeGate.allowed) {
        return NextResponse.json({ error: creatorAgeGate.error }, { status: 403 });
      }
      const listingType = sanitizeListingType(body.listingType);
      const title = sanitizePlainText(body.title, 90);
      const description = sanitizePlainText(body.description, 800);
      const images = sanitizeMarketplaceImages(body.images, body.coverImageUrl);
      const coverImageUrl = images[0] || '';

      if (!title || title.length < 3) {
        return NextResponse.json({ error: 'Listing title must be at least 3 characters.' }, { status: 400 });
      }

      const userSnap = await adminDb.collection('users').doc(uid).get();
      const userData = userSnap.exists ? userSnap.data()! : {};
      const listingRef = adminDb.collection('marketplace_listings').doc();

      if (listingType === 'physical') {
        const category = sanitizePhysicalMarketplaceCategory(body.category);
        const condition = sanitizeItemCondition(body.condition);
        const fiatCurrency = sanitizeMarketplaceCurrency(body.fiatCurrency);
        const fiatPrice = Number(Number(body.fiatPrice || 0).toFixed(2));
        const location = sanitizePlainText(body.location, 80);

        if (!Number.isFinite(fiatPrice) || fiatPrice <= 0 || fiatPrice > 500_000_000) {
          return NextResponse.json(
            { error: 'Please enter a valid price greater than 0.' },
            { status: 400 }
          );
        }
        if (!location || location.length < 2) {
          return NextResponse.json(
            { error: 'Please enter your city or location (e.g. Lagos, Nigeria).' },
            { status: 400 }
          );
        }

        await listingRef.set({
          listingType: 'physical',
          creatorUid: uid,
          creatorName: userData.name || 'Member',
          creatorHandle: userData.handle || userData.username || 'member',
          creatorAvatar: userData.avatarUrl || '',
          creatorVerified: Boolean(userData.isVerified || userData.isPro),
          title,
          description,
          category,
          condition,
          location,
          fiatPrice,
          fiatCurrency,
          priceCoins: 0,
          coverImageUrl,
          images,
          deliveryUrl: '',
          deliveryInstructions: '',
          salesCount: 0,
          inquiriesCount: 0,
          status: 'active',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return NextResponse.json({
          success: true,
          listingId: listingRef.id,
          message: `"${title}" is now live in the Lonkind Community Market! Buyers can message you directly.`,
        });
      }

      // Digital Creator Product / Service (preserves existing 90% creator / 10% platform Coin split)
      const category = sanitizeMarketplaceCategory(body.category);
      const priceCoins = Math.floor(Number(body.priceCoins || 0));
      const deliveryUrl = String(body.deliveryUrl || '').trim();
      const deliveryInstructions = sanitizePlainText(body.deliveryInstructions, 500);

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

      await listingRef.set({
        listingType: 'digital',
        creatorUid: uid,
        creatorName: userData.name || 'Creator',
        creatorHandle: userData.handle || userData.username || 'creator',
        creatorAvatar: userData.avatarUrl || '',
        creatorVerified: Boolean(userData.isVerified || userData.isPro),
        title,
        description,
        category,
        coverImageUrl,
        images,
        priceCoins,
        fiatPrice: 0,
        fiatCurrency: 'NGN',
        deliveryUrl,
        deliveryInstructions,
        salesCount: 0,
        inquiriesCount: 0,
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return NextResponse.json({
        success: true,
        listingId: listingRef.id,
        message: `"${title}" is now live in the Lonkind Creator Shop (you keep 90% of every sale!).`,
      });
    }

    if (action === 'update_listing') {
      const listingId = String(body.listingId || '').trim();
      if (!listingId) return NextResponse.json({ error: 'Listing ID required.' }, { status: 400 });

      const ref = adminDb.collection('marketplace_listings').doc(listingId);
      const snap = await ref.get();
      if (!snap.exists || snap.data()?.creatorUid !== uid) {
        return NextResponse.json({ error: 'Listing not found or unauthorized.' }, { status: 404 });
      }

      const existing = snap.data()!;
      const listingType = sanitizeListingType(existing.listingType);
      const title = sanitizePlainText(body.title ?? existing.title, 90);
      const description = sanitizePlainText(body.description ?? existing.description, 800);
      const images =
        body.images !== undefined
          ? sanitizeMarketplaceImages(body.images, body.coverImageUrl)
          : sanitizeMarketplaceImages(existing.images, existing.coverImageUrl);

      if (!title || title.length < 3) {
        return NextResponse.json({ error: 'Title must be at least 3 characters.' }, { status: 400 });
      }

      const patch: Record<string, any> = {
        title,
        description,
        images,
        coverImageUrl: images[0] || '',
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (listingType === 'physical') {
        const fiatPrice = Number(Number(body.fiatPrice ?? existing.fiatPrice ?? 0).toFixed(2));
        const location = sanitizePlainText(body.location ?? existing.location, 80);
        if (!Number.isFinite(fiatPrice) || fiatPrice <= 0 || fiatPrice > 500_000_000) {
          return NextResponse.json({ error: 'Please enter a valid price greater than 0.' }, { status: 400 });
        }
        if (!location || location.length < 2) {
          return NextResponse.json({ error: 'Location is required.' }, { status: 400 });
        }
        patch.category = sanitizePhysicalMarketplaceCategory(body.category ?? existing.category);
        patch.condition = sanitizeItemCondition(body.condition ?? existing.condition);
        patch.fiatPrice = fiatPrice;
        patch.fiatCurrency = sanitizeMarketplaceCurrency(body.fiatCurrency ?? existing.fiatCurrency);
        patch.location = location;
      } else {
        const priceCoins = Math.floor(Number(body.priceCoins ?? existing.priceCoins ?? 0));
        const deliveryUrl = String(body.deliveryUrl ?? existing.deliveryUrl ?? '').trim();
        const deliveryInstructions = sanitizePlainText(
          body.deliveryInstructions ?? existing.deliveryInstructions ?? '',
          500
        );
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
            { error: 'Delivery URL must be a safe https:// link.' },
            { status: 400 }
          );
        }
        if (!deliveryUrl && !deliveryInstructions) {
          return NextResponse.json(
            { error: 'Provide either a safe download link or fulfillment instructions.' },
            { status: 400 }
          );
        }
        patch.category = sanitizeMarketplaceCategory(body.category ?? existing.category);
        patch.priceCoins = priceCoins;
        patch.deliveryUrl = deliveryUrl;
        patch.deliveryInstructions = deliveryInstructions;
      }

      await ref.update(patch);
      return NextResponse.json({ success: true, listingId, message: 'Listing updated successfully.' });
    }

    if (action === 'toggle_listing') {
      const listingId = String(body.listingId || '').trim();
      const rawStatus = String(body.status || 'active');
      const nextStatus = rawStatus === 'paused' ? 'paused' : rawStatus === 'sold' ? 'sold' : 'active';
      if (!listingId) return NextResponse.json({ error: 'Listing ID required.' }, { status: 400 });

      const ref = adminDb.collection('marketplace_listings').doc(listingId);
      const snap = await ref.get();
      if (!snap.exists || snap.data()?.creatorUid !== uid) {
        return NextResponse.json({ error: 'Listing not found or unauthorized.' }, { status: 404 });
      }
      await ref.update({ status: nextStatus, updatedAt: FieldValue.serverTimestamp() });
      return NextResponse.json({ success: true, listingId, status: nextStatus });
    }

    if (action === 'delete_listing') {
      const listingId = String(body.listingId || '').trim();
      if (!listingId) return NextResponse.json({ error: 'Listing ID required.' }, { status: 400 });

      const ref = adminDb.collection('marketplace_listings').doc(listingId);
      const [snap, callerSnap] = await Promise.all([
        ref.get(),
        adminDb.collection('users').doc(uid).get(),
      ]);
      const isSuperAdmin = callerSnap.exists && callerSnap.data()?.role === 'super_admin';
      if (!snap.exists || (snap.data()?.creatorUid !== uid && !isSuperAdmin)) {
        return NextResponse.json({ error: 'Listing not found or unauthorized.' }, { status: 404 });
      }
      await ref.delete();
      return NextResponse.json({ success: true, listingId, message: 'Listing deleted.' });
    }

    if (action === 'contact_seller') {
      const listingId = String(body.listingId || '').trim();
      const customNote = sanitizePlainText(body.message || '', 300);
      if (!listingId) return NextResponse.json({ error: 'Listing ID required.' }, { status: 400 });

      const listingRef = adminDb.collection('marketplace_listings').doc(listingId);
      const [listingSnap, buyerSnap] = await Promise.all([
        listingRef.get(),
        adminDb.collection('users').doc(uid).get(),
      ]);
      if (!listingSnap.exists) {
        return NextResponse.json({ error: 'Listing not found.' }, { status: 404 });
      }

      const listing = listingSnap.data()!;
      const sellerUid = String(listing.creatorUid || '');
      if (!sellerUid || sellerUid === uid) {
        return NextResponse.json({ error: 'You cannot message yourself about your own listing.' }, { status: 400 });
      }

      const sellerSnap = await adminDb.collection('users').doc(sellerUid).get();
      const buyerData = buyerSnap.exists ? buyerSnap.data()! : {};
      const sellerData = sellerSnap.exists ? sellerSnap.data()! : {};

      // Find or create existing 1-on-1 DM conversation between buyer and seller
      const existingConvosSnap = await adminDb
        .collection('conversations')
        .where('participantUids', 'array-contains', uid)
        .limit(50)
        .get();

      let conversationId = '';
      for (const docSnap of existingConvosSnap.docs) {
        const uids: string[] = Array.isArray(docSnap.data()?.participantUids)
          ? docSnap.data()!.participantUids
          : [];
        if (uids.length === 2 && uids.includes(sellerUid)) {
          conversationId = docSnap.id;
          break;
        }
      }

      if (!conversationId) {
        const newConvoRef = await adminDb.collection('conversations').add({
          participantUids: [uid, sellerUid],
          participants: [
            { uid, name: buyerData.name || 'Buyer', avatarUrl: buyerData.avatarUrl || '' },
            { uid: sellerUid, name: listing.creatorName || sellerData.name || 'Seller', avatarUrl: listing.creatorAvatar || sellerData.avatarUrl || '' },
          ],
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        conversationId = newConvoRef.id;
      }

      const priceDisplay =
        sanitizeListingType(listing.listingType) === 'physical'
          ? `${sanitizeMarketplaceCurrency(listing.fiatCurrency)} ${Number(listing.fiatPrice || 0).toLocaleString()}`
          : `${Number(listing.priceCoins || 0).toLocaleString()} Coins`;

      const inquiryText =
        customNote ||
        `Hi! I'm interested in "${listing.title}" (${priceDisplay}) on Lonkind Marketplace. Is it still available?`;

      await Promise.all([
        adminDb.collection('conversations').doc(conversationId).collection('messages').add({
          senderId: uid,
          text: `${inquiryText}\n\nItem: https://lonkind.com/marketplace?item=${listingId}`,
          type: 'text',
          marketplaceListingId: listingId,
          timestamp: FieldValue.serverTimestamp(),
        }),
        adminDb.collection('conversations').doc(conversationId).set(
          {
            lastMessage: inquiryText,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        listingRef.update({ inquiriesCount: FieldValue.increment(1) }).catch(() => {}),
        adminDb.collection('users').doc(sellerUid).collection('notifications').add({
          type: 'marketplace_inquiry',
          senderId: uid,
          senderName: buyerData.name || 'A buyer',
          message: `inquired about "${listing.title}" on Marketplace`,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        }),
      ]);

      return NextResponse.json({
        success: true,
        conversationId,
        sellerHandle: listing.creatorHandle || sellerData.handle || '',
        message: 'Inquiry sent to seller! Opening your Lonkind Messages.',
      });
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
        if (sanitizeListingType(listing.listingType) === 'physical') {
          throw new Error('PHYSICAL_USE_CHAT');
        }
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
    if (err?.message === 'PHYSICAL_USE_CHAT') {
      return NextResponse.json(
        { error: 'Local physical items use direct Message Seller chat rather than Coin checkout.' },
        { status: 400 }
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
