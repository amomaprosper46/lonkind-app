'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '@/lib/firebase';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  AlertTriangle,
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { requestLonkindPermission } from '@/lib/lonkind-permissions';
import { flipActiveCameraTrack } from '@/lib/camera-flip';

interface UserProfile {
  uid: string;
  name: string;
  handle: string;
  avatarUrl: string;
}

interface CallViewProps {
  roomId: string;
  userId: string;
  userName: string;
  callType: 'audio' | 'video';
  callTargetUser: UserProfile;
  /** Explicit WebRTC role: caller passes true, receiver who tapped Answer passes false */
  isInitiator?: boolean;
  /** Optional incomingCalls doc reference to sync ringing / accepted / declined / ended live */
  callDocPath?: { targetUserId: string; callDocId: string };
  onEndCall: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 6,
};

function formatCallDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function CallView({
  roomId,
  userId,
  userName,
  callType,
  callTargetUser,
  isInitiator,
  callDocPath,
  onEndCall,
}: CallViewProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const endedOnceRef = useRef(false);
  const onEndCallRef = useRef(onEndCall);
  onEndCallRef.current = onEndCall;

  const [authError, setAuthError] = useState<string | null>(null);
  const [callStatus, setCallStatus] = useState<'ringing' | 'connecting' | 'connected'>(
    isInitiator === false ? 'connecting' : 'ringing'
  );
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCamOn, setIsCamOn] = useState(callType === 'video');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [isPortalReady, setIsPortalReady] = useState(false);

  useEffect(() => {
    setIsPortalReady(true);
  }, []);

  const isConnected = callStatus === 'connected';
  const signalingRoomId = `call_${roomId.replace(/[^a-zA-Z0-9_]/g, '_')}`;
  const isCaller = typeof isInitiator === 'boolean' ? isInitiator : userId < (callTargetUser?.uid || '');

  const finishCallOnce = (reasonToast?: string) => {
    if (endedOnceRef.current) return;
    endedOnceRef.current = true;
    if (reasonToast) {
      toast({ title: reasonToast });
    }
    onEndCallRef.current();
  };

  // Call duration timer once connected
  useEffect(() => {
    if (callStatus !== 'connected') return;
    setElapsedSec(0);
    const iv = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(iv);
  }, [callStatus]);

  // Outgoing telephone ringback tone (440Hz + 480Hz standard cadence) on caller side while ringing
  useEffect(() => {
    if (!isCaller || callStatus !== 'ringing' || typeof window === 'undefined') return;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    const playRingbackBurst = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!ctx) ctx = new AudioCtx();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});

        const now = ctx.currentTime;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.06, now + 0.04);
        gain.gain.setValueAtTime(0.06, now + 1.15);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);
        gain.connect(ctx.destination);

        [440, 480].forEach((freq) => {
          if (!ctx) return;
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          osc.connect(gain);
          osc.start(now);
          osc.stop(now + 1.32);
        });
      } catch (_) {}
    };

    playRingbackBurst();
    timer = setInterval(playRingbackBurst, 3200);

    return () => {
      if (timer) clearInterval(timer);
      if (ctx) ctx.close().catch(() => {});
    };
  }, [isCaller, callStatus]);

  // Listen to incomingCalls status document so Decline / Answer / Remote Hangup sync instantly
  useEffect(() => {
    if (!callDocPath?.targetUserId || !callDocPath?.callDocId) return;
    const callRef = doc(db, 'users', callDocPath.targetUserId, 'incomingCalls', callDocPath.callDocId);
    let sawAccepted = false;
    let isDisposed = false;
    let unsub: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryCount = 0;

    const attachCallDocListener = () => {
      if (isDisposed) return;
      unsub = onSnapshot(
        callRef,
        (snap) => {
          retryCount = 0;
          if (!snap.exists()) {
            // If caller cancelled or remote ended and deleted doc, close cleanly
            if (!isCaller || sawAccepted) {
              finishCallOnce('Call ended');
            }
            return;
          }
          const data = snap.data();
          if (data?.status === 'accepted') {
            sawAccepted = true;
            setCallStatus((prev) => (prev === 'ringing' ? 'connecting' : prev));
          } else if (data?.status === 'declined') {
            finishCallOnce(`${callTargetUser?.name || 'User'} declined the call`);
          } else if (data?.status === 'ended') {
            finishCallOnce('Call ended');
          }
        },
        () => {
          // Retry briefly if initial listener fired before caller's setDoc completed
          if (!isDisposed && retryCount < 4) {
            retryCount += 1;
            retryTimer = setTimeout(attachCallDocListener, 500);
          }
        }
      );
    };

    attachCallDocListener();

    return () => {
      isDisposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (unsub) unsub();
    };
  }, [callDocPath?.targetUserId, callDocPath?.callDocId, callTargetUser?.name, isCaller]);

  // Core WebRTC Peer Connection + Deterministic Firestore Signaling
  useEffect(() => {
    let isCancelled = false;
    let unsub: (() => void) | null = null;
    let candFlushTimer: ReturnType<typeof setTimeout> | null = null;
    let iceStallTimer: ReturnType<typeof setTimeout> | null = null;
    let hasSetRemoteAnswer = false;
    const myDocRef = doc(db, 'live_streams', signalingRoomId, 'viewers', userId);

    const startCall = async () => {
      const callPerm = await requestLonkindPermission(
        callType === 'video' ? 'camera_microphone' : 'microphone',
        { contextLabel: callType === 'video' ? 'Video Call' : 'Audio Call' }
      );
      if (!callPerm.allowed) {
        if (!isCancelled) {
          setAuthError('Tap Try Again when you are ready to allow microphone/camera access on Lonkind.');
        }
        return;
      }

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video:
            callType === 'video'
              ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
              : false,
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
          setIsCamOn(false);
        } catch {
          if (!isCancelled) {
            setAuthError('Please allow microphone/camera permissions in your browser to join the call.');
          }
          return;
        }
      }

      if (isCancelled || !stream) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      if (localVideoRef.current && callType === 'video') {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peerRef.current = pc;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream!);
      });

      const playRemoteMedia = () => {
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
          remoteAudioRef.current.play().catch(() => {
            if (!isCancelled) setNeedsAudioUnlock(true);
          });
        }
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStream;
          remoteVideoRef.current.play().catch(() => {});
        }
      };

      const remoteStream = new MediaStream();
      pc.ontrack = (event) => {
        if (event.streams?.[0]) {
          event.streams[0].getTracks().forEach((t) => {
            if (!remoteStream.getTracks().some((existing) => existing.id === t.id)) {
              remoteStream.addTrack(t);
            }
          });
        } else if (event.track) {
          if (!remoteStream.getTracks().some((existing) => existing.id === event.track.id)) {
            remoteStream.addTrack(event.track);
          }
        }

        if (event.track) {
          event.track.onunmute = () => {
            if (isCancelled) return;
            playRemoteMedia();
            if (pc.iceConnectionState !== 'failed' && pc.iceConnectionState !== 'closed') {
              setCallStatus('connected');
            }
          };
        }

        playRemoteMedia();
      };

      let iceRestartCount = 0;
      let currentOfferVersion = 1;

      const triggerCallerIceRestart = async () => {
        if (isCancelled || !isCaller || iceRestartCount >= 2) return;
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') return;
        iceRestartCount += 1;
        currentOfferVersion += 1;
        hasSetRemoteAnswer = false;
        try {
          pc.restartIce();
          const restartedOffer = await pc.createOffer({
            iceRestart: true,
            offerToReceiveAudio: true,
            offerToReceiveVideo: callType === 'video',
          });
          await pc.setLocalDescription(restartedOffer);
          await setDoc(
            myDocRef,
            {
              offer: { type: restartedOffer.type, sdp: restartedOffer.sdp },
              offerVersion: currentOfferVersion,
            },
            { merge: true }
          );
        } catch (err) {
          console.warn('ICE restart offer failed:', err);
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (isCancelled) return;
        const st = pc.iceConnectionState;
        if (st === 'connected' || st === 'completed') {
          if (iceStallTimer) {
            clearTimeout(iceStallTimer);
            iceStallTimer = null;
          }
          setCallStatus('connected');
          playRemoteMedia();
        } else if (st === 'checking') {
          if (isCaller && !iceStallTimer) {
            iceStallTimer = setTimeout(() => {
              iceStallTimer = null;
              void triggerCallerIceRestart();
            }, 8000);
          }
        } else if (st === 'failed' && isCaller) {
          void triggerCallerIceRestart();
        } else if (st === 'closed') {
          finishCallOnce('Call ended');
        }
      };

      pc.onconnectionstatechange = () => {
        if (isCancelled) return;
        if (pc.connectionState === 'connected') {
          if (iceStallTimer) {
            clearTimeout(iceStallTimer);
            iceStallTimer = null;
          }
          setCallStatus('connected');
          playRemoteMedia();
        } else if (pc.connectionState === 'closed') {
          finishCallOnce('Call ended');
        }
      };

      const myCandidates: RTCIceCandidateInit[] = [];
      const flushMyCandidates = () => {
        if (isCancelled || myCandidates.length === 0) return;
        setDoc(myDocRef, { candidates: [...myCandidates] }, { merge: true }).catch(() => {});
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          myCandidates.push(event.candidate.toJSON());
          if (!candFlushTimer) {
            candFlushTimer = setTimeout(() => {
              candFlushTimer = null;
              flushMyCandidates();
            }, 120);
          }
        } else {
          flushMyCandidates();
        }
      };

      // Write clean initial signaling doc (wiping any stale offer/answer/ended flags)
      await setDoc(myDocRef, {
        uid: userId,
        name: userName,
        role: isCaller ? 'caller' : 'callee',
        ended: false,
        joinedAt: serverTimestamp(),
        candidates: [],
      });

      // Deterministic Caller Offer: caller creates offer immediately so receiver answers instantly on tap!
      if (isCaller) {
        try {
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: callType === 'video',
          });
          await pc.setLocalDescription(offer);
          await setDoc(
            myDocRef,
            {
              offer: { type: offer.type, sdp: offer.sdp },
              offerVersion: currentOfferVersion,
            },
            { merge: true }
          );
        } catch (e) {
          console.warn('Error creating call offer:', e);
        }
      }

      let addedRemoteCands = 0;
      const pendingRemoteCands: RTCIceCandidateInit[] = [];
      let remotePeerSeen = false;
      let answeredOfferVersion = 0;
      let signalQueue: Promise<void> = Promise.resolve();

      const drainPendingCandidates = async () => {
        while (pendingRemoteCands.length > 0 && pc.remoteDescription) {
          const next = pendingRemoteCands.shift();
          if (!next) continue;
          try {
            await pc.addIceCandidate(new RTCIceCandidate(next));
          } catch (_) {}
        }
      };

      const viewersCol = collection(db, 'live_streams', signalingRoomId, 'viewers');
      unsub = onSnapshot(viewersCol, (snapshot) => {
        signalQueue = signalQueue.then(async () => {
          if (isCancelled) return;

          const remoteDoc = snapshot.docs.find((d) => d.id !== userId);
          if (!remoteDoc) {
            // If the remote peer previously joined and now deleted their doc, they hung up
            if (remotePeerSeen) {
              finishCallOnce('Call ended');
            }
            return;
          }

          remotePeerSeen = true;
          const remoteData = remoteDoc.data();

          if (remoteData.ended === true) {
            finishCallOnce('Call ended');
            return;
          }

          // Backup signaling: once remote callee enters room, caller leaves 'ringing' state immediately
          if (isCaller) {
            setCallStatus((prev) => (prev === 'ringing' ? 'connecting' : prev));
          }

          // Callee receives Caller's offer -> sets remote desc -> posts answer
          const remoteOfferVer = Number(remoteData.offerVersion || 1);
          if (!isCaller && remoteData.offer && remoteOfferVer > answeredOfferVersion) {
            answeredOfferVersion = remoteOfferVer;
            setCallStatus((prev) => (prev === 'connected' ? 'connected' : 'connecting'));
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(remoteData.offer));
              await drainPendingCandidates();
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await setDoc(
                myDocRef,
                {
                  answer: { type: answer.type, sdp: answer.sdp },
                  answerVersion: remoteOfferVer,
                },
                { merge: true }
              );
            } catch (e) {
              answeredOfferVersion = 0;
              console.warn('Error answering call offer:', e);
            }
          }

          // Caller receives Callee's answer -> sets remote desc cleanly without duplicate race
          const remoteAnswerVer = Number(remoteData.answerVersion || 1);
          if (
            isCaller &&
            remoteData.answer &&
            (!hasSetRemoteAnswer || remoteAnswerVer === currentOfferVersion) &&
            pc.signalingState === 'have-local-offer'
          ) {
            hasSetRemoteAnswer = true;
            setCallStatus((prev) => (prev === 'connected' ? 'connected' : 'connecting'));
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(remoteData.answer));
              await drainPendingCandidates();
            } catch (e) {
              hasSetRemoteAnswer = false;
              console.warn('Error setting call remote answer:', e);
            }
          }

          // Queue or immediately apply any new remote ICE candidates in deterministic order
          const remoteCands = Array.isArray(remoteData.candidates) ? remoteData.candidates : [];
          if (remoteCands.length > addedRemoteCands) {
            for (let i = addedRemoteCands; i < remoteCands.length; i++) {
              if (pc.remoteDescription) {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(remoteCands[i]));
                } catch (_) {}
              } else {
                pendingRemoteCands.push(remoteCands[i]);
              }
            }
            addedRemoteCands = remoteCands.length;
          }
        });
      });
    };

    startCall();

    return () => {
      isCancelled = true;
      if (candFlushTimer) clearTimeout(candFlushTimer);
      if (iceStallTimer) clearTimeout(iceStallTimer);
      if (unsub) unsub();
      setDoc(myDocRef, { ended: true }, { merge: true }).catch(() => {});
      setTimeout(() => {
        deleteDoc(myDocRef).catch(() => {});
      }, 600);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (peerRef.current) {
        try {
          peerRef.current.close();
        } catch (_) {}
        peerRef.current = null;
      }
    };
  }, [signalingRoomId, userId, userName, callType, isCaller]);

  const handleHangUpClick = async () => {
    if (callDocPath?.targetUserId && callDocPath?.callDocId) {
      const callRef = doc(db, 'users', callDocPath.targetUserId, 'incomingCalls', callDocPath.callDocId);
      await updateDoc(callRef, { status: 'ended', endedAt: serverTimestamp() }).catch(() => {});
      setTimeout(() => {
        deleteDoc(callRef).catch(() => {});
      }, 1000);
    }
    finishCallOnce();
  };

  const toggleMic = () => {
    const next = !isMicOn;
    setIsMicOn(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
  };

  const toggleCam = () => {
    const next = !isCamOn;
    setIsCamOn(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
  };

  const isFlippingCamRef = useRef(false);

  const flipCam = async () => {
    if (isFlippingCamRef.current) return;
    isFlippingCamRef.current = true;
    try {
      const camPerm = await requestLonkindPermission('camera', {
        contextLabel: 'Flip Camera',
        bypassIfPreApproved: true,
      });
      if (!camPerm.allowed) return;

      const res = await flipActiveCameraTrack({
        currentFacing: facingMode,
        currentStream: localStreamRef.current,
        videoElement: localVideoRef.current,
        peerConnections: peerRef.current ? [peerRef.current] : [],
        trackEnabled: isCamOn,
        idealWidth: 1280,
        idealHeight: 720,
      });

      if (res.switched) {
        setFacingMode(res.facingMode);
        if (res.stream) localStreamRef.current = res.stream;
      } else {
        toast({
          title: 'Camera switch unavailable',
          description:
            res.reason === 'no-other-camera'
              ? 'Only one physical camera was detected on this device.'
              : 'Could not switch cameras right now.',
        });
      }
    } catch (_) {
    } finally {
      isFlippingCamRef.current = false;
    }
  };

  const callOverlay = (
    <div className="fixed inset-0 w-screen h-[100dvh] m-0 p-0 z-[9999] bg-slate-950 flex flex-col items-center justify-center overflow-hidden select-none">
      {/* Dedicated remote audio element guarantees crisp voice playback on iOS/Android/Desktop */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {authError ? (
        <div className="max-w-md w-full mx-4 p-6 bg-slate-900/95 border border-red-500/40 rounded-2xl text-center shadow-2xl text-white">
          <AlertTriangle className="h-12 w-12 text-rose-500 mx-auto mb-3" />
          <h3 className="text-lg font-bold mb-2">Call Permission Required</h3>
          <p className="text-sm text-slate-300 mb-6">{authError}</p>
          <Button
            onClick={handleHangUpClick}
            className="bg-rose-600 hover:bg-rose-700 text-white font-bold px-6 py-2 rounded-full flex items-center gap-2 mx-auto"
          >
            <PhoneOff className="h-4 w-4" /> End Call
          </Button>
        </div>
      ) : (
        <>
          {/* Remote Video Stage */}
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted={callType === 'audio'}
            className={`w-full h-full object-cover ${
              callType === 'video' && isConnected ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          />

          {(callType === 'audio' || !isConnected) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-indigo-950/60 via-slate-950 to-black p-6 text-center">
              <div className="relative flex items-center justify-center mb-5">
                {!isConnected && (
                  <div className="absolute h-36 w-36 rounded-full bg-indigo-500/20 animate-ping" />
                )}
                <Avatar className="h-28 w-28 border-4 border-indigo-400 shadow-2xl">
                  <AvatarImage src={callTargetUser?.avatarUrl} alt={callTargetUser?.name} />
                  <AvatarFallback className="bg-indigo-600 text-white text-3xl font-bold">
                    {callTargetUser?.name?.charAt(0) || 'U'}
                  </AvatarFallback>
                </Avatar>
              </div>
              <h2 className="text-xl font-black text-white mb-1">
                {callTargetUser?.name || 'Lonkind User'}
              </h2>
              <div className="flex items-center gap-2 text-xs text-indigo-300 font-semibold">
                {!isConnected && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {callStatus === 'connected'
                    ? `Connected · ${formatCallDuration(elapsedSec)}`
                    : callStatus === 'connecting'
                    ? 'Connecting audio & video…'
                    : 'Ringing…'}
                </span>
              </div>
            </div>
          )}

          {/* Optional Autoplay Sound Unlock Pill when browser blocks unmuted remote audio */}
          {needsAudioUnlock && (
            <button
              type="button"
              onClick={() => {
                remoteAudioRef.current?.play().catch(() => {});
                remoteVideoRef.current?.play().catch(() => {});
                setNeedsAudioUnlock(false);
              }}
              className="absolute top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xl animate-bounce"
            >
              🔊 Tap to Enable Call Audio
            </button>
          )}

          {/* Top Connected Duration Pill for Video Calls */}
          {callType === 'video' && isConnected && (
            <div className="absolute top-6 left-4 z-20 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs font-bold text-white flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>{callTargetUser?.name}</span>
              <span className="text-slate-300 font-mono">{formatCallDuration(elapsedSec)}</span>
            </div>
          )}

          {/* Local Self-View PiP (when in video call) */}
          {callType === 'video' && (
            <div className="absolute top-6 right-4 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl overflow-hidden border-2 border-white/30 shadow-2xl bg-slate-900 z-20">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
                  isCamOn ? 'opacity-100' : 'opacity-20'
                }`}
              />
            </div>
          )}

          {/* Bottom Call Controls */}
          <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-30 flex items-center gap-4 px-6 py-3.5 rounded-full bg-slate-900/90 backdrop-blur-xl border border-white/15 shadow-2xl">
            <Button
              size="icon"
              variant="ghost"
              onClick={toggleMic}
              className={`h-12 w-12 rounded-full ${
                isMicOn
                  ? 'bg-slate-800 text-white hover:bg-slate-700'
                  : 'bg-rose-600 text-white hover:bg-rose-500'
              }`}
              title={isMicOn ? 'Mute Mic' : 'Unmute Mic'}
            >
              {isMicOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
            </Button>

            {callType === 'video' && (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={toggleCam}
                  className={`h-12 w-12 rounded-full ${
                    isCamOn
                      ? 'bg-slate-800 text-white hover:bg-slate-700'
                      : 'bg-rose-600 text-white hover:bg-rose-500'
                  }`}
                  title={isCamOn ? 'Turn Off Camera' : 'Turn On Camera'}
                >
                  {isCamOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={flipCam}
                  className="h-12 w-12 rounded-full bg-slate-800 text-white hover:bg-slate-700"
                  title="Flip Camera"
                >
                  <RefreshCw className="h-5 w-5" />
                </Button>
              </>
            )}

            <Button
              size="icon"
              onClick={handleHangUpClick}
              className="h-12 w-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/40"
              title="End Call"
            >
              <PhoneOff className="h-5 w-5" />
            </Button>
          </div>
        </>
      )}
    </div>
  );

  if (!isPortalReady || typeof document === 'undefined') {
    return null;
  }

  return createPortal(callOverlay, document.body);
}
