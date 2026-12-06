'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Coins, Loader2, MapPin, ShoppingBag, Sparkles, Store } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrencyAmount } from '@/lib/monetization-regions';
import type { HybridMarketplaceListing } from './hybrid-marketplace-view';

export function ProfileShopTab({
  creatorUid,
  creatorHandle,
  isCurrentUser,
}: {
  creatorUid: string;
  creatorHandle: string;
  isCurrentUser: boolean;
}) {
  const [items, setItems] = useState<HybridMarketplaceListing[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/marketplace?creatorUid=${encodeURIComponent(creatorUid)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { listings: [] }))
      .then((data) => {
        if (active) setItems(data.listings || []);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [creatorUid]);

  if (loading) {
    return (
      <div className="py-12 flex justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <Card className="rounded-2xl border-dashed border-border/60">
        <CardContent className="p-8 text-center space-y-2.5">
          <Store className="h-8 w-8 mx-auto text-muted-foreground" />
          <p className="font-bold text-sm">
            {isCurrentUser
              ? 'Your Lonkind Shop is Ready'
              : `@${creatorHandle} has no active shop listings yet`}
          </p>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            {isCurrentUser
              ? 'List local items or sell digital downloads & services right from the Marketplace and they will appear here automatically.'
              : 'Check back soon or browse all community listings in the Lonkind Marketplace.'}
          </p>
          <Link href={isCurrentUser ? '/marketplace?section=shop' : '/marketplace'}>
            <Button size="sm" className="rounded-xl text-xs font-bold mt-1">
              {isCurrentUser ? 'Manage My Shop' : 'Browse Marketplace'}
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {items.map((item) => {
        const cover = item.images?.[0] || item.coverImageUrl;
        const isPhysical = item.listingType === 'physical';
        return (
          <Link key={item.id} href={`/marketplace?item=${encodeURIComponent(item.id)}`}>
            <Card className="rounded-2xl border-border/60 overflow-hidden hover:border-primary/50 transition-all h-full flex flex-col">
              <div className="relative aspect-[16/10] bg-slate-900 overflow-hidden">
                {cover ? (
                  <img src={cover} alt={item.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/60">
                    {isPhysical ? <ShoppingBag className="h-8 w-8" /> : <Sparkles className="h-8 w-8" />}
                  </div>
                )}
                <Badge
                  className={`absolute top-2 left-2 text-[10px] font-bold border-0 ${
                    isPhysical ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white'
                  }`}
                >
                  {isPhysical ? 'Local Item' : 'Instant Digital'}
                </Badge>
                <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-lg bg-black/80 text-white text-xs font-black flex items-center gap-1">
                  {!isPhysical && <Coins className="h-3 w-3 text-amber-400" />}
                  <span>
                    {isPhysical
                      ? formatCurrencyAmount(item.fiatPrice, item.fiatCurrency)
                      : `${item.priceCoins.toLocaleString()} Coins`}
                  </span>
                </div>
              </div>
              <CardContent className="p-3.5 space-y-1">
                <p className="font-bold text-sm line-clamp-1">{item.title}</p>
                <p className="text-xs text-muted-foreground line-clamp-2">{item.description || item.category}</p>
                {isPhysical && item.location && (
                  <p className="text-[11px] text-emerald-500 flex items-center gap-1 pt-0.5">
                    <MapPin className="h-3 w-3" /> {item.location}
                  </p>
                )}
              </CardContent>
            </Card>
          </Link>
        );
      })}
    </div>
  );
}
