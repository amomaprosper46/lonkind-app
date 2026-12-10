'use client';

import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, doc, deleteDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Phone, PhoneOff, Video, Volume2 } from 'lucide-react';
import { useLiveUserProfile } from '@/hooks/use-live-user-profile';
import dynamic from 'next/dynamic';

const CallView = dynamic(() => import('./call-view'), { ssr: false });

interface IncomingCallDoc {
  id: string;
  roomId: string;
  callType: 'audio' | 'video';
  callerUid: string;
  callerName: string;
  callerAvatar: string;
  status: string;
  createdAt?: any;
}

function IncomingCallCard({
  call,
  onAccept,
  onDecline,
}: {
  call: IncomingCallDoc;
  onAccept: (call: IncomingCallDoc) => void;
  onDecline: (call: IncomingCallDoc) => void;
}) {
  const liveCaller = useLiveUserProfile(call.callerUid, call.callerAvatar, call.callerName);

  // Real phone ringtone (MP3 + Web Audio classic telephone fallback + mobile vibration + background browser notification)
  useEffect(() => {
    let mp3Audio: HTMLAudioElement | null = null;
    let ctx: AudioContext | null = null;
    let ringInterval: ReturnType<typeof setInterval> | null = null;
    let vibInterval: ReturnType<typeof setInterval> | null = null;
    let stopped = false;

    const triggerVibration = () => {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([450, 220, 450]);
        }
      } catch (_) {}
    };

    const playFallbackPhoneRing = () => {
      if (stopped) return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!ctx) ctx = new AudioCtx();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});

        const now = ctx.currentTime;
        // Authentic classic dual-tone double-ring phone burst (440Hz + 480Hz)
        [0, 0.45].forEach((offset) => {
          if (!ctx) return;
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.linearRampToValueAtTime(0.18, now + offset + 0.03);
          gain.gain.setValueAtTime(0.18, now + offset + 0.3);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.36);
          gain.connect(ctx.destination);

          [440, 480].forEach((freq) => {
            if (!ctx) return;
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + offset);
            osc.connect(gain);
            osc.start(now + offset);
            osc.stop(now + offset + 0.38);
          });
        });
      } catch (_) {}
    };

    const startRinging = () => {
      triggerVibration();
      vibInterval = setInterval(triggerVibration, 2200);

      try {
        mp3Audio = new Audio('/sounds/call-ringtone.mp3');
        mp3Audio.loop = true;
        mp3Audio.volume = 0.92;
        mp3Audio.play().catch(() => {
          // If MP3 failed or autoplay blocked, use fallback dual-tone phone ring
          playFallbackPhoneRing();
          ringInterval = setInterval(playFallbackPhoneRing, 2400);
        });
      } catch {
        playFallbackPhoneRing();
        ringInterval = setInterval(playFallbackPhoneRing, 2400);
      }
    };

    startRinging();

    // If browser blocked autoplay before user interaction, start ringing immediately on first tap/click
    const unlockOnGesture = () => {
      if (stopped) return;
      if (mp3Audio && mp3Audio.paused) {
        mp3Audio.play().catch(() => {});
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlockOnGesture, { once: true });

    // Surface OS browser notification if user is in another tab
    try {
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        document.hidden
      ) {
        new Notification(
          call.callType === 'video'
            ? `Incoming Video Call — ${liveCaller.name}`
            : `Incoming Audio Call — ${liveCaller.name}`,
          {
            body: 'Return to Lonkind to answer or decline.',
            icon: liveCaller.avatarUrl || '/icon-192x192.png?v=5',
            tag: `lonkind-call-${call.id}`,
          }
        );
      }
    } catch (_) {}

    return () => {
      stopped = true;
      window.removeEventListener('pointerdown', unlockOnGesture);
      if (ringInterval) clearInterval(ringInterval);
      if (vibInterval) clearInterval(vibInterval);
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(0);
        }
      } catch (_) {}
      if (mp3Audio) {
        mp3Audio.pause();
        mp3Audio.src = '';
        mp3Audio = null;
      }
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    };
  }, [call.id, call.callType, liveCaller.name, liveCaller.avatarUrl]);

  return (
    <div className="fixed top-4 sm:top-20 left-1/2 -translate-x-1/2 z-[120] w-[94vw] max-w-md rounded-2xl border-2 border-emerald-500/60 bg-slate-950/95 backdrop-blur-xl p-4 shadow-[0_12px_48px_rgba(16,185,129,0.35)] animate-in fade-in slide-in-from-top-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <span className="absolute -inset-1.5 rounded-full bg-emerald-500/30 animate-ping" />
            <Avatar className="relative h-12 w-12 ring-2 ring-emerald-500 ring-offset-2 ring-offset-slate-950">
              <AvatarImage src={liveCaller.avatarUrl} alt={liveCaller.name} />
              <AvatarFallback className="bg-indigo-600 text-white font-bold">
                {liveCaller.name.charAt(0)}
              </AvatarFallback>
            </Avatar>
            <span className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
              {call.callType === 'video' ? <Video className="h-3 w-3" /> : <Phone className="h-3 w-3" />}
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-white truncate">{liveCaller.name}</p>
            <p className="text-xs text-emerald-400 font-semibold animate-pulse flex items-center gap-1">
              <Volume2 className="h-3 w-3 shrink-0" />
              {call.callType === 'video' ? 'Incoming Video Call…' : 'Incoming Audio Call…'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="destructive"
            onClick={() => onDecline(call)}
            className="rounded-full h-11 w-11 p-0 bg-rose-600 hover:bg-rose-500 shadow-lg shadow-rose-600/30"
            title="Decline Call"
          >
            <PhoneOff className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            onClick={() => onAccept(call)}
            className="rounded-full h-11 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-1.5 shadow-lg shadow-emerald-600/40"
          >
            {call.callType === 'video' ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
            Answer
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function IncomingCallOverlay({
  currentUserUid,
  currentUserName,
}: {
  currentUserUid?: string;
  currentUserName?: string;
}) {
  const [incomingCalls, setIncomingCalls] = useState<IncomingCallDoc[]>([]);
  const [activeCall, setActiveCall] = useState<IncomingCallDoc | null>(null);

  useEffect(() => {
    if (!currentUserUid) return;
    const ref = collection(db, 'users', currentUserUid, 'incomingCalls');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const now = Date.now();
        const list: IncomingCallDoc[] = [];
        snap.docs.forEach((d) => {
          const data = d.data();
          const createdMs = data.createdAt?.toMillis ? data.createdAt.toMillis() : now;
          // Ignore stale call documents older than 90 seconds
          if (now - createdMs < 90_000 && data.status === 'ringing') {
            list.push({ id: d.id, ...(data as any) });
          }
        });
        setIncomingCalls(list);
      },
      (err) => {
        console.warn('Incoming call listener warning:', err);
      }
    );
    return () => unsub();
  }, [currentUserUid]);

  const handleAccept = async (call: IncomingCallDoc) => {
    setActiveCall(call);
    if (currentUserUid) {
      // Mark accepted so caller immediately transitions from Ringing -> Connecting
      updateDoc(doc(db, 'users', currentUserUid, 'incomingCalls', call.id), {
        status: 'accepted',
        acceptedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const handleDecline = async (call: IncomingCallDoc) => {
    if (currentUserUid) {
      const ref = doc(db, 'users', currentUserUid, 'incomingCalls', call.id);
      await updateDoc(ref, {
        status: 'declined',
        declinedAt: serverTimestamp(),
      }).catch(() => {});
      setTimeout(() => {
        deleteDoc(ref).catch(() => {});
      }, 1800);
    }
  };

  const handleEndActiveCall = () => {
    const closing = activeCall;
    setActiveCall(null);
    if (closing && currentUserUid) {
      const ref = doc(db, 'users', currentUserUid, 'incomingCalls', closing.id);
      updateDoc(ref, { status: 'ended', endedAt: serverTimestamp() }).catch(() => {});
      setTimeout(() => {
        deleteDoc(ref).catch(() => {});
      }, 1000);
    }
  };

  if (!currentUserUid) return null;

  return (
    <>
      {!activeCall && incomingCalls.length > 0 && (
        <IncomingCallCard
          call={incomingCalls[0]}
          onAccept={handleAccept}
          onDecline={handleDecline}
        />
      )}

      {activeCall && (
        <CallView
          roomId={activeCall.roomId}
          userId={currentUserUid}
          userName={currentUserName || 'Me'}
          callType={activeCall.callType}
          isInitiator={false}
          callDocPath={{ targetUserId: currentUserUid, callDocId: activeCall.id }}
          callTargetUser={{
            uid: activeCall.callerUid,
            name: activeCall.callerName,
            handle: '',
            avatarUrl: activeCall.callerAvatar,
          }}
          onEndCall={handleEndActiveCall}
        />
      )}
    </>
  );
}
