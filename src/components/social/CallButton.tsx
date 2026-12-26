'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Video, Phone } from 'lucide-react';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth, db } from '@/lib/firebase';
import {
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  getDoc,
  serverTimestamp,
  addDoc,
  collection,
} from 'firebase/firestore';
import { getCallRoomId } from '@/lib/zego';
import { sendClientPushNotification } from '@/lib/push-client';
import { toast } from '@/hooks/use-toast';
import dynamic from 'next/dynamic';

const CallView = dynamic(() => import('./call-view'), { ssr: false });

interface CallButtonProps {
  targetUserId?: string;
  targetUserName?: string;
  targetUserAvatar?: string;
  conversationId?: string | null;
  compact?: boolean;
}

export function CallButton({
  targetUserId,
  targetUserName = 'User',
  targetUserAvatar = '',
  conversationId,
  compact = false,
}: CallButtonProps) {
  const [user] = useAuthState(auth);
  const [activeSession, setActiveSession] = useState<{
    type: 'audio' | 'video';
    sessionRoomId: string;
    callDocId: string;
  } | null>(null);

  if (!targetUserId || !user || targetUserId === user.uid) return null;

  const baseRoomId = getCallRoomId(user.uid, targetUserId);

  const startCallSession = async (type: 'audio' | 'video') => {
    const sessionRoomId = `${baseRoomId}_${Date.now()}`;
    const incomingCallDocId = baseRoomId.replace(/[^a-zA-Z0-9_]/g, '_');

    try {
      // Load real caller name & avatar from Firestore profile if available
      let callerName = user.displayName || 'Lonkind Member';
      let callerAvatar = user.photoURL || '';
      try {
        const meSnap = await getDoc(doc(db, 'users', user.uid));
        if (meSnap.exists()) {
          const d = meSnap.data();
          if (d?.name) callerName = String(d.name);
          if (d?.avatarUrl) callerAvatar = String(d.avatarUrl);
        }
      } catch (_) {}

      // 1. Write incomingCalls doc FIRST so CallView's listener never hits permission-denied on missing doc
      const incomingCallRef = doc(db, 'users', targetUserId, 'incomingCalls', incomingCallDocId);
      await setDoc(incomingCallRef, {
        roomId: sessionRoomId,
        baseRoomId,
        callType: type,
        callerUid: user.uid,
        callerName,
        callerAvatar,
        status: 'ringing',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setActiveSession({
        type,
        sessionRoomId,
        callDocId: incomingCallDocId,
      });

      // 2. Log call event inside the conversation thread if conversationId is known
      if (conversationId) {
        const callText = type === 'video' ? '📹 Started a video call' : '📞 Started an audio call';
        await addDoc(collection(db, 'conversations', conversationId, 'messages'), {
          senderId: user.uid,
          text: callText,
          type: 'text',
          isCallEvent: true,
          callType: type,
          read: false,
          timestamp: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(doc(db, 'conversations', conversationId), {
          lastMessage: {
            text: callText,
            senderId: user.uid,
            type: 'text',
            read: false,
            timestamp: serverTimestamp(),
          },
        }).catch(() => {});
      }

      // 3. Send push notification for background/locked mobile devices
      sendClientPushNotification(
        targetUserId,
        type === 'video'
          ? `📹 Incoming Video Call from ${callerName}`
          : `📞 Incoming Audio Call from ${callerName}`,
        'Tap to answer the call on Lonkind.',
        { url: `/?view=messages`, type: 'incoming_call', roomId: sessionRoomId, callType: type }
      ).catch(() => {});
    } catch (err: any) {
      console.error('Could not write incoming call signal:', err);
      toast({
        variant: 'destructive',
        title: 'Call Could Not Ring',
        description: 'Could not reach the recipient right now. Please try again.',
      });
    }
  };

  const endCallSession = async () => {
    const closing = activeSession;
    setActiveSession(null);
    if (!closing) return;
    try {
      const incomingCallRef = doc(db, 'users', targetUserId, 'incomingCalls', closing.callDocId);
      await updateDoc(incomingCallRef, {
        status: 'ended',
        endedAt: serverTimestamp(),
      }).catch(() => {});
      setTimeout(() => {
        deleteDoc(incomingCallRef).catch(() => {});
      }, 1000);
    } catch (_) {}
  };

  return (
    <>
      <div className="flex gap-1.5 items-center shrink-0">
        <Button
          variant="ghost"
          size="icon"
          title={`Audio Call ${targetUserName}`}
          onClick={(e) => {
            e.stopPropagation();
            startCallSession('audio');
          }}
          className={
            compact
              ? 'h-7 w-7 rounded-full text-emerald-500 hover:text-emerald-400 hover:bg-emerald-500/10'
              : 'h-9 w-9 rounded-full text-emerald-500 hover:text-emerald-400 hover:bg-emerald-500/10 border border-emerald-500/20'
          }
        >
          <Phone className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title={`Video Call ${targetUserName}`}
          onClick={(e) => {
            e.stopPropagation();
            startCallSession('video');
          }}
          className={
            compact
              ? 'h-7 w-7 rounded-full text-indigo-400 hover:text-indigo-300 hover:bg-indigo-500/10'
              : 'h-9 w-9 rounded-full text-indigo-400 hover:text-indigo-300 hover:bg-indigo-500/10 border border-indigo-500/20'
          }
        >
          <Video className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        </Button>
      </div>

      {activeSession && (
        <CallView
          roomId={activeSession.sessionRoomId}
          userId={user.uid}
          userName={user.displayName || 'Lonkind User'}
          callType={activeSession.type}
          isInitiator={true}
          callDocPath={{ targetUserId, callDocId: activeSession.callDocId }}
          callTargetUser={{
            uid: targetUserId,
            name: targetUserName,
            handle: '',
            avatarUrl: targetUserAvatar,
          }}
          onEndCall={endCallSession}
        />
      )}
    </>
  );
}
