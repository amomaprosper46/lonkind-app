'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import {
  AlertTriangle,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { requestLonkindPermission } from '@/lib/lonkind-permissions';
import { flipActiveCameraTrack } from '@/lib/camera-flip';
import { isGroupAdmin, type GroupActiveCall, type GroupRecord } from '@/lib/group-utils';
import type { CurrentUser } from './social-dashboard';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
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
  ],
  iceCandidatePoolSize: 6,
};

interface CallPeer {
  uid: string;
  name: string;
  avatarUrl: string;
  callType: 'audio' | 'video';
}

interface RemoteMediaEntry {
  uid: string;
  stream: MediaStream;
}

interface GroupCallDialogProps {
  group: GroupRecord;
  activeCall: GroupActiveCall;
  currentUser: CurrentUser;
  onLeave: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function RemotePeerTile({
  peer,
  mediaStream,
  callType,
}: {
  peer: CallPeer;
  mediaStream?: MediaStream;
  callType: 'audio' | 'video';
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [hasVideoTrack, setHasVideoTrack] = useState(false);

  useEffect(() => {
    if (!mediaStream) return;
    if (videoRef.current) {
      videoRef.current.srcObject = mediaStream;
      videoRef.current.play().catch(() => {});
    }
    if (audioRef.current) {
      audioRef.current.srcObject = mediaStream;
      audioRef.current.play().catch(() => {});
    }
    const updateTrackState = () => {
      setHasVideoTrack(mediaStream.getVideoTracks().some((t) => t.readyState === 'live'));
    };
    updateTrackState();
    mediaStream.addEventListener('addtrack', updateTrackState);
    mediaStream.addEventListener('removetrack', updateTrackState);
    return () => {
      mediaStream.removeEventListener('addtrack', updateTrackState);
      mediaStream.removeEventListener('removetrack', updateTrackState);
    };
  }, [mediaStream]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-slate-900 flex flex-col items-center justify-center min-h-[180px] aspect-video">
      <audio ref={audioRef} autoPlay playsInline />
      {callType === 'video' && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${hasVideoTrack ? 'block' : 'hidden'}`}
        />
      )}
      {(!hasVideoTrack || callType === 'audio') && (
        <div className="flex flex-col items-center gap-2 p-4">
          <Avatar className="h-16 w-16 border-2 border-indigo-400/50">
            <AvatarImage src={peer.avatarUrl} alt={peer.name} />
            <AvatarFallback>{peer.name.charAt(0)}</AvatarFallback>
          </Avatar>
          <span className="text-sm font-semibold text-white">{peer.name}</span>
          <span className="text-[11px] text-emerald-400">
            {mediaStream ? 'Connected' : 'Connecting...'}
          </span>
        </div>
      )}
      <div className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-0.5 text-xs font-semibold text-white backdrop-blur-sm">
        {peer.name}
      </div>
    </div>
  );
}

export default function GroupCallDialog({
  group,
  activeCall,
  currentUser,
  onLeave,
}: GroupCallDialogProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const processedSignalIdsRef = useRef<Set<string>>(new Set());
  const isEndingRef = useRef(false);

  const [isPortalReady, setIsPortalReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCamOn, setIsCamOn] = useState(activeCall.callType === 'video');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [peers, setPeers] = useState<CallPeer[]>([]);
  const [remoteMediaList, setRemoteMediaList] = useState<RemoteMediaEntry[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);

  const canEndForEveryone =
    currentUser.uid === activeCall.hostUid || isGroupAdmin(group, currentUser.uid);

  useEffect(() => {
    setIsPortalReady(true);
  }, []);

  useEffect(() => {
    const iv = window.setInterval(() => setElapsedSec((prev) => prev + 1), 1000);
    return () => window.clearInterval(iv);
  }, []);

  const syncRemoteMediaState = useCallback(() => {
    setRemoteMediaList(
      Array.from(remoteStreamsRef.current.entries()).map(([uid, stream]) => ({ uid, stream }))
    );
  }, []);

  const closePeerConnection = useCallback(
    (remoteUid: string) => {
      const pc = peersMapRef.current.get(remoteUid);
      if (pc) {
        try {
          pc.close();
        } catch {}
        peersMapRef.current.delete(remoteUid);
      }
      if (remoteStreamsRef.current.has(remoteUid)) {
        remoteStreamsRef.current.delete(remoteUid);
        syncRemoteMediaState();
      }
      pendingIceRef.current.delete(remoteUid);
    },
    [syncRemoteMediaState]
  );

  const createPeerConnection = useCallback(
    (remoteUid: string): RTCPeerConnection => {
      const existing = peersMapRef.current.get(remoteUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersMapRef.current.set(remoteUid, pc);

      const stream = localStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      }

      const remoteStream = new MediaStream();
      remoteStreamsRef.current.set(remoteUid, remoteStream);

      pc.ontrack = (event) => {
        if (event.streams?.[0]) {
          event.streams[0].getTracks().forEach((t) => {
            if (!remoteStream.getTracks().some((ex) => ex.id === t.id)) {
              remoteStream.addTrack(t);
            }
          });
        } else if (event.track) {
          remoteStream.addTrack(event.track);
        }
        syncRemoteMediaState();
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        addDoc(collection(db, 'groups', group.id, 'call_signals'), {
          roomId: activeCall.roomId,
          fromUid: currentUser.uid,
          toUid: remoteUid,
          type: 'candidate',
          candidate: event.candidate.toJSON(),
          createdAt: serverTimestamp(),
        }).catch(() => {});
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeerConnection(remoteUid);
        }
      };

      return pc;
    },
    [activeCall.roomId, closePeerConnection, currentUser.uid, group.id, syncRemoteMediaState]
  );

  // Close call automatically if host clears activeCall
  useEffect(() => {
    if (!group.activeCall || group.activeCall.roomId !== activeCall.roomId) {
      if (!isEndingRef.current) {
        toast({ title: 'Group Call Ended', description: 'The host ended the group call.' });
        onLeave();
      }
    }
  }, [group.activeCall, activeCall.roomId, onLeave]);

  // Initialize local media, register peer doc, connect to other peers & exchange signals
  useEffect(() => {
    let cancelled = false;
    let unsubPeers: (() => void) | null = null;
    let unsubSignals: (() => void) | null = null;
    const peerDocRef = doc(db, 'groups', group.id, 'call_peers', currentUser.uid);

    const startGroupCall = async () => {
      setIsInitializing(true);
      setMediaError(null);

      const perm = await requestLonkindPermission(
        activeCall.callType === 'video' ? 'camera_microphone' : 'microphone',
        { contextLabel: activeCall.callType === 'video' ? 'Group Video Call' : 'Group Audio Call' }
      );
      if (!perm.allowed) {
        if (!cancelled) {
          setMediaError('Allow microphone/camera permissions to join the group call.');
          setIsInitializing(false);
        }
        return;
      }

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video:
            activeCall.callType === 'video'
              ? { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 } }
              : false,
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
          setIsCamOn(false);
        } catch {
          if (!cancelled) {
            setMediaError('Could not access microphone or camera.');
            setIsInitializing(false);
          }
          return;
        }
      }

      if (cancelled || !stream) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      if (localVideoRef.current && activeCall.callType === 'video') {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
      setIsInitializing(false);

      await setDoc(peerDocRef, {
        uid: currentUser.uid,
        name: currentUser.name,
        avatarUrl: currentUser.avatarUrl || '',
        callType: activeCall.callType,
        roomId: activeCall.roomId,
        joinedAt: serverTimestamp(),
      });

      const peersQ = query(
        collection(db, 'groups', group.id, 'call_peers'),
        where('roomId', '==', activeCall.roomId)
      );

      unsubPeers = onSnapshot(peersQ, async (snap) => {
        const activePeers: CallPeer[] = [];
        const activeRemoteUids = new Set<string>();

        snap.docs.forEach((d) => {
          const data = d.data() || {};
          const uid = String(data.uid || d.id);
          if (uid === currentUser.uid) return;
          activeRemoteUids.add(uid);
          activePeers.push({
            uid,
            name: String(data.name || 'Member'),
            avatarUrl: String(data.avatarUrl || ''),
            callType: data.callType === 'video' ? 'video' : 'audio',
          });
        });

        setPeers(activePeers);

        for (const existingUid of Array.from(peersMapRef.current.keys())) {
          if (!activeRemoteUids.has(existingUid)) {
            closePeerConnection(existingUid);
          }
        }

        // Deterministic tie-breaker: smaller UID initiates WebRTC offer
        for (const remote of activePeers) {
          if (currentUser.uid < remote.uid && !peersMapRef.current.has(remote.uid)) {
            try {
              const pc = createPeerConnection(remote.uid);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              await addDoc(collection(db, 'groups', group.id, 'call_signals'), {
                roomId: activeCall.roomId,
                fromUid: currentUser.uid,
                toUid: remote.uid,
                type: 'offer',
                sdp: offer.sdp,
                createdAt: serverTimestamp(),
              });
            } catch (err) {
              console.warn('[GroupCall] Offer error:', err);
            }
          }
        }
      });

      const signalsQ = query(
        collection(db, 'groups', group.id, 'call_signals'),
        where('toUid', '==', currentUser.uid)
      );

      unsubSignals = onSnapshot(signalsQ, async (snap) => {
        for (const docChange of snap.docChanges()) {
          if (docChange.type !== 'added') continue;
          const sigId = docChange.doc.id;
          if (processedSignalIdsRef.current.has(sigId)) continue;
          processedSignalIdsRef.current.add(sigId);

          const data = docChange.doc.data() || {};
          if (data.roomId !== activeCall.roomId) continue;
          const fromUid = String(data.fromUid || '');
          if (!fromUid || fromUid === currentUser.uid) continue;

          try {
            if (data.type === 'offer' && data.sdp) {
              const pc = createPeerConnection(fromUid);
              await pc.setRemoteDescription(
                new RTCSessionDescription({ type: 'offer', sdp: String(data.sdp) })
              );
              const queued = pendingIceRef.current.get(fromUid) || [];
              pendingIceRef.current.delete(fromUid);
              for (const cand of queued) {
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              }
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await addDoc(collection(db, 'groups', group.id, 'call_signals'), {
                roomId: activeCall.roomId,
                fromUid: currentUser.uid,
                toUid: fromUid,
                type: 'answer',
                sdp: answer.sdp,
                createdAt: serverTimestamp(),
              });
            } else if (data.type === 'answer' && data.sdp) {
              const pc = peersMapRef.current.get(fromUid);
              if (pc && !pc.currentRemoteDescription) {
                await pc.setRemoteDescription(
                  new RTCSessionDescription({ type: 'answer', sdp: String(data.sdp) })
                );
                const queued = pendingIceRef.current.get(fromUid) || [];
                pendingIceRef.current.delete(fromUid);
                for (const cand of queued) {
                  await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                }
              }
            } else if (data.type === 'candidate' && data.candidate) {
              const pc = peersMapRef.current.get(fromUid);
              if (pc && pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
              } else {
                const existing = pendingIceRef.current.get(fromUid) || [];
                existing.push(data.candidate);
                pendingIceRef.current.set(fromUid, existing);
              }
            }
          } catch (err) {
            console.warn('[GroupCall] Signal handling warning:', err);
          } finally {
            deleteDoc(docChange.doc.ref).catch(() => {});
          }
        }
      });
    };

    void startGroupCall();

    return () => {
      cancelled = true;
      if (unsubPeers) unsubPeers();
      if (unsubSignals) unsubSignals();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      Array.from(peersMapRef.current.keys()).forEach((uid) => closePeerConnection(uid));
      deleteDoc(peerDocRef).catch(() => {});
    };
  }, [activeCall.callType, activeCall.roomId, closePeerConnection, createPeerConnection, currentUser.avatarUrl, currentUser.name, currentUser.uid, group.id]);

  const handleToggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !isMicOn;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setIsMicOn(next);
  };

  const handleToggleCam = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !isCamOn;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setIsCamOn(next);
  };

  const handleFlipCamera = async () => {
    if (!localStreamRef.current) return;
    const result = await flipActiveCameraTrack({
      currentFacing: facingMode,
      currentStream: localStreamRef.current,
      peerConnections: Array.from(peersMapRef.current.values()),
      videoElement: localVideoRef.current,
      trackEnabled: isCamOn,
    });
    if (result.stream) {
      localStreamRef.current = result.stream;
    }
    if (result.switched) {
      setFacingMode(result.facingMode);
    } else {
      toast({
        variant: 'destructive',
        title: 'Camera Flip Unavailable',
        description:
          result.reason === 'no-other-camera'
            ? 'No opposite camera was detected on this device.'
            : 'Could not switch camera right now.',
      });
    }
  };

  const handleEndForAll = async () => {
    if (!canEndForEveryone) return;
    isEndingRef.current = true;
    try {
      await updateDoc(doc(db, 'groups', group.id), {
        activeCall: null,
        updatedAt: serverTimestamp(),
      });
    } catch {}
    onLeave();
  };

  if (!isPortalReady) return null;

  const content = (
    <div
      className="fixed inset-0 z-[140] bg-slate-950 text-white flex flex-col"
      role="dialog"
      aria-label={`${group.name} group call`}
    >
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-slate-900/90">
        <div className="flex items-center gap-3 min-w-0">
          <Badge className="bg-rose-600 text-white gap-1.5 shrink-0">
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            LIVE {activeCall.callType.toUpperCase()} CALL
          </Badge>
          <div className="min-w-0">
            <h2 className="text-base font-bold truncate">{group.name}</h2>
            <p className="text-xs text-slate-400">
              Host: {activeCall.hostName} • {formatDuration(elapsedSec)}
            </p>
          </div>
        </div>
        <Badge variant="outline" className="border-white/20 text-white gap-1.5">
          <Users className="h-3.5 w-3.5" /> {peers.length + 1} in call
        </Badge>
      </header>

      {/* Participants Stage */}
      <div className="flex-1 overflow-y-auto p-4">
        {mediaError ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3">
            <AlertTriangle className="h-10 w-10 text-amber-400" />
            <p className="text-sm text-slate-300 max-w-md">{mediaError}</p>
            <Button onClick={onLeave} variant="secondary">
              Back to Group
            </Button>
          </div>
        ) : isInitializing ? (
          <div className="h-full flex flex-col items-center justify-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
            <p className="text-sm text-slate-300">Connecting group call audio/video...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-w-5xl mx-auto">
            {/* Local User Tile */}
            <div className="relative overflow-hidden rounded-2xl border border-indigo-500/40 bg-slate-900 flex flex-col items-center justify-center min-h-[180px] aspect-video">
              {activeCall.callType === 'video' ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${isCamOn ? 'block' : 'hidden'}`}
                />
              ) : null}
              {(!isCamOn || activeCall.callType === 'audio') && (
                <div className="flex flex-col items-center gap-2 p-4">
                  <Avatar className="h-16 w-16 border-2 border-indigo-400">
                    <AvatarImage src={currentUser.avatarUrl} alt={currentUser.name} />
                    <AvatarFallback>{currentUser.name.charAt(0)}</AvatarFallback>
                  </Avatar>
                  <span className="text-sm font-semibold">{currentUser.name} (You)</span>
                  <span className="text-[11px] text-slate-400">
                    {isMicOn ? 'Mic Live' : 'Muted'}
                  </span>
                </div>
              )}
              <div className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-0.5 text-xs font-semibold backdrop-blur-sm">
                You {!isMicOn && '• Muted'}
              </div>
            </div>

            {/* Remote Peers */}
            {peers.map((peer) => {
              const entry = remoteMediaList.find((r) => r.uid === peer.uid);
              return (
                <RemotePeerTile
                  key={peer.uid}
                  peer={peer}
                  mediaStream={entry?.stream}
                  callType={activeCall.callType}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Controls Bar */}
      <footer className="flex flex-wrap items-center justify-center gap-3 px-4 py-4 border-t border-white/10 bg-slate-900/95">
        <Button
          type="button"
          variant={isMicOn ? 'secondary' : 'destructive'}
          size="icon"
          onClick={handleToggleMic}
          aria-label={isMicOn ? 'Mute microphone' : 'Unmute microphone'}
          className="h-12 w-12 rounded-full"
        >
          {isMicOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
        </Button>

        {activeCall.callType === 'video' && (
          <>
            <Button
              type="button"
              variant={isCamOn ? 'secondary' : 'destructive'}
              size="icon"
              onClick={handleToggleCam}
              aria-label={isCamOn ? 'Turn camera off' : 'Turn camera on'}
              className="h-12 w-12 rounded-full"
            >
              {isCamOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={handleFlipCamera}
              aria-label="Flip front/back camera"
              className="h-12 w-12 rounded-full"
            >
              <RefreshCw className="h-5 w-5" />
            </Button>
          </>
        )}

        <Button
          type="button"
          variant="destructive"
          onClick={onLeave}
          className="h-12 px-5 rounded-full gap-2 font-bold"
        >
          <PhoneOff className="h-5 w-5" /> Leave Call
        </Button>

        {canEndForEveryone && (
          <Button
            type="button"
            variant="outline"
            onClick={handleEndForAll}
            className="h-12 px-5 rounded-full border-rose-500/60 text-rose-300 hover:bg-rose-500/20 font-bold"
          >
            End Call for All
          </Button>
        )}
      </footer>
    </div>
  );

  return createPortal(content, document.body);
}
