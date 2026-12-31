import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * GET /firebase-messaging-sw.js
 * Serves the Firebase Cloud Messaging service worker dynamically from runtime
 * `NEXT_PUBLIC_FIREBASE_*` environment variables so zero API keys are hardcoded in Git.
 */
export async function GET() {
  const firebaseConfig = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '',
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'lonkind.com',
    databaseURL:
      process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
      'https://impactful-ideas-default-rtdb.firebaseio.com',
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'impactful-ideas',
    storageBucket:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'impactful-ideas.firebasestorage.app',
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '494901200454',
    appId:
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:494901200454:web:0ea71cc5dbe22b22f6ac47',
  };

  const script = `importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp(${JSON.stringify(firebaseConfig, null, 2)});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const notificationTitle = payload?.notification?.title || payload?.data?.title || 'Lonkind';
  const data = payload?.data || {};
  const notificationOptions = {
    body: payload?.notification?.body || data.body || '',
    icon: '/logo.png?v=7',
    badge: '/logo.png?v=7',
    vibrate: [150, 75, 150],
    tag: data.notificationId || data.type || 'lonkind-alert',
    renotify: true,
    // Deep-link data for click navigation
    data,
    requireInteraction: false,
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

// Handle notification click — opens/focuses the app and navigates to the right page
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  let targetUrl = data.url || '/';

  // Fallback for notifications that didn't send an explicit data.url
  if (!data.url) {
    if (data.type === 'new_comment' && data.postId) {
      targetUrl = \`/?view=home&post=\${encodeURIComponent(data.postId)}\${data.commentId ? '&commentId=' + encodeURIComponent(data.commentId) : ''}\`;
    } else if ((data.type === 'new_reaction' || data.type === 'new_like') && data.postId) {
      targetUrl = \`/?view=home&post=\${encodeURIComponent(data.postId)}\`;
    } else if (data.type === 'new_comment' || data.type === 'new_reaction' || data.type === 'new_like') {
      targetUrl = '/?view=home';
    } else if (data.type === 'new_message' && data.conversationId) {
      targetUrl = \`/?view=messages&conversationId=\${encodeURIComponent(data.conversationId)}\`;
    } else if (data.type === 'new_follower' || data.type === 'friend_request' || data.type === 'friend_request_accepted' || data.type === 'follow_request_accepted') {
      targetUrl = data.senderHandle ? \`/profile/\${encodeURIComponent(data.senderHandle)}\` : '/?view=friends';
    } else if (
      data.type === 'payout_approved' ||
      data.type === 'payout_rejected' ||
      data.type === 'gift_received' ||
      data.type === 'coin_gift' ||
      data.type === 'tip_received'
    ) {
      targetUrl = '/?view=wallet';
    } else if (data.type === 'scheduled_live_started' && data.hostUid) {
      targetUrl = \`/?view=live&host=\${encodeURIComponent(data.hostUid)}\`;
    }
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // If app is already open, focus it and navigate
      for (const client of clientList) {
        if (client.url.includes(self.registration.scope) && 'focus' in client) {
          client.focus();
          if ('navigate' in client) {
            client.navigate(targetUrl);
          }
          return;
        }
      }
      // Otherwise open a new window
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
`;

  return new NextResponse(script, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
