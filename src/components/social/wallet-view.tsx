'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { format } from 'date-fns';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import {
  Loader2,
  Gem,
  Coins,
  Sparkles,
  Globe,
  Phone,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Receipt,
  RefreshCw,
  Download,
  Printer,
  TrendingUp,
  Clock,
  Wallet,
  ArrowUpRight,
  Building2,
  Info,
  CreditCard,
} from 'lucide-react';
import { PhoneVerificationDialog } from './phone-verification-dialog';
import { TransactionReceiptDialog, type ReceiptData } from './transaction-receipt-dialog';
import { CreatorEarningsCharts } from './creator-earnings-charts';
import { PayoutTrackerCard } from './payout-tracker-card';
import { MonetizationEligibilityPanel } from './monetization-eligibility-panel';
import { isPhoneVerificationLocked } from '@/lib/phone-verification-lock';
import { resolveProEntitlements } from '@/lib/pro-membership';
import {
  COIN_PACKAGES,
  formatCurrencyAmount,
  getRegionByCountry,
  getRegionByCurrency,
  isAnyAmountWithdrawalAdmin,
  MINIMUM_PAYOUT_DIAMONDS,
  MONETIZATION_REGIONS,
  resolveMinimumPayoutDiamonds,
  type PaymentGatewayId,
} from '@/lib/monetization-regions';
import type {
  AnalyticsGranularity,
  ChartBucketPoint,
  SourceBreakdownItem,
  UnifiedEarningRow,
  UnifiedPayoutRow,
  UnifiedPurchaseRow,
} from '@/lib/creator-analytics-server';
import { type CurrentUser } from './social-dashboard';
import { auth, getAppCheckHeaders } from '@/lib/firebase';

interface WalletViewProps {
  currentUser: CurrentUser;
}

interface SummaryApiResponse {
  currency: string;
  granularity: AnalyticsGranularity;
  kpis: {
    availableCoins: number;
    availableDiamonds: number;
    availableFiatGross: number;
    availableFiatNet: number;
    pendingDiamonds: number;
    pendingFiatNet: number;
    pendingPayoutsCount: number;
    completedPayoutsDiamonds: number;
    completedPayoutsFiat: number;
    completedPayoutsCount: number;
    lifetimeDiamonds: number;
    lifetimeFiatGross: number;
    lifetimeFiatNet: number;
    filteredDiamonds: number;
    filteredFiatNet: number;
    totalFeesPaidFiat: number;
    payoutFeeRate: number;
    creatorKeepRate: number;
    isPro: boolean;
  };
  chartSeries: ChartBucketPoint[];
  sourceBreakdown: SourceBreakdownItem[];
  earnings: UnifiedEarningRow[];
  payouts: UnifiedPayoutRow[];
  purchases: UnifiedPurchaseRow[];
  hasMadeFirstPurchase: boolean;
}

const createPayoutFormSchema = (minDiamonds: number) =>
  z.object({
    diamondAmount: z.coerce
      .number()
      .int()
      .positive('Must be a positive integer')
      .min(minDiamonds, {
        message: `Minimum payout is ${minDiamonds.toLocaleString()} ${minDiamonds === 1 ? 'diamond' : 'diamonds'}.`,
      }),
    bankCode: z.string().min(2, 'Please select a bank or payout institution.'),
    accountNumber: z
      .string()
      .trim()
      .min(6, 'Enter a valid account, IBAN, or mobile money number')
      .max(34, 'Account identifier is too long'),
    routingCode: z.string().trim().max(40).optional(),
    accountName: z.string().trim().min(2, 'Account holder name is required.'),
  });

type PayoutFormValues = z.infer<ReturnType<typeof createPayoutFormSchema>>;

function formatIsoDate(iso?: string, ms?: number): string {
  const value = ms || (iso ? Date.parse(iso) : 0);
  if (!value || !Number.isFinite(value)) return 'Recent';
  try {
    return format(new Date(value), 'PPP p');
  } catch {
    return 'Recent';
  }
}

export default function WalletView({ currentUser }: WalletViewProps) {
  const [selectedCountry, setSelectedCountry] = useState<string>('NG');
  const currentRegion = useMemo(() => getRegionByCountry(selectedCountry), [selectedCountry]);
  const [paymentGateway, setPaymentGateway] = useState<PaymentGatewayId>('flutterwave');

  // Analytics filter state
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('daily');
  const [dateRange, setDateRange] = useState<string>('30d');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');

  // Server-aggregated dashboard state (eliminates unbounded client Firestore listeners)
  const [summary, setSummary] = useState<SummaryApiResponse | null>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState<boolean>(true);
  const [isDownloadingCsv, setIsDownloadingCsv] = useState<boolean>(false);

  // Checkout & payout form state
  const [isPurchasing, setIsPurchasing] = useState<number | null>(null);
  const [customCoinAmount, setCustomCoinAmount] = useState<string>('');
  const [banks, setBanks] = useState<{ name: string; code: string }[]>([]);
  const [isLoadingBanks, setIsLoadingBanks] = useState<boolean>(false);
  const [isResolving, setIsResolving] = useState<boolean>(false);
  const [allowManualAccountName, setAllowManualAccountName] = useState<boolean>(false);
  const [isPhoneDialogOpen, setIsPhoneDialogOpen] = useState<boolean>(false);
  const [activeReceipt, setActiveReceipt] = useState<ReceiptData | null>(null);
  const [localVerifiedPhone, setLocalVerifiedPhone] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>('overview');

  const proEntitlements = resolveProEntitlements(currentUser as any);
  const payoutFeeRate = summary?.kpis.payoutFeeRate ?? proEntitlements.payoutFeeRate;
  const payoutKeepRate = summary?.kpis.creatorKeepRate ?? proEntitlements.creatorKeepRate;
  const payoutFeePercent = Math.round(payoutFeeRate * 100);
  const payoutKeepPercent = Math.round(payoutKeepRate * 100);

  const [authEmail, setAuthEmail] = useState<string | null>(
    () => auth.currentUser?.email || currentUser?.email || null
  );
  useEffect(() => {
    if (auth.currentUser?.email) {
      setAuthEmail(auth.currentUser.email);
      return;
    }
    const unsub = auth.onAuthStateChanged((u) => {
      if (u?.email) setAuthEmail(u.email);
    });
    return () => unsub();
  }, []);

  const isUnlimitedAdminWithdraw = isAnyAmountWithdrawalAdmin(authEmail, true);
  const minPayoutDiamonds = resolveMinimumPayoutDiamonds(authEmail, true);
  const payoutFormSchema = useMemo(
    () => createPayoutFormSchema(minPayoutDiamonds),
    [minPayoutDiamonds]
  );

  const isSuperAdmin =
    (currentUser as any)?.role === 'super_admin' ||
    (currentUser as any)?.isAdmin === true ||
    String(currentUser?.handle || '').toLowerCase() === 'mow' ||
    isUnlimitedAdminWithdraw;

  const verifiedPhone =
    localVerifiedPhone ||
    ((currentUser as any)?.phoneVerified === true && (currentUser as any)?.phoneNumber
      ? String((currentUser as any).phoneNumber)
      : null);
  const isEmailVerifiedForPayout = Boolean(
    (currentUser as any)?.emailVerified === true && currentUser?.email
  );
  const isPhoneVerifiedForPayout = Boolean(
    isPhoneVerificationLocked() || verifiedPhone || isEmailVerifiedForPayout || isSuperAdmin
  );

  // Keep payment gateway truthful to selected region
  useEffect(() => {
    if (!currentRegion.payInGateways.includes(paymentGateway)) {
      setPaymentGateway(currentRegion.payInGateways[0]);
    }
  }, [currentRegion, paymentGateway]);

  const form = useForm<PayoutFormValues>({
    resolver: zodResolver(payoutFormSchema),
    defaultValues: {
      diamondAmount: minPayoutDiamonds,
      bankCode: '',
      accountNumber: '',
      routingCode: '',
      accountName: '',
    },
  });

  useEffect(() => {
    const currentAmount = Number(form.getValues('diamondAmount') || 0);
    if (isUnlimitedAdminWithdraw && currentAmount === MINIMUM_PAYOUT_DIAMONDS) {
      form.setValue('diamondAmount', 1, { shouldValidate: true });
    }
  }, [isUnlimitedAdminWithdraw, form]);

  const getFreshToken = useCallback(async (): Promise<string | null> => {
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
    return await new Promise<string | null>((resolve) => {
      const unsub = auth.onAuthStateChanged(async (u) => {
        unsub();
        resolve(u ? await u.getIdToken() : null);
      });
    });
  }, []);

  // Load verified server-side monetization summary
  const loadSummary = useCallback(async () => {
    setIsLoadingSummary(true);
    try {
      const token = await getFreshToken();
      if (!token) return;
      const params = new URLSearchParams({
        currency: currentRegion.currency,
        granularity,
        source: sourceFilter,
      });
      if (dateRange === 'custom') {
        if (customStartDate) params.set('startDate', customStartDate);
        if (customEndDate) params.set('endDate', customEndDate);
      } else if (dateRange !== 'all') {
        params.set('range', dateRange);
      }

      const res = await fetch(`/api/creator/monetization/summary?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load wallet summary.');
      setSummary(json);
    } catch (err: any) {
      console.error('[WalletView] Summary load error:', err);
    } finally {
      setIsLoadingSummary(false);
    }
  }, [
    currentRegion.currency,
    granularity,
    sourceFilter,
    dateRange,
    customStartDate,
    customEndDate,
    getFreshToken,
  ]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  // Handle redirect callbacks after Flutterwave/Paystack coin purchase
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const payment = params.get('payment');
    const coins = params.get('coins');
    const bonus = params.get('bonus');
    const ref = params.get('reference') || params.get('trxref') || params.get('tx_ref');
    const transactionId = params.get('transaction_id');

    if (payment === 'success') {
      const totalNum = coins ? Number(coins) : 0;
      const bonusNum = bonus ? Number(bonus) : 0;
      toast({
        title: 'Payment Confirmed',
        description:
          bonusNum > 0 && totalNum > bonusNum
            ? `Credited ${(totalNum - bonusNum).toLocaleString()} Coins + ${bonusNum.toLocaleString()} First-Time Bonus Coins (${totalNum.toLocaleString()} total).`
            : totalNum > 0
            ? `Successfully credited ${totalNum.toLocaleString()} Coins to your wallet.`
            : 'Your payment has been verified and Coins added.',
      });
      window.history.replaceState({}, document.title, window.location.pathname);
      void loadSummary();
    } else if (payment === 'failed' || payment === 'error') {
      const reason = params.get('reason') || 'Transaction was cancelled or could not be verified.';
      toast({
        title: 'Payment Incomplete',
        description: reason.replace(/_/g, ' '),
        variant: 'destructive',
      });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if ((ref || transactionId) && !payment) {
      const verifyEndpoint =
        ref && !ref.startsWith('flw_tx_') && !transactionId
          ? '/api/paystack/verify'
          : '/api/flutterwave/verify';
      (async () => {
        try {
          const [idToken, appCheckHeaders] = await Promise.all([
            auth.currentUser?.getIdToken(),
            getAppCheckHeaders(),
          ]);
          if (!idToken) return;
          const res = await fetch(verifyEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
              ...appCheckHeaders,
            },
            body: JSON.stringify({ reference: ref, transaction_id: transactionId }),
          });
          const data = await res.json();
          if (data.success) {
            toast({
              title: 'Payment Verified',
              description: `Successfully credited ${data.coinsAdded || 'new'} Coins to your wallet.`,
            });
            void loadSummary();
          } else {
            toast({
              title: 'Verification Notice',
              description: data.error || 'Could not automatically verify payment reference.',
              variant: 'destructive',
            });
          }
          window.history.replaceState({}, document.title, window.location.pathname);
        } catch {}
      })();
    }
  }, [loadSummary]);

  // Load banks list for selected payout country
  useEffect(() => {
    setBanks([]);
    setIsLoadingBanks(true);
    setAllowManualAccountName(selectedCountry !== 'NG');
    form.setValue('bankCode', '');
    form.setValue('accountName', '');
    form.setValue('routingCode', '');
    fetch(`/api/flutterwave/payout?country=${selectedCountry}`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.banks)) setBanks(data.banks);
      })
      .catch(console.error)
      .finally(() => setIsLoadingBanks(false));
  }, [selectedCountry, form]);

  // Auto-resolve Nigerian 10-digit NUBAN account holder name
  const watchBankCode = form.watch('bankCode');
  const watchAccountNumber = form.watch('accountNumber');
  const watchDiamonds = Number(form.watch('diamondAmount') || 0);

  useEffect(() => {
    if (watchAccountNumber?.length >= 6 && watchBankCode) {
      if (selectedCountry !== 'NG') {
        setAllowManualAccountName(true);
        return;
      }
      if (watchAccountNumber.length !== 10) return;

      setIsResolving(true);
      (async () => {
        try {
          const idToken = await auth.currentUser?.getIdToken();
          const res = await fetch(
            `/api/flutterwave/resolve-account?account_number=${encodeURIComponent(
              watchAccountNumber
            )}&bank_code=${encodeURIComponent(watchBankCode)}&country=${selectedCountry}`,
            {
              headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
            }
          );
          const data = await res.json();
          setIsResolving(false);
          if (data.verified && data.accountName) {
            setAllowManualAccountName(false);
            form.setValue('accountName', data.accountName, { shouldValidate: true });
            form.clearErrors('accountNumber');
          } else if (data.manualEntryAllowed) {
            setAllowManualAccountName(true);
            form.clearErrors('accountNumber');
          } else {
            setAllowManualAccountName(true);
            form.setError('accountNumber', {
              type: 'manual',
              message: data.error || 'Account could not be auto-verified',
            });
          }
        } catch {
          setIsResolving(false);
          setAllowManualAccountName(true);
        }
      })();
    }
  }, [watchAccountNumber, watchBankCode, selectedCountry, form]);

  const availableCoins = summary?.kpis.availableCoins ?? Number(currentUser.coins || 0);
  const availableDiamonds = summary?.kpis.availableDiamonds ?? Number(currentUser.diamonds || 0);
  const availableFiatNet =
    summary?.kpis.availableFiatNet ??
    Number((availableDiamonds * currentRegion.diamondRate * payoutKeepRate).toFixed(2));
  const pendingDiamonds = summary?.kpis.pendingDiamonds ?? 0;
  const pendingFiatNet = summary?.kpis.pendingFiatNet ?? 0;
  const lifetimeDiamonds = summary?.kpis.lifetimeDiamonds ?? availableDiamonds;
  const lifetimeFiatNet =
    summary?.kpis.lifetimeFiatNet ??
    Number((lifetimeDiamonds * currentRegion.diamondRate * payoutKeepRate).toFixed(2));
  const completedPayoutsFiat = summary?.kpis.completedPayoutsFiat ?? 0;
  const completedPayoutsCount = summary?.kpis.completedPayoutsCount ?? 0;

  const isEligibleFirstTimeBuyer = !(
    summary?.hasMadeFirstPurchase ?? currentUser.hasMadeFirstPurchase === true
  );

  // Authenticated Coin Purchase Checkout (preserves Flutterwave & Paystack + exact existing rates)
  const handlePurchase = async (coinAmount: number) => {
    setIsPurchasing(coinAmount);
    try {
      const token = await getFreshToken();
      if (!token) {
        throw new Error('Please sign in again to start checkout.');
      }

      const safeBaseCoins = Math.floor(coinAmount);
      let priceLocal = Number((safeBaseCoins * currentRegion.coinRate).toFixed(2));
      const pkg = COIN_PACKAGES.find((p) => p.coins === safeBaseCoins);
      if (pkg) priceLocal = Number((pkg.priceMult * currentRegion.coinRate).toFixed(2));

      const payload = {
        email: currentUser.email || auth.currentUser?.email || 'member@lonkind.com',
        amount: priceLocal,
        coins: safeBaseCoins,
        coinsToCredit: safeBaseCoins,
        currency: currentRegion.currency,
      };

      const canUsePaystack = currentRegion.payInGateways.includes('paystack');
      const primaryEndpoint =
        paymentGateway === 'paystack' && canUsePaystack
          ? '/api/paystack/initialize'
          : '/api/flutterwave/initialize';
      const fallbackEndpoint =
        primaryEndpoint === '/api/paystack/initialize'
          ? '/api/flutterwave/initialize'
          : canUsePaystack
          ? '/api/paystack/initialize'
          : null;

      let res = await fetch(primaryEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      let data = await res.json().catch(() => ({}));

      if ((!res.ok || !data.authorizationUrl) && fallbackEndpoint) {
        const fbRes = await fetch(fallbackEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });
        const fbData = await fbRes.json().catch(() => ({}));
        if (fbRes.ok && fbData.authorizationUrl) {
          res = fbRes;
          data = fbData;
        } else {
          throw new Error(
            data.error || fbData.error || 'Failed to initialize checkout with payment gateway.'
          );
        }
      } else if (!res.ok || !data.authorizationUrl) {
        throw new Error(data.error || 'Failed to initialize checkout with payment gateway.');
      }

      window.location.href = data.authorizationUrl;
    } catch (error: any) {
      toast({
        title: 'Checkout Error',
        description: error.message || 'There was an error initiating checkout.',
        variant: 'destructive',
      });
      setIsPurchasing(null);
    }
  };

  // Submit Creator Payout Request
  const onSubmitPayout = async (values: PayoutFormValues) => {
    if (!isPhoneVerifiedForPayout) {
      setIsPhoneDialogOpen(true);
      toast({
        title: 'Phone Verification Required',
        description: 'Verify your phone number to unlock Diamond payouts.',
      });
      return;
    }

    if (values.diamondAmount > availableDiamonds) {
      form.setError('diamondAmount', {
        type: 'manual',
        message: `Insufficient balance. You have ${availableDiamonds.toLocaleString()} diamonds available.`,
      });
      return;
    }

    if (currentRegion.requiresRoutingCode && !values.routingCode?.trim()) {
      form.setError('routingCode', {
        type: 'manual',
        message: `${currentRegion.routingCodeLabel || 'Routing/SWIFT code'} is required.`,
      });
      return;
    }

    setIsPurchasing(-1);
    try {
      const token = await getFreshToken();
      if (!token) {
        throw new Error('Your session could not be verified. Please sign in again.');
      }

      const usePaystack =
        paymentGateway === 'paystack' && currentRegion.payoutGateways.includes('paystack');
      const payoutEndpoint = usePaystack ? '/api/paystack/payout' : '/api/flutterwave/payout';
      const selectedBankObj = banks.find((b) => b.code === values.bankCode);

      const res = await fetch(payoutEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          diamondAmount: values.diamondAmount,
          bankCode: values.bankCode,
          bankName: selectedBankObj?.name || values.bankCode,
          accountNumber: values.accountNumber,
          routingCode: values.routingCode || undefined,
          accountName: values.accountName,
          currency: currentRegion.currency,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data?.code === 'PHONE_VERIFICATION_REQUIRED') {
          setIsPhoneDialogOpen(true);
        }
        throw new Error(data.error || 'Could not submit payout request.');
      }

      toast({
        title: 'Payout Request Submitted',
        description: data.message,
      });
      form.reset({
        diamondAmount: minPayoutDiamonds,
        bankCode: '',
        accountNumber: '',
        routingCode: '',
        accountName: '',
      });
      await loadSummary();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Withdrawal Could Not Be Processed',
        description: error.message || 'Please check your payout details and try again.',
      });
    } finally {
      setIsPurchasing(null);
    }
  };

  // Download Official CSV Financial Statement
  const handleDownloadStatement = async () => {
    setIsDownloadingCsv(true);
    try {
      const token = await getFreshToken();
      if (!token) throw new Error('Please sign in again.');
      const params = new URLSearchParams({
        format: 'csv',
        currency: currentRegion.currency,
        source: sourceFilter,
      });
      if (dateRange === 'custom') {
        if (customStartDate) params.set('startDate', customStartDate);
        if (customEndDate) params.set('endDate', customEndDate);
      }

      const res = await fetch(`/api/creator/monetization/statement?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Unable to generate financial statement.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lonkind-creator-statement-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast({
        title: 'Financial Statement Downloaded',
        description: 'Your verified CSV statement has been saved.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Statement Export Failed',
        description: err.message,
      });
    } finally {
      setIsDownloadingCsv(false);
    }
  };

  const openPayoutReceipt = (p: UnifiedPayoutRow) => {
    const reg = getRegionByCurrency(p.currency);
    setActiveReceipt({
      kind: 'payout',
      reference: p.reference,
      title: 'Creator Diamond Payout',
      status: p.statusLabel,
      formattedDate: formatIsoDate(p.createdAt, p.createdAtMs),
      accountHolderName: currentUser.name || 'Creator',
      accountHandle: currentUser.handle,
      accountEmail: currentUser.email,
      currency: p.currency,
      currencySymbol: reg.symbol,
      gateway: p.gateway,
      diamondAmount: p.diamondAmount,
      grossAmount: p.grossAmount,
      platformFee: p.platformFee,
      platformFeePercent: Math.round(p.platformFeeRate * 100),
      netPayoutAmount: p.amount,
      bankName: p.bankName,
      accountNumber: p.accountNumber,
      beneficiaryName: p.accountName,
    });
  };

  const openPurchaseReceipt = (tx: UnifiedPurchaseRow) => {
    const reg = getRegionByCurrency(tx.currency);
    setActiveReceipt({
      kind: 'purchase',
      reference: tx.id,
      title: tx.description || 'Lonkind Coin Purchase',
      status: tx.status,
      formattedDate: formatIsoDate(tx.createdAt, tx.createdAtMs),
      accountHolderName: currentUser.name || 'Member',
      accountHandle: currentUser.handle,
      accountEmail: currentUser.email,
      currency: tx.currency,
      currencySymbol: reg.symbol,
      gateway: tx.gateway,
      coinsCredited: tx.coinsAdded,
      baseCoins: tx.baseCoins,
      bonusCoins: tx.bonusCoins,
      amountPaid: tx.amount,
      description: tx.description,
    });
  };

  // Pre-withdrawal preview math (strictly preserves existing rates & fees)
  const previewGrossFiat = Number((Math.max(0, watchDiamonds) * currentRegion.diamondRate).toFixed(2));
  const previewFeeFiat = Number((previewGrossFiat * payoutFeeRate).toFixed(2));
  const previewNetFiat = Number((previewGrossFiat * payoutKeepRate).toFixed(2));

  return (
    <div className="space-y-5">
      {/* Top Toolbar: Region / Currency Selector & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-border/60 bg-card/70 p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Globe className="h-4 w-4 text-primary" />
            <span>Region &amp; Currency:</span>
          </div>
          <Select value={selectedCountry} onValueChange={setSelectedCountry}>
            <SelectTrigger className="w-[215px] h-9 text-xs font-semibold">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MONETIZATION_REGIONS.map((r) => (
                <SelectItem key={r.country} value={r.country}>
                  {r.flag} {r.name} ({r.currency})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Badge variant="outline" className="text-[11px] font-medium">
            {currentRegion.payoutMode === 'automated'
              ? 'Verified Local Bank Payouts'
              : 'International Settlement Review'}
          </Badge>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={() => void loadSummary()}
            disabled={isLoadingSummary}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingSummary ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5"
            onClick={handleDownloadStatement}
            disabled={isDownloadingCsv}
          >
            {isDownloadingCsv ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            CSV Statement
          </Button>
        </div>
      </div>

      {/* 4-KPI Creator Financial Summary Strip (100% Verified Data) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Card className="border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-card to-card">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Lifetime Earnings (Net Est.)</span>
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="text-2xl font-extrabold tracking-tight">
              {formatCurrencyAmount(lifetimeFiatNet, currentRegion.currency)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {lifetimeDiamonds.toLocaleString()} Diamonds across all verified channels
            </p>
          </CardContent>
        </Card>

        <Card className="border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-card to-card">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Available Earnings</span>
              <Gem className="h-4 w-4 text-sky-500" />
            </div>
            <p className="text-2xl font-extrabold tracking-tight">
              {formatCurrencyAmount(availableFiatNet, currentRegion.currency)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {availableDiamonds.toLocaleString()} Diamonds ready • Keep {payoutKeepPercent}%
            </p>
          </CardContent>
        </Card>

        <Card className="border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-card to-card">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Pending Earnings</span>
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            <p className="text-2xl font-extrabold tracking-tight">
              {formatCurrencyAmount(pendingFiatNet, currentRegion.currency)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {pendingDiamonds.toLocaleString()} Diamonds in {summary?.kpis.pendingPayoutsCount ?? 0}{' '}
              in-flight payout(s)
            </p>
          </CardContent>
        </Card>

        <Card className="border-violet-500/30 bg-gradient-to-br from-violet-500/10 via-card to-card">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">Completed Payouts</span>
              <CheckCircle2 className="h-4 w-4 text-violet-500" />
            </div>
            <p className="text-2xl font-extrabold tracking-tight">
              {formatCurrencyAmount(completedPayoutsFiat, currentRegion.currency)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {completedPayoutsCount} settled withdrawal(s)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Spending Coin Balance Bar (Strictly Gifting / VIP / Marketplace — isolated from Ads & Pro) */}
      <Card className="border-border/60 bg-muted/25">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Coins className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground">
                Lonkind Coin Balance (Gifting, VIP &amp; Marketplace)
              </p>
              <p className="text-xl font-extrabold">
                {availableCoins.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-muted-foreground">Coins</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="gap-1.5"
              onClick={() => setActiveTab('buy-coins')}
            >
              <CreditCard className="h-4 w-4" />
              Buy Coins
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setActiveTab('payouts')}
            >
              <ArrowUpRight className="h-4 w-4" />
              Withdraw Diamonds
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Main Navigation Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="w-full justify-start overflow-x-auto h-auto flex-wrap sm:flex-nowrap gap-1 bg-muted/60 p-1">
          <TabsTrigger value="overview" className="text-xs sm:text-sm">
            Analytics Overview
          </TabsTrigger>
          <TabsTrigger value="payouts" className="text-xs sm:text-sm">
            Withdraw &amp; Payouts
          </TabsTrigger>
          <TabsTrigger value="history" className="text-xs sm:text-sm">
            Earnings &amp; Statements
          </TabsTrigger>
          <TabsTrigger value="buy-coins" className="text-xs sm:text-sm">
            Buy Coins
          </TabsTrigger>
          <TabsTrigger value="eligibility" className="text-xs sm:text-sm gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" />
            Eligibility &amp; Protection
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: ANALYTICS OVERVIEW */}
        <TabsContent value="overview" className="space-y-4">
          <CreatorEarningsCharts
            currency={currentRegion.currency}
            granularity={granularity}
            onGranularityChange={setGranularity}
            range={dateRange}
            onRangeChange={setDateRange}
            sourceFilter={sourceFilter}
            onSourceFilterChange={setSourceFilter}
            startDate={customStartDate}
            endDate={customEndDate}
            onStartDateChange={setCustomStartDate}
            onEndDateChange={setCustomEndDate}
            chartSeries={summary?.chartSeries ?? []}
            sourceBreakdown={summary?.sourceBreakdown ?? []}
            filteredDiamonds={summary?.kpis.filteredDiamonds ?? 0}
            filteredFiatNet={summary?.kpis.filteredFiatNet ?? 0}
            isLoading={isLoadingSummary}
          />
        </TabsContent>

        {/* TAB 2: CREATOR WITHDRAWALS & PAYOUT TRACKER */}
        <TabsContent value="payouts" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            {/* Payout Request Form */}
            <Card className="lg:col-span-3 border-border/60">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                      <Wallet className="h-5 w-5 text-emerald-500" />
                      Request Creator Payout ({currentRegion.flag} {currentRegion.currency})
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Minimum withdrawal:{' '}
                      {isUnlimitedAdminWithdraw
                        ? 'Any amount (1+ Diamond — Admin Treasury)'
                        : `${minPayoutDiamonds.toLocaleString()} Diamonds`}{' '}
                      • {currentRegion.expectedProcessingTime}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Honest Corridor & Provider Info Banner */}
                <div
                  className={`rounded-xl border p-3 text-xs flex items-start gap-2.5 ${
                    currentRegion.payoutMode === 'automated'
                      ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                      : 'border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  <Info className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      {currentRegion.payoutMode === 'automated'
                        ? `Verified Local Bank Rail (${currentRegion.name})`
                        : `${currentRegion.name} (${currentRegion.currency}) — Compliance & Manual Settlement Review`}
                    </p>
                    <p className="opacity-90">{currentRegion.payoutCorridorNote}</p>
                  </div>
                </div>

                {!isPhoneVerifiedForPayout && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2 text-xs">
                      <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                      <span>Verify your phone number to unlock Diamond withdrawals.</span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setIsPhoneDialogOpen(true)}
                    >
                      <Phone className="h-3.5 w-3.5 mr-1.5" />
                      Verify Phone
                    </Button>
                  </div>
                )}

                {/* Payout Gateway Selector (only displays verified gateways for selected country) */}
                {currentRegion.payoutGateways.length > 1 && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Payout Provider</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {currentRegion.payoutGateways.map((gw) => (
                        <button
                          key={gw}
                          type="button"
                          onClick={() => setPaymentGateway(gw)}
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold capitalize transition-all ${
                            paymentGateway === gw
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-background hover:bg-muted/50'
                          }`}
                        >
                          {gw}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmitPayout)} className="space-y-4">
                    <FormField
                      control={form.control}
                      name="diamondAmount"
                      render={({ field }) => (
                        <FormItem>
                          <div className="flex items-center justify-between">
                            <FormLabel className="text-xs font-semibold">
                              Diamonds to Withdraw
                            </FormLabel>
                            <button
                              type="button"
                              onClick={() =>
                                form.setValue(
                                  'diamondAmount',
                                  Math.max(minPayoutDiamonds, availableDiamonds),
                                  { shouldValidate: true }
                                )
                              }
                              className="text-[11px] font-semibold text-primary hover:underline"
                            >
                              Use Max ({availableDiamonds.toLocaleString()})
                            </button>
                          </div>
                          <FormControl>
                            <Input
                              type="number"
                              min={minPayoutDiamonds}
                              step={1}
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="bankCode"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold">
                            Bank / Financial Institution
                          </FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            disabled={isLoadingBanks}
                          >
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue
                                  placeholder={
                                    isLoadingBanks ? 'Loading institutions…' : 'Select institution'
                                  }
                                />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent className="max-h-64">
                              {banks.map((b) => (
                                <SelectItem key={`${b.code}_${b.name}`} value={b.code}>
                                  {b.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="accountNumber"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold">
                            {currentRegion.accountNumberLabel}
                          </FormLabel>
                          <FormControl>
                            <Input
                              placeholder={currentRegion.accountNumberPlaceholder}
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {currentRegion.requiresRoutingCode && (
                      <FormField
                        control={form.control}
                        name="routingCode"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold">
                              {currentRegion.routingCodeLabel}
                            </FormLabel>
                            <FormControl>
                              <Input
                                placeholder={currentRegion.routingCodePlaceholder}
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}

                    <FormField
                      control={form.control}
                      name="accountName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold flex items-center gap-1.5">
                            Beneficiary Account Holder Name
                            {isResolving && <Loader2 className="h-3 w-3 animate-spin" />}
                          </FormLabel>
                          <FormControl>
                            <Input
                              placeholder="Full legal name matching your bank account"
                              readOnly={selectedCountry === 'NG' && !allowManualAccountName && Boolean(field.value)}
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <Button
                      type="submit"
                      className="w-full"
                      disabled={isPurchasing === -1 || availableDiamonds < minPayoutDiamonds}
                    >
                      {isPurchasing === -1 ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin mr-2" />
                          Submitting Payout…
                        </>
                      ) : (
                        <>
                          <Building2 className="h-4 w-4 mr-2" />
                          Request Payout ({formatCurrencyAmount(previewNetFiat, currentRegion.currency)})
                        </>
                      )}
                    </Button>
                  </form>
                </Form>
              </CardContent>
            </Card>

            {/* Transparent Fee, Rate & Processing Card */}
            <Card className="lg:col-span-2 border-border/60 h-fit">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Payout Breakdown</CardTitle>
                <CardDescription className="text-xs">
                  Exact fees and net settlement before you submit.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">Display Rate</span>
                  <span className="font-semibold">
                    1 Diamond = {formatCurrencyAmount(currentRegion.diamondRate, currentRegion.currency, { maximumFractionDigits: 3 })}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">Gross Value</span>
                  <span className="font-semibold">
                    {formatCurrencyAmount(previewGrossFiat, currentRegion.currency)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted-foreground">
                    Platform Commission ({payoutFeePercent}%{' '}
                    {summary?.kpis.isPro || proEntitlements.isPro ? 'Pro' : 'Standard'})
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    -{formatCurrencyAmount(previewFeeFiat, currentRegion.currency)}
                  </span>
                </div>
                {!(summary?.kpis.isPro || proEntitlements.isPro) && (
                  <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-2 text-[11px] flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      <strong className="text-foreground">Lonkind Pro:</strong> Lower cut from{' '}
                      <strong className="text-foreground">25%</strong> to{' '}
                      <strong className="text-emerald-500">20%</strong> (keep 80%)
                    </span>
                    <Link
                      href="/settings/pro"
                      className="font-bold text-indigo-400 hover:underline shrink-0"
                    >
                      Upgrade →
                    </Link>
                  </div>
                )}
                <div className="flex justify-between py-2 text-sm font-extrabold">
                  <span>Estimated Net Payout</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {formatCurrencyAmount(previewNetFiat, currentRegion.currency)}
                  </span>
                </div>

                <div className="rounded-lg bg-muted/40 p-3 space-y-1.5 text-[11px] text-muted-foreground">
                  <p>
                    <strong className="text-foreground">Minimum Withdrawal:</strong>{' '}
                    {isUnlimitedAdminWithdraw
                      ? 'Any amount (min 1 Diamond)'
                      : `${minPayoutDiamonds.toLocaleString()} Diamonds`}
                  </p>
                  <p>
                    <strong className="text-foreground">Processing Window:</strong>{' '}
                    {currentRegion.expectedProcessingTime}
                  </p>
                  <p>
                    <strong className="text-foreground">Automatic Refund Guarantee:</strong> If a
                    bank transfer fails or is reversed, 100% of escrowed Diamonds are refunded to
                    your balance.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Payout History & 5-State Status Tracker */}
          <Card className="border-border/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Payout Status &amp; History</CardTitle>
              <CardDescription className="text-xs">
                Real-time tracking across Pending Review, Processing, Completed, Failed, and Reversed payouts.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!summary?.payouts?.length ? (
                <p className="text-xs text-muted-foreground text-center py-8 border border-dashed rounded-xl">
                  No withdrawal requests recorded yet.
                </p>
              ) : (
                summary.payouts.map((p) => (
                  <PayoutTrackerCard
                    key={p.id}
                    payout={p}
                    onViewReceipt={openPayoutReceipt}
                  />
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: UNIFIED EARNINGS, PURCHASES & DOWNLOADABLE STATEMENTS */}
        <TabsContent value="history" className="space-y-4">
          <Card className="border-border/60">
            <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base">Verified Creator Earnings Ledger</CardTitle>
                <CardDescription className="text-xs">
                  Includes Live Stream Gifts, Post Tips, VIP Post Unlocks, VIP Club Subscriptions, and Digital Marketplace sales.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={handleDownloadStatement}
                  disabled={isDownloadingCsv}
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => window.print()}
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / PDF
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {!summary?.earnings?.length ? (
                <p className="text-xs text-muted-foreground text-center py-8 border border-dashed rounded-xl">
                  No verified creator earnings match the selected filters.
                </p>
              ) : (
                summary.earnings.map((e) => (
                  <div
                    key={e.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border/60 p-3 hover:bg-muted/25 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <span className="text-xl leading-none mt-0.5">{e.emoji}</span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold">{e.title}</span>
                          <Badge variant="secondary" className="text-[10px]">
                            {e.sourceLabel}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="text-[10px] border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                          >
                            Available
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          From {e.fromUserName} • {formatIsoDate(e.createdAt, e.createdAtMs)}
                          {e.platformFeeCoins > 0
                            ? ` • Platform split: ${e.platformFeeCoins.toLocaleString()} Coins`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="text-left sm:text-right pl-8 sm:pl-0">
                      <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                        +{e.diamondsEarned.toLocaleString()} Diamonds
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Net est. {formatCurrencyAmount(e.netFiat, e.currency)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Coin Purchase History with Receipts */}
          <Card className="border-border/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Coin Purchases &amp; Wallet Transactions</CardTitle>
              <CardDescription className="text-xs">
                Verified payment receipts for Coin top-ups and platform orders.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {!summary?.purchases?.length ? (
                <p className="text-xs text-muted-foreground text-center py-6 border border-dashed rounded-xl">
                  No purchase transactions yet.
                </p>
              ) : (
                summary.purchases.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border/60 p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold">{tx.description}</span>
                        <Badge
                          variant="outline"
                          className="text-[10px] uppercase"
                        >
                          {tx.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {tx.gateway.toUpperCase()} • {formatIsoDate(tx.createdAt, tx.createdAtMs)}
                        {tx.bonusCoins > 0 ? ` • Includes +${tx.bonusCoins.toLocaleString()} Bonus Coins` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-bold">
                          {tx.coinsAdded > 0 ? `+${tx.coinsAdded.toLocaleString()} Coins` : `${tx.coinsAdded.toLocaleString()} Coins`}
                        </p>
                        {tx.amount > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            {formatCurrencyAmount(tx.amount, tx.currency)}
                          </p>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1"
                        onClick={() => openPurchaseReceipt(tx)}
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        Receipt
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: BUY COINS (Preserves Existing Packages, Rates & Flutterwave/Paystack) */}
        <TabsContent value="buy-coins" className="space-y-4">
          <Card className="border-border/60">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                    <Coins className="h-5 w-5 text-amber-500" />
                    Purchase Lonkind Coins ({currentRegion.flag} {currentRegion.currency})
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {currentRegion.payInMethodsLabel} • Coins are used strictly for gifting, VIP unlocks, VIP Clubs, and Creator Marketplace.
                  </CardDescription>
                </div>
                {isEligibleFirstTimeBuyer && (
                  <Badge className="bg-amber-500 text-slate-950 font-bold gap-1 self-start">
                    <Sparkles className="h-3.5 w-3.5" />
                    +20% First-Time Bonus Eligible
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {currentRegion.payInGateways.length > 1 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Checkout Rail:</span>
                  {currentRegion.payInGateways.map((gw) => (
                    <Button
                      key={gw}
                      type="button"
                      size="sm"
                      variant={paymentGateway === gw ? 'default' : 'outline'}
                      className="h-7 text-xs capitalize"
                      onClick={() => setPaymentGateway(gw)}
                    >
                      {gw}
                    </Button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {COIN_PACKAGES.map((pkg) => {
                  const localPrice = Number((pkg.priceMult * currentRegion.coinRate).toFixed(2));
                  const bonusCoins = isEligibleFirstTimeBuyer ? Math.floor(pkg.coins * 0.2) : 0;
                  return (
                    <div
                      key={pkg.coins}
                      className="rounded-xl border border-border/70 bg-card p-4 flex flex-col justify-between gap-3 hover:border-amber-500/50 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-lg font-extrabold flex items-center gap-1.5">
                            <Coins className="h-4 w-4 text-amber-500" />
                            {pkg.coins.toLocaleString()}
                          </span>
                          <Badge variant="secondary" className="text-[10px]">
                            {pkg.bonus}
                          </Badge>
                        </div>
                        {bonusCoins > 0 && (
                          <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            +{bonusCoins.toLocaleString()} First-Purchase Bonus Coins
                          </p>
                        )}
                      </div>

                      <Button
                        type="button"
                        onClick={() => handlePurchase(pkg.coins)}
                        disabled={isPurchasing !== null}
                        className="w-full"
                      >
                        {isPurchasing === pkg.coins ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          `Pay ${formatCurrencyAmount(localPrice, currentRegion.currency)}`
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>

              {/* Custom Coin Amount */}
              <div className="rounded-xl border border-border/60 bg-muted/20 p-4 flex flex-col sm:flex-row gap-3 sm:items-end">
                <div className="space-y-1 flex-1">
                  <Label htmlFor="custom-coins" className="text-xs font-semibold">
                    Custom Coin Amount (min 100 Coins)
                  </Label>
                  <Input
                    id="custom-coins"
                    type="number"
                    min={100}
                    max={1000000}
                    placeholder="e.g. 1500"
                    value={customCoinAmount}
                    onChange={(e) => setCustomCoinAmount(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  disabled={
                    isPurchasing !== null ||
                    !customCoinAmount ||
                    Math.floor(Number(customCoinAmount)) < 100
                  }
                  onClick={() => handlePurchase(Math.floor(Number(customCoinAmount)))}
                >
                  {customCoinAmount && Number(customCoinAmount) >= 100
                    ? `Buy for ${formatCurrencyAmount(
                        Number((Math.floor(Number(customCoinAmount)) * currentRegion.coinRate).toFixed(2)),
                        currentRegion.currency
                      )}`
                    : 'Buy Custom Coins'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: MONETIZATION ELIGIBILITY & USER PROTECTION */}
        <TabsContent value="eligibility">
          <MonetizationEligibilityPanel />
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <PhoneVerificationDialog
        open={isPhoneDialogOpen}
        onOpenChange={setIsPhoneDialogOpen}
        onVerified={(phone) => {
          setLocalVerifiedPhone(phone);
          setIsPhoneDialogOpen(false);
        }}
      />

      <TransactionReceiptDialog
        open={Boolean(activeReceipt)}
        onOpenChange={(open) => {
          if (!open) setActiveReceipt(null);
        }}
        receipt={activeReceipt}
      />
    </div>
  );
}
