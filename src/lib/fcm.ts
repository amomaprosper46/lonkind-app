import { getMessagingInstance, db } from './firebase';
import { getToken, onMessage, type Unsubscribe } from 'firebase/messaging';
import { doc, setDoc } from 'firebase/firestore';
import { initNotificationAudioUnlock, playNotificationSound } from './notification-sound';
import { requestLonkindPermission } from './lonkind-permissions';
import {
  detectClientDeviceLabelAsync,
  getOrCreateClientDeviceId,
} from './device-identity';

const VAPID_KEY = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
const FCM_SW_URL = '/firebase-messaging-sw.js';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

export interface PushTokenResult {
  token: string | null;
  permission: NotificationPermission | 'unsupported';
}

let activeForegroundUnsub: Unsubscribe | null = null;

/**
 * Registers the dedicated Firebase Cloud Messaging service worker on an isolated scope
 * so it never conflicts with the main PWA offline cache service worker (`/sw.js`).
 */
async function getMessagingServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return undefined;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
    if (existing) {
      existing.update().catch(() => {});
      return existing;
    }
    return await navigator.serviceWorker.register(FCM_SW_URL, {
      scope: FCM_SW_SCOPE,
      updateViaCache: 'none',
    });
  } catch {
    return undefined;
  }
}

/**
 * Ensures push notification permission is requested cleanly if not already granted,
 * retrieves the user's Web Push FCM token, saves it to `users/{uid}.fcmToken`,
 * and returns the token + permission state for features like "Remind Me".
 */
export async function ensurePushTokenForUser(uid: string): Promise<PushTokenResult> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { token: null, permission: 'unsupported' };
  }

  initNotificationAudioUnlock();

  try {
    let permission: NotificationPermission = Notification.permission;
    if (permission === 'default') {
      const preAuth = await requestLonkindPermission('notifications', {
        contextLabel: 'Push Alerts',
      });
      if (!preAuth.allowed) {
        return {
          token: null,
          permission: preAuth.status === 'blocked_in_browser' ? 'denied' : 'default',
        };
      }
      permission = await Notification.requestPermission();
    } else if (permission === 'denied') {
      await requestLonkindPermission('notifications', {
        contextLabel: 'Push Alerts',
      });
      return { token: null, permission: 'denied' };
    }
    if (permission !== 'granted') {
      return { token: null, permission };
    }

    const messaging = await getMessagingInstance();
    if (!messaging) {
      return { token: null, permission: 'unsupported' };
    }

    const serviceWorkerRegistration = await getMessagingServiceWorkerRegistration();
    const tokenOptions: { vapidKey?: string; serviceWorkerRegistration?: ServiceWorkerRegistration } = {};
    if (VAPID_KEY) {
      tokenOptions.vapidKey = VAPID_KEY;
    }
    if (serviceWorkerRegistration) {
      tokenOptions.serviceWorkerRegistration = serviceWorkerRegistration;
    }

    const token = await getToken(
      messaging,
      Object.keys(tokenOptions).length > 0 ? tokenOptions : undefined
    );

    if (token && uid) {
      try {
        const [deviceId, deviceName] = [
          getOrCreateClientDeviceId(),
          await detectClientDeviceLabelAsync(),
        ];
        const userRef = doc(db, 'users', uid);
        await setDoc(
          userRef,
          { fcmToken: token, lastDeviceName: deviceName },
          { merge: true }
        );
        if (deviceId) {
          await setDoc(
            doc(db, 'users', uid, 'trustedDevices', deviceId),
            {
              deviceId,
              deviceName,
              fcmToken: token,
              lastActiveAtMs: Date.now(),
              platform: navigator.platform || '',
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
        }
      } catch {
        // Non-fatal if profile doc update is throttled
      }
    }
    return { token: token || null, permission };
  } catch {
    return { token: null, permission: Notification.permission };
  }
}

/**
 * Requests notification permission and saves the FCM token to Firestore.
 * Uses the lazy getMessagingInstance() to ensure FCM is properly initialized.
 */
export async function requestNotificationPermission(uid: string) {
  await ensurePushTokenForUser(uid);
}

/**
 * Listens for foreground FCM push notifications, plays Lonkind's custom chime,
 * and invokes the provided UI callback (e.g. toast banner).
 * Replaces any existing foreground listener so duplicate chimes/toasts never stack.
 */
export async function setupForegroundMessageListener(
  onNotification?: (title: string, body: string, data?: Record<string, string>) => void
): Promise<() => void> {
  initNotificationAudioUnlock();

  // Clean up any previous listener before attaching a new one
  if (activeForegroundUnsub) {
    try {
      activeForegroundUnsub();
    } catch {
      // Ignore cleanup errors
    }
    activeForegroundUnsub = null;
  }

  try {
    const messaging = await getMessagingInstance();
    if (!messaging) return () => {};

    const unsub = onMessage(messaging, (payload) => {
      const title = payload.notification?.title || payload.data?.title || 'Lonkind';
      const body = payload.notification?.body || payload.data?.body || '';
      const data = payload.data as Record<string, string> | undefined;

      const dedupeKey = data?.notificationId || `${data?.type || 'fcm'}:${title}:${body}`;
      void playNotificationSound({ dedupeKey });

      if (onNotification) {
        onNotification(title, body, data);
      }
    });

    activeForegroundUnsub = unsub;
    return () => {
      if (activeForegroundUnsub === unsub) {
        activeForegroundUnsub = null;
      }
      unsub();
    };
  } catch {
    return () => {};
  }
}
