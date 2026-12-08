'use client';

import React, { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, getAppCheckHeaders } from '@/lib/firebase';
import {
  Store,
  Pin,
  PinOff,
  Loader2,
  X,
  Coins,
  MapPin,
  Sparkles,
  Trophy,
  Eye,
  Heart,
  Gift,
  Gem,
  Share2,
  Clock,
  Check,
  ShoppingBag,
  Copy,
  Send,
  MessageCircle,
  Plus,
  ChevronLeft,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { buildCanonicalShareUrl } from '@/lib/share-url';

export interface PinnedLiveProductData {
  id: string;
  title: string;
  listingType: 'physical' | 'digital';
  priceCoins?: number;
  fiatPrice?: number;
  currency?: string;
  imageUrl?: string;
  category?: string;
  location?: string;
  condition?: string;
  sellerUid: string;
  sellerHandle?: string;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: '₦',
  USD: '$',
  GBP: '£',
  EUR: '€',
  GHS: 'GH₵',
  KES: 'KSh',
  ZAR: 'R',
};

function formatProductPrice(item: PinnedLiveProductData): string {
  if (item.listingType === 'physical') {
    const code = (item.currency || 'NGN').toUpperCase();
    const sym = CURRENCY_SYMBOLS[code] || `${code} `;
    return `${sym}${Number(item.fiatPrice || 0).toLocaleString()}`;
  }
  return `${Number(item.priceCoins || 0).toLocaleString()} Coins`;
}

/**
 * In-Live Marketplace Modal — lets viewers inspect, unlock (digital), or message the seller (physical)
 * and browse the host's shop RIGHT INSIDE the live stream with ZERO page navigation or reload.
 */
function InLiveProductModal({
  product,
  isHost,
  userCoins,
  isGuest,
  onClose,
  onRequireAuth,
  onOpenRecharge,
  onBalanceUpdated,
}: {
  product: PinnedLiveProductData;
  isHost: boolean;
  userCoins: number;
  isGuest: boolean;
  onClose: () => void;
  onRequireAuth?: () => void;
  onOpenRecharge?: (requiredCoins?: number) => void;
  onBalanceUpdated?: (newCoins: number) => void;
}) {
  const [hostListings, setHostListings] = useState<any[]>([]);
  const [loadingShop, setLoadingShop] = useState(true);
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [viewMode, setViewMode] = useState<'detail' | 'catalog'>('detail');

  // Digital unlock state
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [unlockedDelivery, setUnlockedDelivery] = useState<{
    title: string;
    deliveryUrl?: string;
    deliveryInstructions?: string;
  } | null>(null);
  const [copiedDelivery, setCopiedDelivery] = useState(false);

  // Physical seller inquiry state
  const [inquiryText, setInquiryText] = useState('');
  const [isSendingInquiry, setIsSendingInquiry] = useState(false);
  const [inquirySent, setInquirySent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingShop(true);
    fetch(`/api/marketplace?creatorUid=${encodeURIComponent(product.sellerUid)}`, {
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        const active = (Array.isArray(data?.listings) ? data.listings : []).filter(
          (it: any) => it.status === 'active'
        );
        setHostListings(active);
        const match = active.find((it: any) => String(it.id) === String(product.id));
        if (match) setSelectedItem(match);
      })
      .catch(() => {
        if (!cancelled) setHostListings([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingShop(false);
      });
    return () => {
      cancelled = true;
    };
  }, [product.id, product.sellerUid]);

  const activeData: PinnedLiveProductData & {
    description?: string;
    images?: string[];
    creatorName?: string;
    salesCount?: number;
  } = selectedItem
    ? {
        id: String(selectedItem.id),
        title: String(selectedItem.title || product.title),
        listingType: selectedItem.listingType === 'physical' ? 'physical' : 'digital',
        priceCoins: Number(selectedItem.priceCoins || 0),
        fiatPrice: Number(selectedItem.fiatPrice || 0),
        currency: String(selectedItem.fiatCurrency || selectedItem.currency || product.currency || 'NGN'),
        imageUrl:
          (Array.isArray(selectedItem.images) && selectedItem.images[0]) ||
          selectedItem.coverImageUrl ||
          product.imageUrl ||
          '',
        images: Array.isArray(selectedItem.images) && selectedItem.images.length > 0
          ? selectedItem.images
          : selectedItem.coverImageUrl
            ? [selectedItem.coverImageUrl]
            : product.imageUrl
              ? [product.imageUrl]
              : [],
        category: String(selectedItem.category || product.category || ''),
        location: String(selectedItem.location || product.location || ''),
        condition: String(selectedItem.condition || product.condition || ''),
        sellerUid: String(selectedItem.creatorUid || product.sellerUid),
        sellerHandle: String(selectedItem.creatorHandle || product.sellerHandle || ''),
        description: String(selectedItem.description || ''),
        creatorName: String(selectedItem.creatorName || ''),
        salesCount: Number(selectedItem.salesCount || 0),
      }
    : {
        ...product,
        images: product.imageUrl ? [product.imageUrl] : [],
      };

  const photos = activeData.images && activeData.images.length > 0 ? activeData.images : [];
  const currentPhoto = photos[activePhotoIdx] || activeData.imageUrl || '';
  const isOwnListing = isHost || auth.currentUser?.uid === activeData.sellerUid;

  const handleSelectCatalogItem = (item: any) => {
    setSelectedItem(item);
    setActivePhotoIdx(0);
    setUnlockedDelivery(null);
    setInquirySent(false);
    setInquiryText('');
    setViewMode('detail');
  };

  const handlePurchaseDigital = async () => {
    if (isGuest || !auth.currentUser) {
      onRequireAuth?.();
      return;
    }
    const price = Number(activeData.priceCoins || 0);
    if (price > 0 && userCoins < price) {
      onOpenRecharge?.(price);
      return;
    }

    setIsPurchasing(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          action: 'purchase',
          listingId: activeData.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 402 || data?.code === 'INSUFFICIENT_COINS') {
        toast({
          variant: 'destructive',
          title: 'More Coins Needed',
          description: data?.error || 'Top up Coins without leaving this live stream.',
        });
        onOpenRecharge?.(price);
        return;
      }
      if (!res.ok) {
        toast({
          variant: 'destructive',
          title: 'Purchase Failed',
          description: data?.error || 'Could not complete purchase right now.',
        });
        return;
      }

      if (typeof data.remainingCoins === 'number') {
        onBalanceUpdated?.(data.remainingCoins);
      }
      setUnlockedDelivery({
        title: data?.delivery?.title || activeData.title,
        deliveryUrl: data?.delivery?.deliveryUrl || '',
        deliveryInstructions: data?.delivery?.deliveryInstructions || '',
      });
      toast({
        title: '🎉 Unlocked Inside Live!',
        description: `You unlocked "${activeData.title}" without leaving the stream.`,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Connection Error',
        description: 'Could not reach Marketplace right now. Please try again.',
      });
    } finally {
      setIsPurchasing(false);
    }
  };

  const handleSendInquiry = async () => {
    if (isGuest || !auth.currentUser) {
      onRequireAuth?.();
      return;
    }
    setIsSendingInquiry(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          action: 'contact_seller',
          listingId: activeData.id,
          message: inquiryText.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          variant: 'destructive',
          title: 'Could Not Send Message',
          description: data?.error || 'Please try again.',
        });
        return;
      }
      setInquirySent(true);
      setInquiryText('');
      toast({
        title: '💬 Inquiry Sent!',
        description: 'Your message was delivered to the seller while you stay in this live.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Connection Error',
        description: 'Could not send message right now.',
      });
    } finally {
      setIsSendingInquiry(false);
    }
  };

  const handleCopyDelivery = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDelivery(true);
      toast({ title: 'Copied!', description: 'Delivery link copied to your clipboard.' });
      setTimeout(() => setCopiedDelivery(false), 2000);
    } catch {
      toast({ title: 'Delivery Link', description: text });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-slate-950 border border-emerald-500/35 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 shadow-2xl max-h-[85vh] flex flex-col text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            {viewMode === 'catalog' ? (
              <button
                type="button"
                onClick={() => setViewMode('detail')}
                className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
                aria-label="Back to item"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            ) : (
              <div className="h-8 w-8 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                <ShoppingBag className="h-4 w-4 text-emerald-400" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-black text-white truncate">
                {viewMode === 'catalog' ? "Host's Live Shop" : 'In-Live Marketplace'}
              </p>
              <p className="text-[10px] text-emerald-300 flex items-center gap-1 truncate">
                <ShieldCheck className="h-3 w-3 shrink-0" />
                Live video keeps playing — no reload
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hostListings.length > 1 && viewMode === 'detail' && (
              <button
                type="button"
                onClick={() => setViewMode('catalog')}
                className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-emerald-300 border border-emerald-400/30"
              >
                All ({hostListings.length})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close marketplace overlay"
              className="h-8 w-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto py-3 space-y-3.5">
          {viewMode === 'catalog' ? (
            <div className="space-y-2.5">
              {hostListings.map((item) => {
                const thumb =
                  (Array.isArray(item.images) && item.images[0]) || item.coverImageUrl || '';
                const label = formatProductPrice({
                  id: item.id,
                  title: item.title,
                  listingType: item.listingType === 'physical' ? 'physical' : 'digital',
                  priceCoins: item.priceCoins,
                  fiatPrice: item.fiatPrice,
                  currency: item.fiatCurrency || item.currency,
                  sellerUid: product.sellerUid,
                });
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectCatalogItem(item)}
                    className="w-full text-left flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-emerald-400/40 transition-colors"
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={item.title}
                        className="h-14 w-14 rounded-xl object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="h-14 w-14 rounded-xl bg-emerald-500/15 flex items-center justify-center shrink-0">
                        <Store className="h-5 w-5 text-emerald-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-white truncate">{item.title}</p>
                      <p className="text-xs font-black text-emerald-400">{label}</p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {item.listingType === 'physical'
                          ? item.location || 'Community Market'
                          : 'Instant Digital Unlock'}
                      </p>
                    </div>
                    <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-400/30 text-[10px] shrink-0">
                      Open
                    </Badge>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              {/* Product Image / Gallery */}
              {currentPhoto ? (
                <div className="space-y-2">
                  <div className="relative rounded-2xl overflow-hidden bg-slate-900 border border-white/10 aspect-[16/10]">
                    <img
                      src={currentPhoto}
                      alt={activeData.title}
                      className="w-full h-full object-cover"
                    />
                    <Badge className="absolute top-2.5 left-2.5 bg-slate-950/85 text-emerald-300 border border-emerald-400/40 text-[10px] font-black">
                      {activeData.listingType === 'physical' ? 'Physical Item' : 'Digital Unlock'}
                    </Badge>
                  </div>
                  {photos.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {photos.map((url, idx) => (
                        <button
                          key={`${url}-${idx}`}
                          type="button"
                          onClick={() => setActivePhotoIdx(idx)}
                          className={`h-11 w-11 rounded-lg overflow-hidden border shrink-0 ${
                            idx === activePhotoIdx
                              ? 'border-emerald-400 ring-2 ring-emerald-400/40'
                              : 'border-white/15 opacity-70'
                          }`}
                        >
                          <img src={url} alt="" className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/25 py-7 flex flex-col items-center justify-center gap-2">
                  <Store className="h-9 w-9 text-emerald-400" />
                  <span className="text-[11px] font-bold text-emerald-300">
                    {activeData.listingType === 'physical' ? 'Community Market Item' : 'Digital Product'}
                  </span>
                </div>
              )}

              {/* Title, Price & Metadata */}
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-black text-white leading-snug">{activeData.title}</h3>
                  <span className="text-sm font-black text-emerald-400 shrink-0 flex items-center gap-1">
                    {activeData.listingType === 'digital' && (
                      <Coins className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    {formatProductPrice(activeData)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                  {activeData.sellerHandle && (
                    <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10">
                      @{activeData.sellerHandle}
                    </span>
                  )}
                  {activeData.category && (
                    <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10">
                      {activeData.category}
                    </span>
                  )}
                  {activeData.condition && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                      {activeData.condition}
                    </span>
                  )}
                  {activeData.location && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/5 border border-white/10">
                      <MapPin className="h-3 w-3 text-emerald-400" />
                      {activeData.location}
                    </span>
                  )}
                </div>

                {loadingShop ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 pt-1">
                    <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
                    Loading full item details...
                  </div>
                ) : activeData.description ? (
                  <p className="text-xs text-slate-300 leading-relaxed bg-white/[0.03] border border-white/10 rounded-xl p-3">
                    {activeData.description}
                  </p>
                ) : null}
              </div>

              {/* Action Section */}
              {isOwnListing ? (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-3 text-xs text-emerald-200">
                  This is your live pinned item. Viewers can unlock or message you directly here without leaving your broadcast!
                </div>
              ) : activeData.listingType === 'digital' ? (
                unlockedDelivery ? (
                  <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-3.5 space-y-2.5">
                    <div className="flex items-center gap-2 text-emerald-300 font-black text-xs">
                      <Unlock className="h-4 w-4" />
                      Unlocked! Saved to Your Marketplace Purchases
                    </div>
                    {unlockedDelivery.deliveryInstructions && (
                      <p className="text-xs text-slate-200 whitespace-pre-wrap">
                        {unlockedDelivery.deliveryInstructions}
                      </p>
                    )}
                    {unlockedDelivery.deliveryUrl && (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 text-[11px] font-mono text-emerald-200 bg-black/40 border border-white/10 rounded-lg px-2.5 py-2 truncate">
                          {unlockedDelivery.deliveryUrl}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleCopyDelivery(unlockedDelivery.deliveryUrl!)}
                          className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs gap-1 shrink-0"
                        >
                          {copiedDelivery ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedDelivery ? 'Copied' : 'Copy'}
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                      <span>Your Coin Balance</span>
                      <span className="font-bold text-amber-300">
                        {Number(userCoins || 0).toLocaleString()} Coins
                      </span>
                    </div>
                    <Button
                      type="button"
                      disabled={isPurchasing}
                      onClick={handlePurchaseDigital}
                      className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs gap-2 shadow-lg"
                    >
                      {isPurchasing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Coins className="h-4 w-4" />
                      )}
                      {isGuest
                        ? 'Sign in to Unlock'
                        : userCoins < Number(activeData.priceCoins || 0)
                          ? `Top Up & Unlock (${Number(activeData.priceCoins || 0).toLocaleString()} Coins)`
                          : `Unlock Now — ${Number(activeData.priceCoins || 0).toLocaleString()} Coins`}
                    </Button>
                  </div>
                )
              ) : inquirySent ? (
                <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-3.5 space-y-1.5">
                  <p className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
                    <Check className="h-4 w-4" />
                    Message Sent to Seller!
                  </p>
                  <p className="text-[11px] text-slate-300">
                    Your inquiry is in your Lonkind Messages. You can continue watching this live stream uninterrupted.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label className="block text-[11px] font-bold text-slate-300">
                    Message Seller Directly (Stay in Live)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={280}
                    value={inquiryText}
                    onChange={(e) => setInquiryText(e.target.value)}
                    placeholder={`Hi! I'm watching your live — is "${activeData.title}" still available?`}
                    className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400/60 resize-none"
                  />
                  <Button
                    type="button"
                    disabled={isSendingInquiry}
                    onClick={handleSendInquiry}
                    className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs gap-2 shadow-lg"
                  >
                    {isSendingInquiry ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {isGuest ? 'Sign in to Message Seller' : 'Send Inquiry to Seller'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Floating Live Shopping Card shown to all viewers & host whenever the host pins
 * one of their Lonkind Marketplace listings onto the live broadcast.
 * Opens an in-live modal instead of navigating away so the stream never reloads.
 */
export function LivePinnedProductCard({
  streamId,
  isHost,
  userCoins = 0,
  isGuest = false,
  onOpenHostShopDrawer,
  onRequireAuth,
  onOpenRecharge,
  onBalanceUpdated,
}: {
  streamId: string;
  isHost: boolean;
  userCoins?: number;
  isGuest?: boolean;
  onOpenHostShopDrawer?: () => void;
  onRequireAuth?: () => void;
  onOpenRecharge?: (requiredCoins?: number) => void;
  onBalanceUpdated?: (newCoins: number) => void;
}) {
  const [pinnedProduct, setPinnedProduct] = useState<PinnedLiveProductData | null>(null);
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [unpinning, setUnpinning] = useState(false);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);

  useEffect(() => {
    if (!streamId) return;
    const unsub = onSnapshot(
      doc(db, 'streams', streamId),
      (snap) => {
        if (!snap.exists()) {
          setPinnedProduct(null);
          return;
        }
        const raw = snap.data()?.pinnedProduct;
        if (raw && typeof raw === 'object' && raw.id && raw.title) {
          setPinnedProduct(raw as PinnedLiveProductData);
        } else {
          setPinnedProduct(null);
        }
      },
      () => {}
    );
    return () => unsub();
  }, [streamId]);

  if (!pinnedProduct) return null;
  if (!isHost && dismissedId === pinnedProduct.id) return null;

  const handleUnpin = async () => {
    setUnpinning(true);
    try {
      await setDoc(
        doc(db, 'streams', streamId),
        { pinnedProduct: null, updatedAt: serverTimestamp() },
        { merge: true }
      );
      toast({ title: 'Shop Item Unpinned', description: 'Removed the pinned product from your live stage.' });
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not unpin item right now.' });
    } finally {
      setUnpinning(false);
    }
  };

  return (
    <>
      <div className="absolute top-[118px] left-3 sm:left-4 z-30 w-[calc(100%-24px)] max-w-[295px] rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-emerald-400/40 p-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.6)] pointer-events-auto">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 gap-1">
            <ShoppingBag className="h-2.5 w-2.5" />
            Live Shop
          </Badge>
          <div className="flex items-center gap-1">
            {isHost ? (
              <>
                {onOpenHostShopDrawer && (
                  <button
                    type="button"
                    onClick={onOpenHostShopDrawer}
                    className="text-[10px] font-bold text-emerald-300 hover:text-emerald-200 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10"
                  >
                    Change
                  </button>
                )}
                <button
                  type="button"
                  disabled={unpinning}
                  onClick={handleUnpin}
                  title="Unpin from Live"
                  className="text-slate-400 hover:text-rose-400 p-0.5 rounded hover:bg-white/10"
                >
                  <PinOff className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setDismissedId(pinnedProduct.id)}
                title="Minimize"
                className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {pinnedProduct.imageUrl ? (
            <img
              src={pinnedProduct.imageUrl}
              alt={pinnedProduct.title}
              className="h-14 w-14 rounded-xl object-cover border border-white/15 shrink-0 bg-slate-900"
            />
          ) : (
            <div className="h-14 w-14 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Store className="h-6 w-6 text-emerald-400" />
            </div>
          )}

          <div
            className="min-w-0 flex-1 space-y-0.5 cursor-pointer"
            onClick={() => setIsProductModalOpen(true)}
          >
            <p className="text-xs font-extrabold text-white line-clamp-1">{pinnedProduct.title}</p>
            <p className="text-xs font-black text-emerald-400 flex items-center gap-1">
              {pinnedProduct.listingType === 'digital' && <Coins className="h-3 w-3 text-amber-400" />}
              {formatProductPrice(pinnedProduct)}
            </p>
            <p className="text-[10px] text-slate-300 truncate flex items-center gap-1">
              {pinnedProduct.listingType === 'physical' && pinnedProduct.location ? (
                <>
                  <MapPin className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                  {pinnedProduct.location}
                </>
              ) : pinnedProduct.listingType === 'digital' ? (
                'Instant Digital Unlock'
              ) : (
                pinnedProduct.category || 'Community Listing'
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsProductModalOpen(true)}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] shadow-md transition-transform active:scale-95"
          >
            {pinnedProduct.listingType === 'digital' ? 'Unlock' : 'View'}
            <ShoppingBag className="h-3 w-3" />
          </button>
        </div>
      </div>

      {isProductModalOpen && (
        <InLiveProductModal
          product={pinnedProduct}
          isHost={isHost}
          userCoins={userCoins}
          isGuest={isGuest}
          onClose={() => setIsProductModalOpen(false)}
          onRequireAuth={onRequireAuth}
          onOpenRecharge={onOpenRecharge}
          onBalanceUpdated={onBalanceUpdated}
        />
      )}
    </>
  );
}

/**
 * Host Drawer to pick, quick-create, and pin any of their Lonkind Marketplace items
 * (physical or digital) onto the live stream screen — 100% in-live with ZERO navigation/reload.
 */
export function HostPinShopDrawer({
  isOpen,
  onClose,
  streamId,
  hostUid,
  hostHandle,
}: {
  isOpen: boolean;
  onClose: () => void;
  streamId: string;
  hostUid: string;
  hostHandle?: string;
}) {
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [showQuickCreate, setShowQuickCreate] = useState(false);

  // Quick inline listing form so hosts never have to leave live to add an item
  const [qType, setQType] = useState<'physical' | 'digital'>('physical');
  const [qTitle, setQTitle] = useState('');
  const [qDescription, setQDescription] = useState('');
  const [qPrice, setQPrice] = useState('');
  const [qCurrency, setQCurrency] = useState('NGN');
  const [qLocation, setQLocation] = useState('');
  const [qDeliveryInfo, setQDeliveryInfo] = useState('');
  const [creatingAndPinning, setCreatingAndPinning] = useState(false);

  const loadHostListings = () => {
    if (!hostUid) return;
    setLoading(true);
    fetch(`/api/marketplace?creatorUid=${encodeURIComponent(hostUid)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const items = Array.isArray(data?.listings) ? data.listings : [];
        setListings(items.filter((it: any) => it.status === 'active'));
      })
      .catch(() => {
        setListings([]);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    if (!isOpen || !hostUid) return;
    setShowQuickCreate(false);
    loadHostListings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, hostUid]);

  if (!isOpen) return null;

  const handlePinItem = async (item: any) => {
    setPinningId(item.id);
    try {
      const payload: PinnedLiveProductData = {
        id: String(item.id),
        title: String(item.title || 'Lonkind Item').slice(0, 120),
        listingType: item.listingType === 'physical' ? 'physical' : 'digital',
        priceCoins: Number(item.priceCoins || 0),
        fiatPrice: Number(item.fiatPrice || 0),
        currency: String(item.fiatCurrency || item.currency || 'NGN'),
        imageUrl:
          (Array.isArray(item.images) && item.images[0]) ||
          item.coverImageUrl ||
          '',
        category: String(item.category || ''),
        location: String(item.location || ''),
        condition: String(item.condition || ''),
        sellerUid: hostUid,
        sellerHandle: hostHandle || item.creatorHandle || '',
      };

      await setDoc(
        doc(db, 'streams', streamId),
        { pinnedProduct: payload, updatedAt: serverTimestamp() },
        { merge: true }
      );
      toast({
        title: '🛍️ Pinned to Live Stage!',
        description: `Viewers can now open "${payload.title}" right inside your live stream.`,
      });
      onClose();
    } catch {
      toast({
        variant: 'destructive',
        title: 'Pin Failed',
        description: 'Could not pin this listing right now.',
      });
    } finally {
      setPinningId(null);
    }
  };

  const handleQuickCreateAndPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    const numericPrice = Number(qPrice);
    if (!qTitle.trim() || qTitle.trim().length < 3) {
      toast({ variant: 'destructive', title: 'Title too short', description: 'Enter at least 3 characters.' });
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      toast({ variant: 'destructive', title: 'Invalid price', description: 'Enter a valid price greater than 0.' });
      return;
    }
    if (qType === 'physical' && qLocation.trim().length < 2) {
      toast({ variant: 'destructive', title: 'Location required', description: 'Enter your city (e.g. Lagos, Nigeria).' });
      return;
    }

    setCreatingAndPinning(true);
    try {
      const token = await auth.currentUser.getIdToken();
      const appCheckHeaders = await getAppCheckHeaders();
      const payloadBody =
        qType === 'physical'
          ? {
              action: 'create_listing',
              listingType: 'physical',
              title: qTitle.trim(),
              description: qDescription.trim() || qTitle.trim(),
              category: 'Other',
              condition: 'New',
              fiatCurrency: qCurrency,
              fiatPrice: numericPrice,
              location: qLocation.trim(),
            }
          : {
              action: 'create_listing',
              listingType: 'digital',
              title: qTitle.trim(),
              description: qDescription.trim() || qTitle.trim(),
              category: 'Digital Downloads',
              priceCoins: Math.max(10, Math.round(numericPrice)),
              deliveryInstructions: qDeliveryInfo.trim() || 'Thank you for unlocking on Lonkind Live!',
            };

      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify(payloadBody),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          variant: 'destructive',
          title: 'Could Not Create Item',
          description: data?.error || 'Check your inputs and try again.',
        });
        return;
      }

      const newId = String(data.listingId || data.id || '');
      if (newId) {
        await handlePinItem({
          id: newId,
          title: qTitle.trim(),
          listingType: qType,
          priceCoins: qType === 'digital' ? Math.max(10, Math.round(numericPrice)) : 0,
          fiatPrice: qType === 'physical' ? numericPrice : 0,
          fiatCurrency: qCurrency,
          location: qLocation.trim(),
          category: qType === 'physical' ? 'Other' : 'Digital Downloads',
          condition: qType === 'physical' ? 'New' : '',
        });
      } else {
        setShowQuickCreate(false);
        loadHostListings();
      }
      setQTitle('');
      setQDescription('');
      setQPrice('');
      setQLocation('');
      setQDeliveryInfo('');
    } catch {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not create listing right now.' });
    } finally {
      setCreatingAndPinning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-950 border border-emerald-500/30 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl max-h-[84vh] flex flex-col">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
              <Store className="h-4 w-4 text-emerald-400" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Live Shopping — Pin Item</h3>
              <p className="text-[11px] text-slate-400">
                Stays 100% inside your live stream
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowQuickCreate((v) => !v)}
              className="h-8 px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-300 text-[11px] font-bold flex items-center gap-1"
            >
              {showQuickCreate ? (
                <>
                  <ChevronLeft className="h-3.5 w-3.5" /> My Shop
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" /> Quick Add
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
          {showQuickCreate ? (
            <form onSubmit={handleQuickCreateAndPin} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setQType('physical')}
                  className={`py-2 rounded-xl text-xs font-black border transition-colors ${
                    qType === 'physical'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  Physical Item
                </button>
                <button
                  type="button"
                  onClick={() => setQType('digital')}
                  className={`py-2 rounded-xl text-xs font-black border transition-colors ${
                    qType === 'digital'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  Digital (Coins)
                </button>
              </div>

              <Input
                value={qTitle}
                onChange={(e) => setQTitle(e.target.value)}
                placeholder="Item name (e.g. Lagos Streetwear Hoodie)"
                className="bg-white/5 border-white/15 text-white text-xs h-10 rounded-xl"
                required
              />

              <div className="flex gap-2">
                {qType === 'physical' && (
                  <select
                    value={qCurrency}
                    onChange={(e) => setQCurrency(e.target.value)}
                    className="h-10 rounded-xl bg-slate-900 border border-white/15 px-2.5 text-xs text-white font-bold"
                  >
                    <option value="NGN">NGN (₦)</option>
                    <option value="USD">USD ($)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="GHS">GHS</option>
                    <option value="KES">KES</option>
                  </select>
                )}
                <Input
                  type="number"
                  min={qType === 'digital' ? 10 : 1}
                  value={qPrice}
                  onChange={(e) => setQPrice(e.target.value)}
                  placeholder={qType === 'digital' ? 'Price in Coins (min 10)' : 'Price (e.g. 15000)'}
                  className="flex-1 bg-white/5 border-white/15 text-white text-xs h-10 rounded-xl"
                  required
                />
              </div>

              {qType === 'physical' ? (
                <Input
                  value={qLocation}
                  onChange={(e) => setQLocation(e.target.value)}
                  placeholder="City / Location (e.g. Lagos, Nigeria)"
                  className="bg-white/5 border-white/15 text-white text-xs h-10 rounded-xl"
                  required
                />
              ) : (
                <Input
                  value={qDeliveryInfo}
                  onChange={(e) => setQDeliveryInfo(e.target.value)}
                  placeholder="Delivery note or download link for buyers"
                  className="bg-white/5 border-white/15 text-white text-xs h-10 rounded-xl"
                />
              )}

              <Input
                value={qDescription}
                onChange={(e) => setQDescription(e.target.value)}
                placeholder="Short description (optional)"
                className="bg-white/5 border-white/15 text-white text-xs h-10 rounded-xl"
              />

              <Button
                type="submit"
                disabled={creatingAndPinning}
                className="w-full h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs gap-1.5"
              >
                {creatingAndPinning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Pin className="h-4 w-4" />
                )}
                Create & Pin to Live Stage
              </Button>
            </form>
          ) : loading ? (
            <div className="flex items-center justify-center py-10 gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              Loading your Marketplace shop...
            </div>
          ) : listings.length === 0 ? (
            <div className="text-center py-8 px-4 space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 mx-auto flex items-center justify-center">
                <ShoppingBag className="h-6 w-6 text-emerald-400" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">No active shop items yet</p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Add a physical or digital item right here without leaving your live broadcast!
                </p>
              </div>
              <Button
                type="button"
                onClick={() => setShowQuickCreate(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Quick Add & Pin Item
              </Button>
            </div>
          ) : (
            listings.map((item) => {
              const thumb =
                (Array.isArray(item.images) && item.images[0]) || item.coverImageUrl || '';
              const priceLabel = formatProductPrice({
                id: item.id,
                title: item.title,
                listingType: item.listingType === 'physical' ? 'physical' : 'digital',
                priceCoins: item.priceCoins,
                fiatPrice: item.fiatPrice,
                currency: item.fiatCurrency || item.currency,
                sellerUid: hostUid,
              });
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] border border-white/10 hover:border-emerald-400/40 transition-colors"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={item.title}
                      className="h-12 w-12 rounded-xl object-cover shrink-0 border border-white/10"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-xl bg-emerald-500/15 flex items-center justify-center shrink-0">
                      <Store className="h-5 w-5 text-emerald-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate">{item.title}</p>
                    <p className="text-[11px] font-black text-emerald-400">{priceLabel}</p>
                    <p className="text-[10px] text-slate-400 truncate">
                      {item.listingType === 'physical' ? 'Community Market' : 'Creator Digital Shop'}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    disabled={pinningId === item.id}
                    onClick={() => handlePinItem(item)}
                    className="h-8 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs gap-1 shrink-0"
                  >
                    {pinningId === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Pin className="h-3.5 w-3.5" />
                    )}
                    Pin
                  </Button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Mobile-Safe In-Live Share Sheet Modal.
 * Prevents mobile PWAs from killing the active broadcast or kicking viewers out
 * when sharing a live link to WhatsApp or other apps.
 */
export function InLiveShareModal({
  isOpen,
  onClose,
  shareUrl,
  shareTitle,
  onBeforeExternalShare,
}: {
  isOpen: boolean;
  onClose: () => void;
  shareUrl: string;
  shareTitle: string;
  onBeforeExternalShare?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const shareMessage = `${shareTitle} — Tap to watch live on Lonkind:\n${shareUrl}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareMessage);
      setCopied(true);
      toast({
        title: '🔗 Live Link Copied!',
        description: 'Paste it in WhatsApp, X, or Instagram — your live stream stays right here!',
      });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast({ title: 'Share Link', description: shareUrl });
    }
  };

  const handleWhatsAppShare = () => {
    onBeforeExternalShare?.();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(shareMessage).catch(() => {});
    }
    const waUrl = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    toast({
      title: 'WhatsApp Opened — Live Stays Active',
      description: 'Send your invite in WhatsApp, then switch back to Lonkind.',
    });
    onClose();
  };

  const handleNativeShare = async () => {
    onBeforeExternalShare?.();
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: `${shareTitle} — Tap to watch live!`,
          url: shareUrl,
        });
        onClose();
        return;
      } catch {
        // User dismissed sheet or unsupported — keep live untouched
      }
    }
    await handleCopyLink();
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-slate-950 border border-indigo-500/35 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center">
              <Share2 className="h-4 w-4 text-indigo-300" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Invite Friends to Live</h3>
              <p className="text-[11px] text-emerald-300 flex items-center gap-1">
                <ShieldCheck className="h-3 w-3 shrink-0" />
                Live Protection On — stream stays active
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share sheet"
            className="h-8 w-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 flex items-center gap-2">
          <p className="flex-1 text-xs font-mono text-slate-300 truncate">{shareUrl}</p>
          <button
            type="button"
            onClick={handleCopyLink}
            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold flex items-center gap-1"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          <Button
            type="button"
            onClick={handleCopyLink}
            className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs gap-2 shadow-lg"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copied! Paste in WhatsApp or Anywhere' : 'Copy Live Link (Never Leaves Live)'}
          </Button>

          <Button
            type="button"
            onClick={handleWhatsAppShare}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs gap-2 shadow-lg"
          >
            <MessageCircle className="h-4 w-4" />
            Share Directly to WhatsApp
          </Button>

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <Button
              type="button"
              variant="outline"
              onClick={handleNativeShare}
              className="w-full h-10 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 font-bold text-xs gap-2"
            >
              <Share2 className="h-3.5 w-3.5" />
              More Apps (System Share)
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export interface LiveBroadcastRecapStats {
  title: string;
  hostName: string;
  hostHandle?: string;
  durationSeconds: number;
  peakViewers: number;
  totalHypeTaps: number;
  totalGiftsCount: number;
  diamondsEarned: number;
}

/**
 * Branded, shareable Post-Live Broadcast Recap Modal shown to hosts when ending a stream.
 * Encourages creators to share their Lonkind live results on WhatsApp Status, X, and Instagram.
 */
export function PostLiveRecapModal({
  stats,
  onDone,
}: {
  stats: LiveBroadcastRecapStats | null;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);

  if (!stats) return null;

  const mins = Math.floor(stats.durationSeconds / 60);
  const secs = stats.durationSeconds % 60;
  const durationLabel = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

  const handleShareRecap = async () => {
    const profileUrl = stats.hostHandle
      ? buildCanonicalShareUrl(`/profile/${stats.hostHandle}`)
      : buildCanonicalShareUrl('/');
    const shareText = `🔴 Just wrapped a Live Broadcast on Lonkind!\n"${stats.title}"\n👀 ${stats.peakViewers} Peak Viewers • 🔥 ${stats.totalHypeTaps.toLocaleString()} Hype • 💎 ${stats.diamondsEarned.toLocaleString()} Diamonds\nFollow me for my next live on Lonkind: ${profileUrl}`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${stats.hostName}'s Lonkind Live Recap`,
          text: shareText,
          url: profileUrl,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      toast({
        title: 'Recap Copied!',
        description: 'Paste it to WhatsApp Status, X, or Instagram to grow your next live!',
      });
      setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-xl flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-gradient-to-b from-slate-900 via-slate-950 to-black border border-indigo-500/35 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.85)] space-y-5 text-center">
        <div className="space-y-2">
          <div className="h-14 w-14 rounded-2xl bg-gradient-to-tr from-rose-500 via-fuchsia-500 to-indigo-500 mx-auto flex items-center justify-center shadow-lg shadow-rose-500/25">
            <Trophy className="h-7 w-7 text-white" />
          </div>
          <Badge className="bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 text-[10px] font-black uppercase tracking-wider">
            <Sparkles className="h-3 w-3 mr-1" />
            Lonkind Live Recap
          </Badge>
          <h2 className="text-xl font-black text-white tracking-tight">
            Great Broadcast, {stats.hostName}!
          </h2>
          <p className="text-xs text-slate-400 line-clamp-1">{stats.title}</p>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 bg-white/5 border border-white/10 px-3 py-1 rounded-full">
            <Clock className="h-3 w-3 text-indigo-400" />
            Duration: {durationLabel}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-left">
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <Eye className="h-3.5 w-3.5 text-indigo-400" /> Peak Viewers
            </div>
            <p className="text-2xl font-black text-white">{stats.peakViewers.toLocaleString()}</p>
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <Heart className="h-3.5 w-3.5 text-rose-400 fill-rose-400" /> Room Hype
            </div>
            <p className="text-2xl font-black text-rose-400">{stats.totalHypeTaps.toLocaleString()}</p>
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <Gift className="h-3.5 w-3.5 text-amber-400" /> Gifts Received
            </div>
            <p className="text-2xl font-black text-amber-400">{stats.totalGiftsCount.toLocaleString()}</p>
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <Gem className="h-3.5 w-3.5 text-cyan-400" /> Diamonds Earned
            </div>
            <p className="text-2xl font-black text-cyan-400">{stats.diamondsEarned.toLocaleString()}</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <Button
            type="button"
            onClick={handleShareRecap}
            className="flex-1 h-11 rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 hover:from-indigo-500 hover:to-fuchsia-500 text-white font-black text-xs gap-2 shadow-lg"
          >
            {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
            {copied ? 'Copied for Sharing!' : 'Share Live Recap'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onDone}
            className="flex-1 h-11 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white font-bold text-xs"
          >
            Done — Back to Feed
          </Button>
        </div>
      </div>
    </div>
  );
}
