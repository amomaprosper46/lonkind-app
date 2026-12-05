'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  COIN_PACKAGES,
  MONETIZATION_REGIONS,
  formatCurrencyAmount,
  getRegionByCountry,
  type PaymentGatewayId,
} from '@/lib/monetization-regions';
import { auth, getAppCheckHeaders } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  CheckCircle2,
  Coins,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

interface InLiveCoinRechargeModalProps {
  isOpen: boolean;
  onClose: () => void;
  userCoins: number;
  requiredCoins?: number;
  hostUid: string;
  onCoinsCredited?: (addedCoins: number, bonusCoins?: number) => void;
}

export default function InLiveCoinRechargeModal({
  isOpen,
  onClose,
  userCoins,
  requiredCoins,
  hostUid,
  onCoinsCredited,
}: InLiveCoinRechargeModalProps) {
  const [selectedCountry, setSelectedCountry] = useState<string>('NG');
  const currentRegion = useMemo(() => getRegionByCountry(selectedCountry), [selectedCountry]);
  const [paymentGateway, setPaymentGateway] = useState<PaymentGatewayId>('flutterwave');
  const [purchasingCoins, setPurchasingCoins] = useState<number | null>(null);
  const [waitingForCheckout, setWaitingForCheckout] = useState(false);
  const [fallbackCheckoutUrl, setFallbackCheckoutUrl] = useState<string | null>(null);
  const [creditedBanner, setCreditedBanner] = useState<{ coins: number; bonus: number } | null>(null);

  const startingCoinsRef = useRef<number>(userCoins);
  const handledRefSet = useRef<Set<string>>(new Set());

  // Sync default gateway whenever country changes
  useEffect(() => {
    if (!currentRegion.payInGateways.includes(paymentGateway)) {
      setPaymentGateway(currentRegion.payInGateways[0] || 'flutterwave');
    }
  }, [currentRegion, paymentGateway]);

  // Reset transient states when modal opens
  useEffect(() => {
    if (isOpen) {
      startingCoinsRef.current = userCoins;
      setFallbackCheckoutUrl(null);
      setCreditedBanner(null);
      setWaitingForCheckout(false);
      setPurchasingCoins(null);
    }
  }, [isOpen]);

  // Detect live Firestore balance credit while viewer stays in the live stream!
  useEffect(() => {
    if (!isOpen || !waitingForCheckout) return;
    if (userCoins > startingCoinsRef.current) {
      const delta = userCoins - startingCoinsRef.current;
      startingCoinsRef.current = userCoins;
      setWaitingForCheckout(false);
      setFallbackCheckoutUrl(null);
      setCreditedBanner({ coins: delta, bonus: 0 });
      onCoinsCredited?.(delta, 0);
      toast({
        title: 'Coins Added!',
        description: `+${delta.toLocaleString()} Lonkind Coins added to your balance. You are still live!`,
      });
      const t = window.setTimeout(() => onClose(), 1200);
      return () => window.clearTimeout(t);
    }
  }, [isOpen, waitingForCheckout, userCoins, onClose, onCoinsCredited]);

  // Listen for popup callback `postMessage` and `localStorage` signal
  useEffect(() => {
    if (!isOpen) return;

    const handlePurchaseEvent = (payload: any) => {
      if (!payload || payload.type !== 'LONKIND_COIN_PURCHASE_RESULT') return;
      const refKey = String(payload.reference || payload.timestamp || '');
      if (refKey && handledRefSet.current.has(refKey)) return;
      if (refKey) handledRefSet.current.add(refKey);

      setWaitingForCheckout(false);
      setPurchasingCoins(null);
      setFallbackCheckoutUrl(null);

      if (payload.status === 'success') {
        const added = Number(payload.coins || 0);
        const bonus = Number(payload.bonus || 0);
        startingCoinsRef.current = Math.max(startingCoinsRef.current, userCoins + added);
        setCreditedBanner({ coins: added, bonus });
        onCoinsCredited?.(added, bonus);
        toast({
          title: 'Payment Confirmed!',
          description:
            added > 0
              ? `+${added.toLocaleString()} Lonkind Coins added to your balance without leaving the live!`
              : 'Your coin balance has been updated without leaving the live!',
        });
        window.setTimeout(() => onClose(), 1200);
      } else {
        toast({
          variant: 'destructive',
          title: 'Payment Not Completed',
          description: 'No coins were charged. You are still watching the live stream.',
        });
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      handlePurchaseEvent(event.data);
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== 'lonkind_coin_purchase_event' || !event.newValue) return;
      try {
        handlePurchaseEvent(JSON.parse(event.newValue));
      } catch {}
    };

    window.addEventListener('message', onMessage);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('storage', onStorage);
    };
  }, [isOpen, userCoins, onClose, onCoinsCredited]);

  if (!isOpen) return null;

  const recommendedCoins =
    requiredCoins && requiredCoins > userCoins
      ? COIN_PACKAGES.find((p) => userCoins + p.coins >= requiredCoins)?.coins ??
        COIN_PACKAGES[COIN_PACKAGES.length - 1].coins
      : null;

  const handleBuyPackage = async (coinAmount: number, priceMult: number) => {
    setPurchasingCoins(coinAmount);
    setFallbackCheckoutUrl(null);
    startingCoinsRef.current = userCoins;

    // Open blank popup synchronously inside the user gesture so browsers never block it
    const popup =
      typeof window !== 'undefined'
        ? window.open(
            'about:blank',
            'lonkind_live_coin_checkout',
            'width=520,height=740,scrollbars=yes,resizable=yes'
          )
        : null;

    if (popup) {
      try {
        popup.document.title = 'Lonkind Secure Checkout...';
        popup.document.body.innerHTML =
          '<div style="background:#020617;color:#f8fafc;height:100vh;display:flex;align-items:center;justify-content:center;font-family:sans-serif;font-weight:700;">Connecting to secure payment checkout...</div>';
      } catch {}
    }

    try {
      const token = await auth?.currentUser?.getIdToken().catch(() => '');
      if (!token) {
        if (popup && !popup.closed) popup.close();
        toast({
          variant: 'destructive',
          title: 'Sign In Required',
          description: 'Please sign in to purchase Lonkind Coins.',
        });
        setPurchasingCoins(null);
        return;
      }

      const appCheckHeaders = await getAppCheckHeaders().catch(() => ({}));
      const priceLocal = Number((priceMult * currentRegion.coinRate).toFixed(2));
      const cleanHostId = String(hostUid || '').replace(/^live_/, '');
      const returnPath = cleanHostId ? `/live/${cleanHostId}` : '/';

      const payload = {
        email: auth?.currentUser?.email || 'member@lonkind.com',
        amount: priceLocal,
        coins: coinAmount,
        coinsToCredit: coinAmount,
        currency: currentRegion.currency,
        returnMode: 'popup',
        returnPath,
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
          ...appCheckHeaders,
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
            ...appCheckHeaders,
          },
          body: JSON.stringify(payload),
        });
        const fbData = await fbRes.json().catch(() => ({}));
        if (fbRes.ok && fbData.authorizationUrl) {
          res = fbRes;
          data = fbData;
        }
      }

      if (!res.ok || !data.authorizationUrl) {
        if (popup && !popup.closed) popup.close();
        throw new Error(data.error || 'Could not initialize payment checkout.');
      }

      setWaitingForCheckout(true);

      if (popup && !popup.closed) {
        popup.location.href = data.authorizationUrl;
        popup.focus();
      } else {
        // Popup was blocked (e.g. strict mobile WebView): let user tap a new-tab link
        // so the Live Stream tab NEVER navigates away or drops their view!
        setFallbackCheckoutUrl(data.authorizationUrl);
      }
    } catch (err: any) {
      if (popup && !popup.closed) popup.close();
      toast({
        variant: 'destructive',
        title: 'Checkout Error',
        description: err?.message || 'Unable to start coin checkout right now.',
      });
    } finally {
      setPurchasingCoins(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-slate-950 border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl max-h-[90vh] flex flex-col animate-in slide-in-from-bottom-5 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-2xl bg-gradient-to-tr from-amber-500 to-indigo-600 flex items-center justify-center shadow">
              <Coins className="h-5 w-5 text-white" />
            </div>
            <div>
              <h3 className="font-extrabold text-white text-base">Quick Coin Recharge</h3>
              <p className="text-[11px] text-emerald-300 font-medium">
                Stay right on this live stream — balance updates instantly
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Live Balance & Success Banner */}
        <div className="flex items-center justify-between bg-white/5 border border-white/10 rounded-2xl px-3.5 py-2.5 mb-3 shrink-0">
          <span className="text-xs text-slate-300 font-medium">Current Balance</span>
          <span className="text-sm font-black text-amber-300 flex items-center gap-1.5">
            <Coins className="h-4 w-4" />
            {userCoins.toLocaleString()} Coins
          </span>
        </div>

        {creditedBanner && (
          <div className="mb-3 p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center gap-2.5 text-emerald-200 text-xs font-bold shrink-0">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            <span>
              +{creditedBanner.coins.toLocaleString()} Coins added! Returning to live stream...
            </span>
          </div>
        )}

        {waitingForCheckout && !creditedBanner && (
          <div className="mb-3 p-3 rounded-2xl bg-indigo-500/15 border border-indigo-400/40 space-y-2 shrink-0">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-200">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400 shrink-0" />
              <span>Waiting for payment confirmation... Your live stream stays active.</span>
            </div>
            {fallbackCheckoutUrl && (
              <a
                href={fallbackCheckoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-black transition-colors"
              >
                <span>Open Secure Payment Window</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        )}

        {/* Country / Currency & Gateway Picker */}
        <div className="grid grid-cols-2 gap-2 mb-3 shrink-0">
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Country / Currency
            </label>
            <select
              value={selectedCountry}
              onChange={(e) => setSelectedCountry(e.target.value)}
              className="w-full h-9 rounded-xl bg-slate-900 border border-white/15 px-2.5 text-xs font-bold text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              {MONETIZATION_REGIONS.map((reg) => (
                <option key={reg.country} value={reg.country}>
                  {reg.flag} {reg.name} ({reg.currency})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Payment Method
            </label>
            <div className="flex gap-1.5 h-9">
              {currentRegion.payInGateways.map((gw) => (
                <button
                  key={gw}
                  type="button"
                  onClick={() => setPaymentGateway(gw)}
                  className={`flex-1 rounded-xl text-[11px] font-extrabold capitalize border transition-all ${
                    paymentGateway === gw
                      ? 'bg-indigo-600 border-indigo-400 text-white shadow'
                      : 'bg-slate-900 border-white/15 text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {gw === 'flutterwave' ? 'Flutterwave' : 'Paystack'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Verified Coin Packages Grid */}
        <div className="overflow-y-auto space-y-2 pr-1">
          {COIN_PACKAGES.map((pkg) => {
            const localPrice = Number((pkg.priceMult * currentRegion.coinRate).toFixed(2));
            const isRecommended = recommendedCoins === pkg.coins;
            const isBusy = purchasingCoins === pkg.coins;

            return (
              <button
                key={pkg.coins}
                type="button"
                disabled={purchasingCoins !== null}
                onClick={() => handleBuyPackage(pkg.coins, pkg.priceMult)}
                className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-all ${
                  isRecommended
                    ? 'bg-gradient-to-r from-amber-500/20 via-rose-500/15 to-indigo-500/20 border-amber-400/70 shadow-lg'
                    : 'bg-white/5 hover:bg-white/10 border-white/10'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 font-black text-sm">
                    L
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-black text-white">
                        {pkg.coins.toLocaleString()} Coins
                      </span>
                      {isRecommended && (
                        <Badge className="bg-amber-400 text-black text-[9px] font-black px-1.5 py-0">
                          Recommended
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-amber-300/90 font-semibold flex items-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      {pkg.bonus}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold min-w-[84px] text-center">
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mx-auto" />
                    ) : (
                      formatCurrencyAmount(localPrice, currentRegion.currency)
                    )}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Security Footer */}
        <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between text-[10px] text-slate-400 shrink-0">
          <span className="flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            {currentRegion.payInMethodsLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
