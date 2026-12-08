'use client';

import React, { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  Store,
  Pin,
  PinOff,
  ExternalLink,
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
 * Floating Live Shopping Card shown to all viewers & host whenever the host pins
 * one of their Lonkind Marketplace listings onto the live broadcast.
 */
export function LivePinnedProductCard({
  streamId,
  isHost,
  onOpenHostShopDrawer,
}: {
  streamId: string;
  isHost: boolean;
  onOpenHostShopDrawer?: () => void;
}) {
  const [pinnedProduct, setPinnedProduct] = useState<PinnedLiveProductData | null>(null);
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [unpinning, setUnpinning] = useState(false);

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

  const productHref = `/marketplace?item=${encodeURIComponent(pinnedProduct.id)}`;

  return (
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

        <div className="min-w-0 flex-1 space-y-0.5">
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

        <a
          href={productHref}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] shadow-md transition-transform active:scale-95"
        >
          {pinnedProduct.listingType === 'digital' ? 'Unlock' : 'View'}
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}

/**
 * Host Drawer to pick and pin any of their active Lonkind Marketplace items
 * (physical or digital) onto the live stream screen.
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

  useEffect(() => {
    if (!isOpen || !hostUid) return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/marketplace?creatorUid=${encodeURIComponent(hostUid)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) {
          const items = Array.isArray(data?.listings) ? data.listings : [];
          setListings(items.filter((it: any) => it.status === 'active'));
        }
      })
      .catch(() => {
        if (!cancelled) setListings([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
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
        currency: String(item.currency || 'NGN'),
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
        description: `Viewers can now tap "${payload.title}" right on your stream.`,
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

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-950 border border-emerald-500/30 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl max-h-[82vh] flex flex-col">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
              <Store className="h-4 w-4 text-emerald-400" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Live Shopping — Pin Item</h3>
              <p className="text-[11px] text-slate-400">
                Showcase a product from your Lonkind Shop live
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
          {loading ? (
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
                  Add a physical or digital item in Lonkind Marketplace first, then pin it directly on your live broadcast!
                </p>
              </div>
              <a
                href="/marketplace"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
              >
                <Store className="h-3.5 w-3.5" />
                Open Marketplace Shop
                <ExternalLink className="h-3 w-3" />
              </a>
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
                currency: item.currency,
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
