'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import {
  Loader2,
  ShieldCheck,
  ShieldX,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ClipboardList,
  Building2,
  User,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import type { CurrentUser } from './social-dashboard';
import { formatDistanceToNow } from 'date-fns';
import { Separator } from '../ui/separator';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../ui/alert-dialog';
import {
  normalizeAdminPayoutRequest,
  type NormalizedAdminPayoutRequest,
} from '@/lib/admin-payout-normalize';
import { formatCurrencyAmount } from '@/lib/monetization-regions';

interface AdminPanelProps {
  currentUser: CurrentUser;
}

function formatSubmittedAgo(createdAt: string | null): string {
  if (!createdAt) return 'recently';
  const parsed = Date.parse(createdAt);
  if (!Number.isFinite(parsed)) return 'recently';
  try {
    return formatDistanceToNow(new Date(parsed), { addSuffix: true });
  } catch {
    return 'recently';
  }
}

export default function AdminPanelView({ currentUser }: AdminPanelProps) {
  const [requests, setRequests] = useState<NormalizedAdminPayoutRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const isSuperAdmin =
    (currentUser as any)?.role === 'super_admin' ||
    (currentUser as any)?.isAdmin === true ||
    String(currentUser?.handle || '').toLowerCase() === 'mow' ||
    String(auth.currentUser?.email || '').toLowerCase() === 'admin@lonkind.com';

  const fetchRequests = useCallback(async () => {
    setIsLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Admin authentication token missing.');
      const res = await fetch('/api/admin/approve-payout', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to load requests');
      const rawList = Array.isArray(data.requests) ? data.requests : [];
      setRequests(rawList.map((item: any) => normalizeAdminPayoutRequest(item)));
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isSuperAdmin) {
      fetchRequests();
    } else {
      setIsLoading(false);
    }
  }, [fetchRequests, isSuperAdmin]);

  if (!isSuperAdmin) {
    return (
      <main className="col-span-12 md:col-span-8 lg:col-span-9">
        <Card>
          <CardContent className="p-8 text-center">
            <ShieldX className="h-12 w-12 mx-auto text-destructive mb-4" />
            <p className="font-bold text-lg">Admin Access Required</p>
            <p className="text-muted-foreground">
              This panel is only accessible to authorized super-administrators.
            </p>
          </CardContent>
        </Card>
      </main>
    );
  }

  const handleAction = async (
    payoutId: string,
    action: 'approve' | 'reject' | 'mark_settled'
  ) => {
    setProcessingId(payoutId);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Admin authentication token missing.');
      const res = await fetch('/api/admin/approve-payout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          payoutId,
          action,
          rejectReason: action === 'reject' ? rejectReason : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Action could not be completed.');

      toast({
        title:
          action === 'approve'
            ? '✅ Payout Approved'
            : action === 'mark_settled'
            ? '✅ Payout Marked Settled'
            : '🚫 Payout Rejected',
        description: data.message,
      });
      setRejectReason('');
      setRequests((prev) => prev.filter((r) => r.id !== payoutId));
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Action Failed', description: error.message });
    } finally {
      setProcessingId(null);
    }
  };

  const totalPendingNaira = requests.reduce((sum, r) => sum + (Number(r.amountNaira) || 0), 0);
  const highRiskCount = requests.filter((r) => r.flagReasons.length > 1).length;

  return (
    <main className="col-span-12 md:col-span-8 lg:col-span-9 space-y-6">
      {/* Header */}
      <Card className="border-primary/20 bg-primary/5">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-primary/10">
              <ShieldCheck className="h-6 w-6 text-primary" />
            </div>
            <div>
              <CardTitle>Admin Panel — Payout Review</CardTitle>
              <CardDescription>Review and approve pending or flagged withdrawal requests</CardDescription>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={fetchRequests} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </CardHeader>
      </Card>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-3xl font-bold text-yellow-500">{requests.length}</p>
            <p className="text-sm text-muted-foreground mt-1">Pending Review</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-3xl font-bold text-green-500">
              ₦{totalPendingNaira.toLocaleString()}
            </p>
            <p className="text-sm text-muted-foreground mt-1">Total Equivalent Pending</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-3xl font-bold text-red-500">{highRiskCount}</p>
            <p className="text-sm text-muted-foreground mt-1">High-Risk Requests</p>
          </CardContent>
        </Card>
      </div>

      {/* Requests List */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5" />
            Pending Payout Requests
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : requests.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <CheckCircle2 className="h-12 w-12 mx-auto mb-3 text-green-500 opacity-50" />
              <p className="font-semibold">All clear!</p>
              <p className="text-sm">No payout requests pending review.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {requests.map((request) => {
                const isHighRisk = request.flagReasons.length > 1;
                const isFlaggedVelocity = request.status === 'flagged_velocity';
                const isProcessing = processingId === request.id;
                const formattedAmount = formatCurrencyAmount(request.amount, request.currency);
                const gatewayLabel =
                  request.payoutMethod === 'paystack' ? 'Paystack' : 'Flutterwave';
                const isAutomatedNgn = request.currency === 'NGN';

                return (
                  <div
                    key={request.id}
                    className={`rounded-xl border p-4 space-y-4 ${
                      isHighRisk || isFlaggedVelocity
                        ? 'border-red-500/40 bg-red-500/5'
                        : 'border-yellow-500/40 bg-yellow-500/5'
                    }`}
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={isHighRisk || isFlaggedVelocity ? 'destructive' : 'outline'}
                            className="text-xs"
                          >
                            {isHighRisk || isFlaggedVelocity
                              ? '🚨 High Risk'
                              : request.flagReasons.length > 0
                              ? '⚠️ Flagged'
                              : '🕒 Pending Review'}
                          </Badge>
                          <Badge variant="secondary" className="text-xs uppercase">
                            {gatewayLabel} • {request.currency}
                          </Badge>
                          <span className="text-xs text-muted-foreground font-mono">
                            {request.id.slice(0, 24)}
                            {request.id.length > 24 ? '...' : ''}
                          </span>
                        </div>
                        <p className="text-2xl font-bold text-green-600">
                          {formattedAmount}
                          {request.diamondAmount > 0 && (
                            <span className="ml-2 text-xs font-medium text-muted-foreground">
                              ({request.diamondAmount.toLocaleString()} Diamonds)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Submitted {formatSubmittedAgo(request.createdAt)}
                        </p>
                      </div>
                    </div>

                    <Separator />

                    {/* Bank Details */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      <div className="flex items-center gap-2">
                        <User className="h-4 w-4 text-muted-foreground shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs text-muted-foreground">Account Name</p>
                          <p className="font-semibold truncate">{request.accountName}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs text-muted-foreground">
                            {request.bankName ? `Bank (${request.bankName})` : 'Account Number'}
                          </p>
                          <p className="font-semibold font-mono truncate">
                            {request.accountNumber}
                          </p>
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <p className="text-xs text-muted-foreground">User ID</p>
                        <p className="font-mono text-xs break-all">{request.userId || 'N/A'}</p>
                      </div>
                    </div>

                    {/* Flag Reasons */}
                    {request.flagReasons.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold flex items-center gap-1.5 text-yellow-600 dark:text-yellow-400">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Flag Reasons:
                        </p>
                        {request.flagReasons.map((reason, i) => (
                          <p
                            key={i}
                            className="text-xs text-muted-foreground pl-4 border-l-2 border-yellow-500/40"
                          >
                            {reason}
                          </p>
                        ))}
                      </div>
                    )}

                    <Separator />

                    {/* Actions */}
                    <div className="flex flex-wrap gap-2">
                      {isAutomatedNgn ? (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              size="sm"
                              className="flex-1 min-w-[150px] bg-green-600 hover:bg-green-700"
                              disabled={isProcessing}
                            >
                              {isProcessing ? (
                                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                              ) : (
                                <ShieldCheck className="h-4 w-4 mr-2" />
                              )}
                              Approve &amp; Transfer
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Approve Payout?</AlertDialogTitle>
                              <AlertDialogDescription>
                                This will immediately transfer <strong>{formattedAmount}</strong> to{' '}
                                <strong>{request.accountName}</strong> via {gatewayLabel}. This
                                action cannot be undone.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                className="bg-green-600 hover:bg-green-700"
                                onClick={() => handleAction(request.id, 'approve')}
                              >
                                Yes, Transfer Now
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      ) : (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              size="sm"
                              className="flex-1 min-w-[150px] bg-green-600 hover:bg-green-700"
                              disabled={isProcessing}
                            >
                              {isProcessing ? (
                                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4 mr-2" />
                              )}
                              Mark Settled
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Mark Manual Payout as Settled?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Confirm that you have manually settled{' '}
                                <strong>{formattedAmount}</strong> to{' '}
                                <strong>{request.accountName}</strong> ({request.currency}).
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                className="bg-green-600 hover:bg-green-700"
                                onClick={() => handleAction(request.id, 'mark_settled')}
                              >
                                Confirm Settled
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}

                      {/* Reject */}
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            size="sm"
                            variant="destructive"
                            className="flex-1 min-w-[120px]"
                            disabled={isProcessing}
                          >
                            <ShieldX className="h-4 w-4 mr-2" />
                            Reject
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Reject Payout?</AlertDialogTitle>
                            <AlertDialogDescription>
                              The user&apos;s {formattedAmount} will be returned to their earnings
                              balance. You can provide a reason below.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <Textarea
                            placeholder="Reason for rejection (optional — user will see this)"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            className="mt-2"
                          />
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-destructive hover:bg-destructive/90"
                              onClick={() => handleAction(request.id, 'reject')}
                            >
                              Reject &amp; Refund
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
