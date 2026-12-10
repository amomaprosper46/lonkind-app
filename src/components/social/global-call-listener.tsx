'use client';

import dynamic from 'next/dynamic';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from '@/lib/firebase';

const IncomingCallOverlay = dynamic(() => import('./incoming-call-overlay'), {
  ssr: false,
});

/**
 * Mounted once in RootLayout so signed-in users receive incoming audio/video
 * call rings on EVERY Lonkind page (Home, Profile, Matching, Marketplace, Settings).
 */
export default function GlobalCallListener() {
  const [user] = useAuthState(auth);
  if (!user?.uid) return null;
  return (
    <IncomingCallOverlay
      currentUserUid={user.uid}
      currentUserName={user.displayName || 'Lonkind Member'}
    />
  );
}
