import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { sendWelcomeEmail } from '@/lib/email-otp-service';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!adminAuth || !adminDb) {
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;

    if (!uid) {
      return NextResponse.json({ error: 'Invalid user' }, { status: 400 });
    }

    const dbInstance = adminDb;
    const userRef = dbInstance.collection('users').doc(uid);

    // Resolve the primary super-admin account (@mow / role === 'super_admin')
    let adminUid: string | null = null;
    try {
      const byRole = await dbInstance.collection('users').where('role', '==', 'super_admin').limit(1).get();
      if (!byRole.empty) {
        adminUid = byRole.docs[0].id;
      } else {
        const byHandle = await dbInstance.collection('users').where('handle', '==', 'mow').limit(1).get();
        if (!byHandle.empty) {
          adminUid = byHandle.docs[0].id;
        }
      }
    } catch (_) {}

    if (!adminUid || uid === adminUid) {
      return NextResponse.json({ success: true, skippedAdmin: true });
    }

    const adminRef = dbInstance.collection('users').doc(adminUid);
    let grantedNow = false;
    let recipientEmail = String(decoded.email || '').trim().toLowerCase();
    let recipientName = String(decoded.name || '').trim();
    let recipientHandle = '';

    await dbInstance.runTransaction(async (tx: any) => {
      const [userSnap, adminSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(adminRef),
      ]);

      const userData = userSnap.exists ? userSnap.data() : {};
      if (
        userData?.welcomePackClaimed ||
        userData?.role === 'super_admin' ||
        userData?.isAdmin === true
      ) {
        return;
      }

      grantedNow = true;
      if (!recipientEmail && typeof userData?.email === 'string') {
        recipientEmail = userData.email.trim().toLowerCase();
      }
      if (!recipientName && typeof userData?.name === 'string') {
        recipientName = userData.name.trim();
      } else if (typeof userData?.name === 'string' && userData.name.trim()) {
        recipientName = userData.name.trim();
      }
      if (typeof userData?.handle === 'string') {
        recipientHandle = userData.handle.trim();
      }

      const adminData = adminSnap.exists
        ? adminSnap.data()
        : {
            name: 'Lonkind',
            handle: 'lonkind',
            avatarUrl: 'https://lonkind.com/logo.png',
          };

      const adminName = adminData?.name || 'Lonkind';
      const adminHandle = adminData?.handle || 'lonkind';
      const adminAvatar = adminData?.avatarUrl || 'https://lonkind.com/logo.png';

      // 1. Mark welcome pack claimed and increment new user's followingCount (+1 for following @lonkind) — NO free coins
      tx.set(
        userRef,
        {
          followingCount: FieldValue.increment(1),
          welcomePackClaimed: true,
          welcomePackClaimedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      // 2. Have the new user automatically follow @lonkind so they see official posts & live streams
      const userFollowingAdminRef = userRef.collection('following').doc(adminUid);
      tx.set(userFollowingAdminRef, {
        uid: adminUid,
        name: adminName,
        handle: adminHandle,
        avatarUrl: adminAvatar,
        followedAt: FieldValue.serverTimestamp(),
      });

      const adminFollowerRef = adminRef.collection('followers').doc(uid);
      tx.set(adminFollowerRef, {
        uid,
        name: userData?.name || decoded.name || 'New Creator',
        handle: userData?.handle || 'creator',
        avatarUrl: userData?.avatarUrl || decoded.picture || '',
        followedAt: FieldValue.serverTimestamp(),
      });

      tx.set(
        adminRef,
        {
          followersCount: FieldValue.increment(1),
        },
        { merge: true }
      );
    });

    // Welcome messages are now delivered via branded Email rather than DMs.
    let welcomeEmailSent = false;
    if (grantedNow && recipientEmail) {
      welcomeEmailSent = await sendWelcomeEmail({
        to: recipientEmail,
        recipientName,
        handle: recipientHandle,
      });
      if (welcomeEmailSent) {
        await userRef
          .set(
            {
              welcomeEmailSent: true,
              welcomeEmailSentAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          )
          .catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      grantedNow,
      welcomeEmailSent,
    });
  } catch (error: any) {
    console.error('[Welcome Pack API Error]:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
