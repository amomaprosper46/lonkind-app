'use client';

import React, { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { db, auth } from '@/lib/firebase';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { toast } from '@/hooks/use-toast';
import {
  Loader2,
  CheckCircle2,
  XCircle,
  Eye,
  EyeOff,
  AlertTriangle,
  Sparkles,
  Gavel,
  RefreshCw,
  Trash2,
  Ban,
  Check,
} from 'lucide-react';
import {
  isChildSafetyCategory,
  normalizeAdminReportStatus,
  resolveReportPriority,
  sortReportsForAdmin,
} from '@/lib/safety-policy';

interface ModerationReport {
  id: string;
  reporterUid?: string;
  reporter_id?: string;
  reporterName?: string;
  reporterHandle?: string;
  targetType: 'post' | 'video' | 'comment' | 'message' | 'user' | 'livestream';
  content_type?: string;
  targetId: string;
  content_id?: string;
  targetOwnerUid: string;
  reported_user_id?: string;
  targetAuthorHandle?: string;
  reportReason: string;
  category?: string;
  reportDescription?: string;
  reason_text?: string;
  targetContentSnippet?: string;
  reporterTrustWeight?: number;
  totalTargetWeight?: number;
  priority?: 'HIGH' | 'NORMAL';
  status: 'pending' | 'hidden' | 'escalated' | 'ignored' | 'resolved';
  actionTaken?: string;
  admin_action?: string;
  createdAtIso?: string | null;
  aiEvaluation?: {
    confidenceScore: number;
    recommendedAction: string;
    explanation: string;
    isObviouslyFakeOrDuplicate: boolean;
  };
  timestamp?: any;
  created_at?: any;
}

interface ModerationAppeal {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  targetId: string;
  targetType: string;
  appealReason: string;
  status: 'pending' | 'approved' | 'rejected';
  timestamp?: any;
}

function formatReportDate(report: ModerationReport): string {
  const raw = report.createdAtIso || report.created_at || report.timestamp;
  if (!raw) return 'Recent';
  const ms = typeof raw === 'string' ? Date.parse(raw) : typeof raw?.toDate === 'function' ? raw.toDate().getTime() : Number(raw);
  if (!Number.isFinite(ms) || ms <= 0) return 'Recent';
  return new Date(ms).toLocaleString();
}

export default function AdminModerationDashboard() {
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [appeals, setAppeals] = useState<ModerationAppeal[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('all');
  const [previewReport, setPreviewReport] = useState<ModerationReport | null>(null);

  useEffect(() => {
    fetchModerationData();
  }, []);

  const fetchModerationData = async () => {
    setIsLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => '');
      if (!token) {
        setIsLoading(false);
        return;
      }
      const res = await fetch('/api/admin/moderation', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error('Could not load safety reports');
      }
      const data = await res.json();
      setReports(sortReportsForAdmin(Array.isArray(data.reports) ? data.reports : []));
      setAppeals(Array.isArray(data.appeals) ? data.appeals : []);
    } catch (error: any) {
      console.error('Failed to load moderation data:', error);
      toast({
        variant: 'destructive',
        title: 'Load Error',
        description: 'Could not load moderation logs right now. Please try again.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Priority-first lists (Child Safety HIGH always on top, then newest first)
  const allPrioritizedReports = sortReportsForAdmin(reports);
  const escalatedReports = allPrioritizedReports.filter(
    (r) =>
      resolveReportPriority(r.category || r.reportReason, r.priority) === 'HIGH' ||
      r.status === 'escalated' ||
      (r.aiEvaluation && r.aiEvaluation.confidenceScore >= 80) ||
      ['Hate Speech', 'Violence', 'Nudity', 'Scam/Fraud'].includes(r.reportReason)
  );
  const uncertainReports = allPrioritizedReports.filter(
    (r) =>
      r.status === 'pending' &&
      r.aiEvaluation &&
      r.aiEvaluation.confidenceScore >= 40 &&
      r.aiEvaluation.confidenceScore <= 60
  );
  const hiddenReports = allPrioritizedReports.filter((r) => r.status === 'hidden');
  const resolvedReports = allPrioritizedReports.filter(
    (r) => r.status === 'resolved' || r.status === 'ignored'
  );

  // ACTION HANDLERS (via authenticated /api/admin/moderation server endpoint)
  const handleResolveReport = async (
    reportId: string,
    action: 'dismiss' | 'hide_content' | 'delete_content' | 'warn_user' | 'ban_user' | 'restrict_account',
    report: ModerationReport
  ) => {
    setProcessingId(reportId);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => '');
      if (!token) throw new Error('Admin session expired. Please sign in again.');
      const res = await fetch('/api/admin/moderation', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reportId, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not execute moderation action.');

      const labels: Record<string, string> = {
        hide_content: 'Content hidden from public feed.',
        delete_content: 'Reported content deleted.',
        warn_user: `Safety warning sent to @${report.targetAuthorHandle || 'user'}.`,
        ban_user: `@${report.targetAuthorHandle || 'user'} permanently banned.`,
        restrict_account: `@${report.targetAuthorHandle || 'user'} restricted for 7 days.`,
        dismiss: 'Report dismissed.',
      };
      toast({ title: 'Safety Action Applied', description: labels[action] || 'Updated report.' });

      setReports((prev) =>
        sortReportsForAdmin(
          prev.map((r) =>
            r.id === reportId
              ? {
                  ...r,
                  status: data.status || 'resolved',
                  actionTaken: data.actionTaken || `admin_${action}`,
                  admin_action: data.actionTaken || `admin_${action}`,
                }
              : r
          )
        )
      );
    } catch (error: any) {
      console.error('Resolution error:', error);
      toast({
        variant: 'destructive',
        title: 'Action Failed',
        description: error.message || 'Could not execute action.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleAppealDecision = async (
    appealId: string,
    decision: 'approved' | 'rejected',
    appeal: ModerationAppeal
  ) => {
    setProcessingId(appealId);
    try {
      const appealRef = doc(db, 'appeals', appealId);
      await updateDoc(appealRef, { status: decision, updatedAt: serverTimestamp() });

      if (decision === 'approved') {
        if (appeal.targetType === 'user') {
          await updateDoc(doc(db, 'users', appeal.userId), {
            isRestricted: false,
            restrictionReason: null,
          }).catch(() => {});
        } else if (appeal.targetType === 'post') {
          await updateDoc(doc(db, 'posts', appeal.targetId), {
            isHidden: false,
            moderationStatus: null,
          }).catch(() => {});
        }
        toast({ title: 'Appeal Approved', description: `Restored privileges for @${appeal.userHandle}.` });
      } else {
        toast({ title: 'Appeal Rejected', description: `The restriction on @${appeal.userHandle} remains active.` });
      }

      setAppeals((prev) => prev.filter((a) => a.id !== appealId));
    } catch (error: any) {
      console.error('Appeal error:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update appeal status.' });
    } finally {
      setProcessingId(null);
    }
  };

  const getConfidenceBadge = (score: number = 0) => {
    if (score >= 80) return <Badge className="bg-rose-500/20 text-rose-400 border-rose-500/30">🔥 {score}% High Risk</Badge>;
    if (score >= 40) return <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30">🤖 {score}% AI Uncertain</Badge>;
    return <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30">🛡️ {score}% Low Risk</Badge>;
  };

  const childSafetyCount = allPrioritizedReports.filter(
    (r) =>
      resolveReportPriority(r.category || r.reportReason, r.priority) === 'HIGH' &&
      normalizeAdminReportStatus(r.status, r.actionTaken || r.admin_action) === 'Pending'
  ).length;

  return (
    <div className="space-y-6">
      {/* Preview Modal for [View Content] */}
      <Dialog open={!!previewReport} onOpenChange={(open) => !open && setPreviewReport(null)}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>Reported Content Details</DialogTitle>
            <DialogDescription>
              Type: {(previewReport?.content_type || previewReport?.targetType || 'content').toUpperCase()} • Category:{' '}
              {previewReport?.category || previewReport?.reportReason}
            </DialogDescription>
          </DialogHeader>
          {previewReport && (
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-muted border space-y-1">
                <p>
                  <strong>Target ID:</strong> <span className="font-mono">{previewReport.targetId || previewReport.content_id}</span>
                </p>
                <p>
                  <strong>Reported User:</strong> @{previewReport.targetAuthorHandle || 'unknown'} (
                  <span className="font-mono">{previewReport.targetOwnerUid || previewReport.reported_user_id}</span>)
                </p>
                <p>
                  <strong>Reporter:</strong> Anonymous
                </p>
                <p>
                  <strong>Submitted:</strong> {formatReportDate(previewReport)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-background border space-y-1">
                <p className="font-bold text-muted-foreground uppercase text-[10px]">Content Snippet</p>
                <p className="text-sm whitespace-pre-wrap">
                  {previewReport.targetContentSnippet || 'No text snippet stored.'}
                </p>
              </div>
              {(previewReport.reason_text || previewReport.reportDescription) && (
                <div className="p-3 rounded-xl bg-rose-500/5 border border-rose-500/20 space-y-1">
                  <p className="font-bold text-rose-500 uppercase text-[10px]">Reporter Explanation</p>
                  <p className="text-sm whitespace-pre-wrap">
                    {previewReport.reason_text || previewReport.reportDescription}
                  </p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreviewReport(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Header Banner */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-rose-950/40 via-red-950/20 to-background border border-rose-500/20 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-rose-500 font-bold text-xs uppercase tracking-widest">
            <Gavel className="h-4 w-4" />
            Admin &gt; Safety Reports Review
          </div>
          <h2 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
            Safety Reports &amp; Moderation Queue
          </h2>
          <p className="text-sm text-muted-foreground max-w-xl">
            <strong>Child Safety (Priority HIGH)</strong> reports always appear at the top, followed by newest reports first.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchModerationData}
          disabled={isLoading}
          className="rounded-xl border-rose-500/30 hover:bg-rose-500/10 text-rose-400"
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh Reports
        </Button>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border-border/50 bg-card/60 backdrop-blur-sm">
          <CardContent className="p-4 flex flex-col justify-between">
            <span className="text-xs font-bold text-muted-foreground uppercase">Child Safety HIGH</span>
            <div className="text-2xl font-black text-rose-500 mt-1">{childSafetyCount}</div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/50 bg-card/60 backdrop-blur-sm">
          <CardContent className="p-4 flex flex-col justify-between">
            <span className="text-xs font-bold text-muted-foreground uppercase">Total Reports</span>
            <div className="text-2xl font-black text-foreground mt-1">{allPrioritizedReports.length}</div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/50 bg-card/60 backdrop-blur-sm">
          <CardContent className="p-4 flex flex-col justify-between">
            <span className="text-xs font-bold text-muted-foreground uppercase">Hidden Content</span>
            <div className="text-2xl font-black text-indigo-400 mt-1">{hiddenReports.length}</div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/50 bg-card/60 backdrop-blur-sm">
          <CardContent className="p-4 flex flex-col justify-between">
            <span className="text-xs font-bold text-muted-foreground uppercase">Pending Appeals</span>
            <div className="text-2xl font-black text-amber-500 mt-1">{appeals.length}</div>
          </CardContent>
        </Card>
      </div>

      {/* Main Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid grid-cols-2 md:grid-cols-6 w-full bg-muted/50 rounded-2xl p-1 gap-1 h-auto">
          <TabsTrigger value="all" className="rounded-xl font-bold text-xs py-2.5 data-[state=active]:bg-rose-600 data-[state=active]:text-white">
            🛡️ All Reports ({allPrioritizedReports.length})
          </TabsTrigger>
          <TabsTrigger value="escalated" className="rounded-xl font-bold text-xs py-2.5 data-[state=active]:bg-red-600 data-[state=active]:text-white">
            ⚠️ High-Risk ({escalatedReports.length})
          </TabsTrigger>
          <TabsTrigger value="uncertain" className="rounded-xl font-bold text-xs py-2.5 data-[state=active]:bg-amber-600 data-[state=active]:text-white">
            🤖 AI Uncertain ({uncertainReports.length})
          </TabsTrigger>
          <TabsTrigger value="hidden" className="rounded-xl font-bold text-xs py-2.5 data-[state=active]:bg-indigo-600 data-[state=active]:text-white">
            🙈 Hidden ({hiddenReports.length})
          </TabsTrigger>
          <TabsTrigger value="appeals" className="rounded-xl font-bold text-xs py-2.5 data-[state=active]:bg-purple-600 data-[state=active]:text-white">
            📜 Appeals ({appeals.length})
          </TabsTrigger>
          <TabsTrigger value="resolved" className="rounded-xl font-bold text-xs py-2.5 data-[state=active]:bg-emerald-600 data-[state=active]:text-white">
            ✅ Reviewed ({resolvedReports.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="mt-4 space-y-4">
          {isLoading ? (
            <div className="py-12 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-rose-500" /></div>
          ) : allPrioritizedReports.length === 0 ? (
            <Card className="rounded-2xl border-dashed py-12 text-center text-muted-foreground">
              <CheckCircle2 className="h-10 w-10 mx-auto mb-2 text-emerald-500 opacity-60" />
              <p className="font-bold">Zero Safety Reports</p>
              <p className="text-xs">All community reports will appear here with Child Safety HIGH priority on top.</p>
            </Card>
          ) : (
            allPrioritizedReports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                onAction={handleResolveReport}
                onViewContent={setPreviewReport}
                processingId={processingId}
                getConfidenceBadge={getConfidenceBadge}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="escalated" className="mt-4 space-y-4">
          {isLoading ? (
            <div className="py-12 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-rose-500" /></div>
          ) : escalatedReports.length === 0 ? (
            <Card className="rounded-2xl border-dashed py-12 text-center text-muted-foreground">
              <CheckCircle2 className="h-10 w-10 mx-auto mb-2 text-emerald-500 opacity-60" />
              <p className="font-bold">Zero High-Risk Reports</p>
            </Card>
          ) : (
            escalatedReports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                onAction={handleResolveReport}
                onViewContent={setPreviewReport}
                processingId={processingId}
                getConfidenceBadge={getConfidenceBadge}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="uncertain" className="mt-4 space-y-4">
          {uncertainReports.length === 0 ? (
            <Card className="rounded-2xl border-dashed py-12 text-center text-muted-foreground">
              <Sparkles className="h-10 w-10 mx-auto mb-2 text-amber-500 opacity-60" />
              <p className="font-bold">No AI Uncertainties</p>
            </Card>
          ) : (
            uncertainReports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                onAction={handleResolveReport}
                onViewContent={setPreviewReport}
                processingId={processingId}
                getConfidenceBadge={getConfidenceBadge}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="hidden" className="mt-4 space-y-4">
          {hiddenReports.length === 0 ? (
            <Card className="rounded-2xl border-dashed py-12 text-center text-muted-foreground">
              <p>No hidden content right now.</p>
            </Card>
          ) : (
            hiddenReports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                onAction={handleResolveReport}
                onViewContent={setPreviewReport}
                processingId={processingId}
                getConfidenceBadge={getConfidenceBadge}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="appeals" className="mt-4 space-y-4">
          {appeals.length === 0 ? (
            <Card className="rounded-2xl border-dashed py-12 text-center text-muted-foreground">
              <CheckCircle2 className="h-10 w-10 mx-auto mb-2 text-purple-500 opacity-60" />
              <p className="font-bold">No Pending Appeals</p>
            </Card>
          ) : (
            appeals.map((a) => (
              <Card key={a.id} className="rounded-2xl border-purple-500/20 bg-purple-500/5 shadow-md p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-purple-500/20 pb-2">
                  <div className="flex items-center gap-2">
                    <Badge className="bg-purple-600 text-white font-bold">Appeal against {a.targetType}</Badge>
                    <span className="text-sm font-extrabold text-foreground">
                      @{a.userHandle} ({a.userName})
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">Target ID: {a.targetId}</span>
                </div>
                <div className="p-3 rounded-xl bg-background/80 border text-xs text-foreground">
                  <strong>User&apos;s Counter-Explanation:</strong> &ldquo;{a.appealReason}&rdquo;
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAppealDecision(a.id, 'rejected', a)}
                    disabled={processingId === a.id}
                    className="rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10"
                  >
                    <XCircle className="h-4 w-4 mr-1.5" /> Reject &amp; Keep Restricted
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleAppealDecision(a.id, 'approved', a)}
                    disabled={processingId === a.id}
                    className="rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold"
                  >
                    <Check className="h-4 w-4 mr-1.5" /> Approve Appeal &amp; Restore
                  </Button>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="resolved" className="mt-4 space-y-4">
          {resolvedReports.length === 0 ? (
            <Card className="rounded-2xl border-dashed py-12 text-center text-muted-foreground">
              <p>No reviewed reports history in current view.</p>
            </Card>
          ) : (
            resolvedReports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                onAction={handleResolveReport}
                onViewContent={setPreviewReport}
                processingId={processingId}
                getConfidenceBadge={getConfidenceBadge}
                readOnly
              />
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ReportCard({
  report,
  onAction,
  onViewContent,
  processingId,
  getConfidenceBadge,
  readOnly = false,
}: {
  report: ModerationReport;
  onAction: (id: string, action: any, report: ModerationReport) => void;
  onViewContent: (report: ModerationReport) => void;
  processingId: string | null;
  getConfidenceBadge: (score: number) => React.ReactNode;
  readOnly?: boolean;
}) {
  const isBusy = processingId === report.id;
  const priority = resolveReportPriority(report.category || report.reportReason, report.priority);
  const isHigh = priority === 'HIGH' || isChildSafetyCategory(report.category || report.reportReason);
  const displayStatus = normalizeAdminReportStatus(report.status, report.actionTaken || report.admin_action);

  return (
    <Card
      className={`rounded-2xl bg-card/80 shadow-md overflow-hidden transition-all ${
        isHigh ? 'border-2 border-rose-500/70' : 'border-border/60 hover:border-rose-500/30'
      }`}
    >
      <div className="p-4 sm:p-5 space-y-4">
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 border-border/50">
          <div className="flex flex-wrap items-center gap-2">
            {isHigh && (
              <Badge className="bg-red-600 text-white font-black uppercase tracking-wider">
                HIGH PRIORITY • CHILD SAFETY
              </Badge>
            )}
            <Badge variant="outline" className="uppercase font-extrabold tracking-wider bg-muted text-foreground">
              {report.content_type || report.targetType}
            </Badge>
            <Badge className="bg-rose-600 text-white font-bold">
              {report.category || report.reportReason}
            </Badge>
            <Badge
              variant="secondary"
              className={
                displayStatus === 'Action Taken'
                  ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                  : displayStatus === 'Reviewed'
                  ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                  : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
              }
            >
              Status: {displayStatus}
            </Badge>
            {report.aiEvaluation && getConfidenceBadge(report.aiEvaluation.confidenceScore)}
          </div>
          <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-2">
            <span>Reporter: <strong>Anonymous</strong></span>
            <span>•</span>
            <span>{formatReportDate(report)}</span>
          </div>
        </div>

        {/* Content Preview */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-muted/30 border border-border/60 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Reported Content Preview
            </div>
            <div className="text-xs font-semibold text-foreground">
              User: @{report.targetAuthorHandle || 'unknown'}
            </div>
            <div className="text-xs text-muted-foreground italic line-clamp-3">
              &ldquo;{report.targetContentSnippet || 'No content snippet logged.'}&rdquo;
            </div>
            {(report.reason_text || report.reportDescription) && (
              <div className="pt-2 border-t border-border/40 text-xs text-rose-500">
                <strong>Reporter Note:</strong> {report.reason_text || report.reportDescription}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-rose-500/5 border border-rose-500/20 space-y-1.5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-rose-400">
                <Sparkles className="h-3.5 w-3.5" />
                Safety Triage Details
              </div>
              <div className="text-xs text-foreground mt-1 font-medium">
                {report.aiEvaluation?.explanation || 'Flagged for admin safety review.'}
              </div>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-rose-500/10 text-[11px] text-muted-foreground">
              <span>Action Taken: <strong className="text-foreground">{report.admin_action || report.actionTaken || 'none'}</strong></span>
              <span>Priority: <strong className={isHigh ? 'text-rose-500' : 'text-foreground'}>{priority}</strong></span>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border/50">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onViewContent(report)}
            className="rounded-xl text-xs font-semibold"
          >
            <Eye className="h-3.5 w-3.5 mr-1.5" /> View Content
          </Button>

          {!readOnly && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction(report.id, 'hide_content', report)}
                disabled={isBusy}
                className="rounded-xl border-indigo-500/40 text-indigo-400 hover:bg-indigo-500/10 text-xs font-bold"
              >
                <EyeOff className="h-3.5 w-3.5 mr-1.5" /> Hide Content
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => onAction(report.id, 'delete_content', report)}
                disabled={isBusy}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Delete Content
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction(report.id, 'warn_user', report)}
                disabled={isBusy}
                className="rounded-xl border-amber-500/40 text-amber-500 hover:bg-amber-500/10 text-xs font-bold"
              >
                <AlertTriangle className="h-3.5 w-3.5 mr-1.5" /> Warn User
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => onAction(report.id, 'ban_user', report)}
                disabled={isBusy}
                className="rounded-xl bg-red-800 hover:bg-red-700 text-white text-xs font-black"
              >
                <Ban className="h-3.5 w-3.5 mr-1.5" /> Ban User
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction(report.id, 'dismiss', report)}
                disabled={isBusy}
                className="rounded-xl border-border hover:bg-muted text-xs font-semibold"
              >
                Dismiss Report
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
