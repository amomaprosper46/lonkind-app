"use client";
import { useEffect, useState } from 'react';
import { auth } from '@/lib/firebase';
import { ensurePushTokenForUser, setupForegroundMessageListener } from '@/lib/fcm';
import { playNotificationSound } from '@/lib/notification-sound';
import { toast } from '@/hooks/use-toast';

const PUSH_BANNER_DISMISS_PREF = 'lonkind-push-dismissed';

interface NotificationPermissionProps {
  onPermissionChange?: (permission: NotificationPermission | 'unsupported') => void;
}

export const NotificationPermission = ({ onPermissionChange }: NotificationPermissionProps = {}) => {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported' | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      return;
    }
    setPermission(Notification.permission);
    try {
      setDismissed(window.localStorage.getItem(PUSH_BANNER_DISMISS_PREF) === '1');
    } catch {
      setDismissed(false);
    }
    const unsub = auth?.onAuthStateChanged?.((u) => {
      setIsSignedIn(Boolean(u));
    });
    return () => unsub?.();
  }, []);

  const requestPermission = async () => {
    const uid = auth?.currentUser?.uid;
    if (!uid) return;
    const result = await ensurePushTokenForUser(uid);
    setPermission(result.permission);
    onPermissionChange?.(result.permission);
    if (result.permission === 'granted') {
      await setupForegroundMessageListener((title, body) => {
        toast({ title, description: body });
      });
      void playNotificationSound({ force: true });
      toast({
        title: 'Push Alerts Enabled',
        description: 'You will now receive Lonkind alerts with our custom notification chime.',
      });
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(PUSH_BANNER_DISMISS_PREF, '1');
    } catch {}
  };

  // Never show to logged-out visitors, or if already granted/denied/unsupported/dismissed
  if (!isSignedIn || dismissed || permission !== 'default') return null;

  return (
    <div className="px-3 py-2 bg-card border-b border-border/60 flex items-center justify-between gap-3 text-xs">
      <span className="text-muted-foreground">Turn on push alerts for messages, comments, and live rooms.</span>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleDismiss}
          className="px-2 py-1 text-muted-foreground hover:text-foreground rounded-md"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={requestPermission}
          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-md"
        >
          Enable
        </button>
      </div>
    </div>
  );
};
