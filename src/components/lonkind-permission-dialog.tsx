'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import {
  Bell,
  Camera,
  MapPin,
  Mic,
  Settings2,
  ShieldCheck,
  Video,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  respondToActiveLonkindPermissionPrompt,
  subscribeLonkindPermissionPrompt,
  type ActiveLonkindPermissionPrompt,
  type LonkindPermissionKind,
} from '@/lib/lonkind-permissions';

function PermissionKindIcon({ kind }: { kind: LonkindPermissionKind }) {
  switch (kind) {
    case 'notifications':
      return <Bell className="h-6 w-6 text-indigo-400" />;
    case 'camera':
      return <Camera className="h-6 w-6 text-indigo-400" />;
    case 'microphone':
      return <Mic className="h-6 w-6 text-indigo-400" />;
    case 'camera_microphone':
      return <Video className="h-6 w-6 text-indigo-400" />;
    case 'location':
      return <MapPin className="h-6 w-6 text-indigo-400" />;
  }
}

/**
 * Branded in-app Lonkind permission prompt shown BEFORE any native browser popup.
 * Prevents accidental "Block forever" clicks in Chrome/Safari and keeps users informed.
 */
export function LonkindPermissionDialog() {
  const [prompt, setPrompt] = useState<ActiveLonkindPermissionPrompt | null>(null);

  useEffect(() => {
    return subscribeLonkindPermissionPrompt(setPrompt);
  }, []);

  if (!prompt) return null;

  const isBlockedInBrowser = prompt.mode === 'blocked_in_browser';

  return (
    <Dialog
      open={true}
      onOpenChange={(open) => {
        if (!open) {
          respondToActiveLonkindPermissionPrompt('defer');
        }
      }}
    >
      <DialogContent
        overlayClassName="z-[10040]"
        className="z-[10050] max-w-md rounded-2xl border-border/80 shadow-2xl"
      >
        <DialogHeader className="space-y-3">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-muted/40 px-2.5 py-1">
              <Image
                src="/logo.png"
                alt="Lonkind"
                width={18}
                height={18}
                className="h-4 w-4 rounded-sm object-cover"
              />
              <span className="text-[11px] font-bold tracking-tight text-foreground">
                Lonkind • lonkind.com
              </span>
            </div>
            {prompt.contextLabel && (
              <span className="text-[11px] font-semibold text-indigo-400 truncate">
                {prompt.contextLabel}
              </span>
            )}
          </div>

          <div className="flex items-start gap-3 pt-1">
            <div className="h-12 w-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
              {isBlockedInBrowser ? (
                <Settings2 className="h-6 w-6 text-amber-400" />
              ) : (
                <PermissionKindIcon kind={prompt.kind} />
              )}
            </div>
            <div className="space-y-1 text-left">
              <DialogTitle className="text-base sm:text-lg font-extrabold leading-snug">
                {prompt.title}
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {prompt.description}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2.5 flex items-start gap-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
          <span className="leading-relaxed">
            {isBlockedInBrowser
              ? 'Open your browser site settings for lonkind.com, allow the permission, then tap Try Again.'
              : prompt.privacyNote}
          </span>
        </div>

        <DialogFooter className="flex-row gap-2 sm:justify-end pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => respondToActiveLonkindPermissionPrompt('defer')}
            className="flex-1 sm:flex-none rounded-xl font-semibold"
          >
            {isBlockedInBrowser ? 'Close' : 'Not Now'}
          </Button>
          <Button
            type="button"
            onClick={() => respondToActiveLonkindPermissionPrompt('allow')}
            className="flex-1 sm:flex-none rounded-xl font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md"
          >
            {prompt.allowLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
