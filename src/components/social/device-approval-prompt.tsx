'use client';

import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import {
  detectClientDeviceLabelAsync,
  getOrCreateClientDeviceId,
} from '@/lib/device-identity';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, Loader2, ShieldAlert, Smartphone, XCircle } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { playNotificationSound } from '@/lib/notification-sound';

interface PendingDeviceApproval {
  id: string;
  requestId: string;
  purpose?: string;
  matchNumber: string;
  approvalCode?: string;
  deviceLabel?: string;
  targetDeviceId?: string;
  targetDeviceName?: string;
  maskedIp?: string;
  expiresAtMs?: number;
}

/**
 * Mounted inside SocialDashboard on an already-signed-in trusted device.
 * Listens in real time for cross-device sign-in / account recovery requests,
 * plays Lonkind's custom chime, displays the 2-digit match number & 6-digit code,
 * and lets the user Approve or Deny with one tap.
 */
export function DeviceApprovalPrompt({ uid }: { uid?: string }) {
  const [pendingRequest, setPendingRequest] = useState<PendingDeviceApproval | null>(null);
  const [submitting, setSubmitting] = useState<'approve' | 'deny' | null>(null);
  const chimedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!uid || !db) return;

    const myDeviceId = getOrCreateClientDeviceId();
    // Register/refresh this signed-in device so Lonkind knows its brand/model (e.g., TECNO, Samsung, iPhone)
    if (myDeviceId) {
      detectClientDeviceLabelAsync()
        .then((deviceName) => {
          return setDoc(
            doc(db, 'users', uid, 'trustedDevices', myDeviceId),
            {
              deviceId: myDeviceId,
              deviceName,
              lastActiveAtMs: Date.now(),
              platform: typeof navigator !== 'undefined' ? navigator.platform || '' : '',
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
        })
        .catch(() => {});
    }

    const reqsRef = collection(db, 'users', uid, 'deviceApprovalRequests');
    const q = query(reqsRef, where('status', '==', 'pending'), limit(5));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const now = Date.now();
        const activeList: PendingDeviceApproval[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              requestId: String(data.requestId || d.id),
              purpose: data.purpose,
              matchNumber: String(data.matchNumber || '00'),
              approvalCode: data.approvalCode ? String(data.approvalCode) : undefined,
              deviceLabel: data.deviceLabel ? String(data.deviceLabel) : 'New device',
              targetDeviceId: data.targetDeviceId ? String(data.targetDeviceId) : undefined,
              targetDeviceName: data.targetDeviceName ? String(data.targetDeviceName) : undefined,
              maskedIp: data.maskedIp ? String(data.maskedIp) : undefined,
              expiresAtMs: Number(data.expiresAtMs || 0),
            };
          })
          .filter((item) => !item.expiresAtMs || item.expiresAtMs > now);

        // Prioritize requests routed specifically to this phone/browser
        const matchedThisDevice = activeList.find(
          (item) => item.targetDeviceId && myDeviceId && item.targetDeviceId === myDeviceId
        );
        const nextReq = matchedThisDevice || activeList[0] || null;
        setPendingRequest(nextReq);

        if (nextReq && !chimedIdsRef.current.has(nextReq.id)) {
          chimedIdsRef.current.add(nextReq.id);
          void playNotificationSound({ dedupeKey: `device-approval:${nextReq.id}` });
        }
      },
      () => {
        // Non-fatal if rules/network momentarily disconnect
      }
    );

    return () => unsub();
  }, [uid]);

  const handleRespond = async (decision: 'approve' | 'deny') => {
    if (!pendingRequest) return;
    setSubmitting(decision);
    try {
      const token = await auth?.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in again.');

      const res = await fetch('/api/auth/device-approval/respond', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestId: pendingRequest.requestId,
          decision,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not respond to approval request.');
      }

      toast({
        title: decision === 'approve' ? 'Device Approved' : 'Sign-In Blocked',
        description:
          decision === 'approve'
            ? `${pendingRequest.deviceLabel} is now signed in to your Lonkind account.`
            : 'The sign-in attempt was denied and cancelled immediately.',
      });
      setPendingRequest(null);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Action Failed',
        description: err?.message || 'Could not process your response.',
      });
    } finally {
      setSubmitting(null);
    }
  };

  if (!pendingRequest) return null;

  return (
    <Dialog open={true} onOpenChange={() => {}}>
      <DialogContent showCloseButton={false} className="max-w-md rounded-2xl border-indigo-500/40">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold">
              <ShieldAlert className="h-5 w-5 text-indigo-500" />
              {pendingRequest.purpose === 'password_recovery'
                ? 'Account Recovery Request'
                : 'New Device Trying to Sign In'}
            </DialogTitle>
            <Badge className="bg-indigo-500/15 text-indigo-400 border-indigo-500/30 text-[10px]">
              Security Alert
            </Badge>
          </div>
          <DialogDescription className="text-xs leading-relaxed">
            Someone is trying to sign in to your Lonkind account from another device. Only approve if
            this is you right now.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="rounded-xl border border-border/70 bg-muted/30 p-3 flex items-center gap-3">
            <Smartphone className="h-5 w-5 text-indigo-400 shrink-0" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-foreground truncate">{pendingRequest.deviceLabel}</p>
              {pendingRequest.maskedIp && (
                <p className="text-[11px] text-muted-foreground">Network: {pendingRequest.maskedIp}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-400">
                Match Number
              </p>
              <p className="text-2xl font-black tracking-widest text-foreground mt-0.5">
                #{pendingRequest.matchNumber}
              </p>
            </div>
            {pendingRequest.approvalCode && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-500">
                  6-Digit Code
                </p>
                <p className="text-xl font-black tracking-[0.2em] text-foreground mt-1">
                  {pendingRequest.approvalCode}
                </p>
              </div>
            )}
          </div>

          <p className="text-[11px] text-muted-foreground text-center">
            Tap <strong>Approve Sign-In</strong> below for instant access, or type the 6-digit code
            on your new phone.
          </p>
        </div>

        <DialogFooter className="grid grid-cols-2 gap-2 sm:space-x-0">
          <Button
            type="button"
            variant="outline"
            disabled={submitting !== null}
            onClick={() => handleRespond('deny')}
            className="rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10 font-bold gap-1.5"
          >
            {submitting === 'deny' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <XCircle className="h-4 w-4" />
            )}
            Deny — Not Me
          </Button>
          <Button
            type="button"
            disabled={submitting !== null}
            onClick={() => handleRespond('approve')}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold gap-1.5"
          >
            {submitting === 'approve' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Approve Sign-In
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
