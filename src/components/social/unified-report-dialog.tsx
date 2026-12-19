'use client';

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { auth } from '@/lib/firebase';
import { Loader2, ShieldAlert, CheckCircle, Flag, Sparkles } from 'lucide-react';
import {
  SAFETY_REPORT_CATEGORIES,
  SAFETY_REPORT_CONFIRMATION_MESSAGE,
  type ReportContentType,
} from '@/lib/safety-policy';

export type TargetType = ReportContentType;

export interface UnifiedReportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  reporterUid: string;
  reporterName: string;
  reporterHandle: string;
  targetType: TargetType;
  targetId: string;
  targetOwnerUid: string;
  targetAuthorHandle?: string;
  targetContentSnippet?: string;
}

export default function UnifiedReportDialog({
  isOpen,
  onClose,
  reporterUid,
  reporterName,
  reporterHandle,
  targetType,
  targetId,
  targetOwnerUid,
  targetAuthorHandle = 'unknown',
  targetContentSnippet = '',
}: UnifiedReportDialogProps) {
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async () => {
    if (!selectedReason) {
      toast({
        variant: 'destructive',
        title: 'Select a Reason',
        description: 'Please choose the main category for this report.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const idToken = await auth?.currentUser?.getIdToken().catch(() => '');
      if (!idToken) {
        toast({
          variant: 'destructive',
          title: 'Sign In Required',
          description: 'Please sign in to submit a safety report.',
        });
        setIsSubmitting(false);
        return;
      }

      const response = await fetch('/api/moderation/submit-report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          reporterUid,
          reporterName,
          reporterHandle,
          targetType,
          targetId,
          targetOwnerUid,
          reportReason: selectedReason,
          reportDescription: description,
          targetContentSnippet: targetContentSnippet.slice(0, 300),
          targetAuthorHandle,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 409) {
          toast({
            variant: 'destructive',
            title: 'Already Reported',
            description: 'You have already submitted a safety report for this specific item.',
          });
          onClose();
          return;
        }
        throw new Error(data.error || 'Could not process report.');
      }

      setIsSuccess(true);
      toast({
        title: '🛡️ Safety Report Received',
        description: SAFETY_REPORT_CONFIRMATION_MESSAGE,
      });

      setTimeout(() => {
        setIsSuccess(false);
        setSelectedReason(null);
        setDescription('');
        onClose();
      }, 2200);
    } catch (error: any) {
      console.error('Report submission failed:', error);
      toast({
        variant: 'destructive',
        title: 'Submission Error',
        description: error.message || 'We could not submit your report at this moment. Please try again later.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleModalClose = () => {
    if (!isSubmitting) {
      setSelectedReason(null);
      setDescription('');
      setIsSuccess(false);
      onClose();
    }
  };

  const targetTitleLabel =
    targetType === 'user'
      ? `@${targetAuthorHandle}`
      : targetType === 'livestream'
      ? 'this live stream'
      : `this ${targetType}`;

  return (
    <Dialog open={isOpen} onOpenChange={handleModalClose}>
      <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto rounded-2xl p-6 bg-background border shadow-2xl">
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-sm uppercase tracking-wider">
            <ShieldAlert className="h-4 w-4" />
            Lonkind Community Safety &amp; Trust
          </div>
          <DialogTitle className="text-xl font-extrabold flex items-center gap-2">
            <span>Report {targetTitleLabel}</span>
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Choose a category below. Child Safety reports are fast-tracked immediately with HIGH priority.
          </DialogDescription>
        </DialogHeader>

        {isSuccess ? (
          <div className="py-10 flex flex-col items-center justify-center text-center space-y-4 animate-in fade-in-0 zoom-in-95">
            <div className="h-16 w-16 bg-green-500/10 rounded-full flex items-center justify-center text-green-500 border border-green-500/20 shadow-lg shadow-green-500/10">
              <CheckCircle className="h-8 w-8" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-foreground">Report Received</h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                {SAFETY_REPORT_CONFIRMATION_MESSAGE}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-5 py-2">
            {targetContentSnippet && (
              <div className="p-3 rounded-xl bg-muted/60 border border-border text-xs text-muted-foreground italic line-clamp-2">
                &ldquo;{targetContentSnippet}&rdquo;
              </div>
            )}

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                1. Select Safety Category
              </Label>
              <div
                role="radiogroup"
                aria-label="Report categories"
                className="grid grid-cols-1 gap-2 max-h-[270px] overflow-y-auto pr-1"
              >
                {SAFETY_REPORT_CATEGORIES.map((reason) => {
                  const isSelected = selectedReason === reason.id;
                  const isChildSafety = reason.priority === 'HIGH';
                  return (
                    <button
                      key={reason.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setSelectedReason(reason.id)}
                      className={`text-left p-3 rounded-xl border transition-all duration-150 flex items-center gap-3 ${
                        isSelected
                          ? 'border-rose-500 bg-rose-500/10 text-foreground shadow-sm ring-2 ring-rose-500/20'
                          : isChildSafety
                          ? 'border-rose-500/35 bg-rose-500/5 hover:border-rose-500/60 text-foreground'
                          : 'border-border hover:border-muted-foreground/40 hover:bg-muted/30 text-muted-foreground'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          isSelected ? 'border-rose-500' : 'border-muted-foreground/50'
                        }`}
                      >
                        {isSelected && <span className="h-2 w-2 rounded-full bg-rose-500" />}
                      </span>
                      <span className="text-lg leading-none shrink-0">{reason.icon}</span>
                      <div className="space-y-0.5 flex-1 min-w-0">
                        <div
                          className={`text-xs font-bold ${
                            isSelected || isChildSafety
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-foreground'
                          }`}
                        >
                          {reason.label}
                        </div>
                        <div className="text-[11px] text-muted-foreground leading-tight line-clamp-2">
                          {reason.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="report-desc"
                  className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  2. Tell us what happened (optional)
                </Label>
                <span className="text-[10px] text-muted-foreground">{description.length}/500</span>
              </div>
              <Textarea
                id="report-desc"
                placeholder="Tell us what happened (optional)..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
                rows={3}
                className="resize-none rounded-xl bg-muted/20 focus:bg-background transition-colors text-xs"
              />
            </div>

            <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center gap-3 text-xs text-indigo-300">
              <Sparkles className="h-4 w-4 shrink-0 text-indigo-400" />
              <span>
                We review safety reports within 24 hours. Child Safety reports are reviewed first with immediate content hiding.
              </span>
            </div>
          </div>
        )}

        {!isSuccess && (
          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t mt-2">
            <Button variant="ghost" onClick={handleModalClose} disabled={isSubmitting} className="rounded-xl">
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleSubmit}
              disabled={isSubmitting || !selectedReason}
              className="rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold px-6 shadow-lg shadow-rose-500/20 flex items-center gap-2"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flag className="h-4 w-4" />}
              <span>Submit</span>
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
