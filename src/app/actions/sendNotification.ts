'use server';
/**
 * @fileOverview Secure Firebase Cloud Messaging (FCM) delivery microservice engine.
 * Implements high-priority device waking configurations and automatic stale-token 
 * data cleaning logic for invalid notification tokens.
 */

import * as admin from 'firebase-admin';
import { adminDb as db } from '@/lib/firebase-admin';

interface NotificationResult {
  success: boolean;
  error?: string;
}

/**
 * Sends a highly targeted transactional or social push notification payload.
 * Automatically strips stale or revoked device tokens from the Firestore user document upon delivery failure.
 */
const pushNotificationRateLimit = new Map<string, number>();

function buildFcmMessagePayload(
  token: string,
  title: string,
  body: string,
  data?: Record<string, string>
): admin.messaging.Message {
  return {
    token,
    notification: { title, body },
    data: data || {},
    android: {
      priority: 'high',
      notification: {
        channelId: 'lonkind_alerts_channel',
        sound: 'default',
        clickAction: 'FLUTTER_NOTIFICATION_CLICK',
      },
    },
    apns: {
      payload: {
        aps: {
          alert: { title, body },
          sound: 'default',
          badge: 1,
        },
      },
    },
    webpush: {
      headers: { Urgency: 'high' },
      notification: {
        title,
        body,
        icon: '/logo.png?v=5',
        badge: '/logo.png?v=5',
      },
      fcmOptions: { link: data?.url || '/' },
    },
  };
}

export async function sendPushNotificationToToken(
  token: string,
  title: string,
  body: string,
  data?: Record<string, string>
): Promise<NotificationResult> {
  if (!token || !title || !body) {
    return { success: false, error: 'Missing required notification fields.' };
  }
  try {
    await admin.messaging().send(buildFcmMessagePayload(token, title, body, data));
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error?.message || 'Targeted token send failed.' };
  }
}

export async function sendPushNotification(
  recipientUid: string, 
  title: string, 
  body: string, 
  data?: Record<string, string>
): Promise<NotificationResult> {
  if (!recipientUid || !title || !body) {
    return { success: false, error: 'Missing required notification fields.' };
  }

  const lastSent = pushNotificationRateLimit.get(recipientUid) || 0;
  if (Date.now() - lastSent < 3_000) {
    return { success: false, error: 'Rate limit exceeded for recipient.' };
  }
  pushNotificationRateLimit.set(recipientUid, Date.now());
  
  const userRef = db.collection('users').doc(recipientUid);

  try {
    // 1. Recover device authorization tokens from secure user collections
    const userDoc = await userRef.get();
    if (!userDoc.exists) {
      return { success: false, error: 'Target user record not found.' };
    }

    const userData = userDoc.data();
    const token = userData?.fcmToken;

    if (!token) {
      return { success: false, error: 'Notification tracking omitted. Device token not registered.' };
    }

    /**
     * 2. Comprehensive OS Configuration Mapping
     * Explicit platform instructions ensure real-time delivery behavior,
     * waking sleeping screens and applying badge icons uniformly.
     */
    const message = buildFcmMessagePayload(token, title, body, data);

    // 3. Dispatch payload straight to FCM Cloud Systems
    await admin.messaging().send(message);
    console.log(`[FCM SUCCESS]: Notification successfully routed to user: ${recipientUid}`);
    return { success: true };

  } catch (error: any) {
    console.error(`[FCM FAILURE]: Exception encountered routing to user ${recipientUid}:`, error);

    /**
     * 4. Automatic Self-Healing Token Lifecycle Clean-up
     * Detects if the device has uninstalled the application or revoked its background permissions.
     * Stale tokens are immediately removed from Firestore to prevent resource waste.
     */
    const invalidTokenErrorCodes = [
      'messaging/registration-token-not-registered',
      'messaging/invalid-argument',
    ];

    if (invalidTokenErrorCodes.includes(error.code) || error.message?.includes('not registered')) {
      console.warn(`[DATA MAINTENANCE]: Pruning invalid/stale device token from document profile: ${recipientUid}`);
      try {
        await userRef.update({
          fcmToken: admin.firestore.FieldValue.delete(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } catch (dbCleanupError) {
        console.error('Data purging tracking loop broken:', dbCleanupError);
      }
    }

    return { success: false, error: error.message || 'An operational messaging error occurred.' };
  }
}