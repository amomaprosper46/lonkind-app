'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ShoppingBag,
  Crown,
  Users,
  Sparkles,
  Plus,
  Coins,
  ExternalLink,
  CheckCircle2,
  Loader2,
  Package,
  Store,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { auth, getAppCheckHeaders } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import {
  MARKETPLACE_CATEGORIES,
  type MarketplaceCategory,
} from '@/lib/creator-monetization';
import { ProMembershipView } from './pro-membership-view';
import { HybridMarketplaceView } from './hybrid-marketplace-view';

interface MarketplaceListing {
  id: string;
  creatorUid: string;
  creatorName: string;
  creatorHandle: string;
  creatorAvatar: string;
  title: string;
  description: string;
  category: MarketplaceCategory;
  coverImageUrl: string;
  priceCoins: number;
  salesCount: number;
  status: string;
}

interface MarketplaceOrder {
  id: string;
  title: string;
  category: string;
  creatorName: string;
  creatorHandle: string;
  priceCoins: number;
  deliveryUrl: string;
  deliveryInstructions: string;
  createdAt: string | null;
}

interface CreatorVipTier {
  creatorUid: string;
  creatorName: string;
  creatorHandle: string;
  creatorAvatar: string;
  enabled: boolean;
  monthlyCoins: number;
  title: string;
  description: string;
  perks: string[];
  vipGroupId?: string | null;
}

export function CreatorVipClubsView() {
  const [vipTiers, setVipTiers] = useState<CreatorVipTier[]>([]);
  const [myVipTier, setMyVipTier] = useState<CreatorVipTier | null>(null);
  const [myActiveSubscribers, setMyActiveSubscribers] = useState(0);
  const [myMemberships, setMyMemberships] = useState<any[]>([]);
  const [loadingVip, setLoadingVip] = useState(true);
  const [busyCreatorUid, setBusyCreatorUid] = useState<string | null>(null);

  const [vipTitle, setVipTitle] = useState('VIP Inner Circle');
  const [vipPrice, setVipPrice] = useState('300');
  const [vipDesc, setVipDesc] = useState('Exclusive posts, behind-the-scenes clips, and priority replies.');
  const [vipPerksText, setVipPerksText] = useState(
    'Exclusive VIP feed posts\nPriority Live Q&A replies\nSupporter badge recognition'
  );
  const [savingVip, setSavingVip] = useState(false);
  const currentUid = auth.currentUser?.uid || '';

  const fetchVipClubs = useCallback(async () => {
    setLoadingVip(true);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      const res = await fetch('/api/creator/subscriptions', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        setVipTiers(data.tiers || []);
        setMyVipTier(data.myTier || null);
        setMyActiveSubscribers(Number(data.myActiveSubscribers || 0));
        setMyMemberships(data.myMemberships || []);
        if (data.myTier) {
          setVipTitle(data.myTier.title || 'VIP Inner Circle');
          setVipPrice(String(data.myTier.monthlyCoins || 300));
          setVipDesc(data.myTier.description || '');
          if (Array.isArray(data.myTier.perks) && data.myTier.perks.length > 0) {
            setVipPerksText(data.myTier.perks.join('\n'));
          }
        }
      }
    } catch {
      // silent
    } finally {
      setLoadingVip(false);
    }
  }, []);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged(() => {
      void fetchVipClubs();
    });
    return () => unsub();
  }, [fetchVipClubs]);

  const handleSaveVipTier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVip(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in to configure your VIP Club.');
      const appCheckHeaders = await getAppCheckHeaders();
      const perks = vipPerksText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);

      const res = await fetch('/api/creator/subscriptions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          action: 'configure_tier',
          enabled: true,
          title: vipTitle,
          monthlyCoins: Number(vipPrice),
          description: vipDesc,
          perks,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not update VIP Club.');

      toast({ title: 'VIP Club Updated!', description: data.message });
      await fetchVipClubs();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'VIP Update Failed', description: safeErrorMessage(err) });
    } finally {
      setSavingVip(false);
    }
  };

  const handleSubscribeCreator = async (tier: CreatorVipTier) => {
    setBusyCreatorUid(tier.creatorUid);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in to subscribe.');
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/creator/subscriptions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          action: 'subscribe',
          creatorUid: tier.creatorUid,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Subscription failed.');

      toast({ title: 'Joined VIP Club!', description: data.message });
      await fetchVipClubs();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Subscription Failed', description: safeErrorMessage(err) });
    } finally {
      setBusyCreatorUid(null);
    }
  };

  return (
    <div className="space-y-5">
      <Card className="rounded-2xl border-indigo-500/35">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-extrabold flex items-center gap-2">
                <Lock className="h-4 w-4 text-indigo-400" />
                Your Creator VIP Club (Keep 80% Recurring Diamonds)
              </CardTitle>
              <CardDescription className="text-xs">
                Let fans subscribe monthly with Coins for exclusive perks. Lonkind retains a 20%
                platform fee; you earn 80% directly as withdrawable Diamonds.
              </CardDescription>
            </div>
            {myVipTier?.enabled && (
              <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/35 font-bold">
                {myActiveSubscribers} Active VIP Member{myActiveSubscribers === 1 ? '' : 's'}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveVipTier} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">VIP Club Name</Label>
                <Input
                  value={vipTitle}
                  onChange={(e) => setVipTitle(e.target.value)}
                  maxLength={60}
                  placeholder="VIP Inner Circle"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">Monthly Price (Coins — min 100)</Label>
                <Input
                  type="number"
                  min={100}
                  max={25000}
                  value={vipPrice}
                  onChange={(e) => setVipPrice(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">Club Description</Label>
              <Input
                value={vipDesc}
                onChange={(e) => setVipDesc(e.target.value)}
                maxLength={240}
                placeholder="What members get when they join your VIP Club..."
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">Member Perks (one per line)</Label>
              <Textarea
                rows={3}
                value={vipPerksText}
                onChange={(e) => setVipPerksText(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={savingVip} className="rounded-xl font-bold gap-2">
              {savingVip ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {myVipTier?.enabled ? 'Update My VIP Club' : 'Launch My VIP Club'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {myMemberships.length > 0 && (
        <Card className="rounded-2xl border-emerald-500/35 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-extrabold">Your Active VIP Clubs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {myMemberships.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-border/70 bg-background/80 p-3 flex items-center justify-between gap-2"
              >
                <div>
                  <p className="text-sm font-bold">
                    {m.creatorName} — {m.tierTitle}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    @{m.creatorHandle} •{' '}
                    {m.active ? `Active until ${new Date(m.expiresAt).toLocaleDateString()}` : 'Expired'}
                  </p>
                </div>
                <Badge variant={m.active ? 'default' : 'secondary'}>
                  {m.active ? 'VIP Active' : 'Expired'}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-muted-foreground">
          Discover Creator VIP Clubs
        </h2>
        {loadingVip ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : vipTiers.length === 0 ? (
          <Card className="rounded-2xl border-dashed">
            <CardContent className="p-6 text-center text-xs text-muted-foreground">
              No Creator VIP Clubs published yet. Launch yours above to earn recurring monthly
              Diamonds!
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {vipTiers.map((tier) => {
              const isMine = tier.creatorUid === currentUid;
              return (
                <Card key={tier.creatorUid} className="rounded-2xl border-border/70">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-extrabold text-sm">{tier.title}</h3>
                        <p className="text-xs text-muted-foreground">
                          {tier.creatorName} (@{tier.creatorHandle})
                        </p>
                      </div>
                      <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/35 font-bold">
                        {Number(tier.monthlyCoins).toLocaleString()} Coins / mo
                      </Badge>
                    </div>
                    {tier.description && (
                      <p className="text-xs text-muted-foreground">{tier.description}</p>
                    )}
                    {Array.isArray(tier.perks) && tier.perks.length > 0 && (
                      <ul className="space-y-1 text-xs">
                        {tier.perks.map((perk, idx) => (
                          <li key={idx} className="flex items-center gap-1.5">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                            <span>{perk}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={isMine || busyCreatorUid === tier.creatorUid}
                      onClick={() => handleSubscribeCreator(tier)}
                      className="w-full rounded-xl font-bold"
                    >
                      {busyCreatorUid === tier.creatorUid ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : isMine ? (
                        'Your VIP Club'
                      ) : (
                        `Join VIP Club (${Number(tier.monthlyCoins).toLocaleString()} Coins / 30d)`
                      )}
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function CreatorMonetizationHub() {
  const [activeTab, setActiveTab] = useState<'marketplace' | 'vip' | 'pro'>('marketplace');

  // Marketplace State
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [purchases, setPurchases] = useState<MarketplaceOrder[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [loadingMarket, setLoadingMarket] = useState(true);
  const [busyListingId, setBusyListingId] = useState<string | null>(null);

  // Create Listing Dialog
  const [isCreateListingOpen, setIsCreateListingOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState<MarketplaceCategory>('Digital Downloads');
  const [newPrice, setNewPrice] = useState('250');
  const [newDeliveryUrl, setNewDeliveryUrl] = useState('');
  const [newInstructions, setNewInstructions] = useState('');
  const [savingListing, setSavingListing] = useState(false);

  // Creator VIP Subscriptions State
  const [vipTiers, setVipTiers] = useState<CreatorVipTier[]>([]);
  const [myVipTier, setMyVipTier] = useState<CreatorVipTier | null>(null);
  const [myActiveSubscribers, setMyActiveSubscribers] = useState(0);
  const [myMemberships, setMyMemberships] = useState<any[]>([]);
  const [loadingVip, setLoadingVip] = useState(true);
  const [busyCreatorUid, setBusyCreatorUid] = useState<string | null>(null);

  // Configure My VIP Tier Form
  const [vipTitle, setVipTitle] = useState('VIP Inner Circle');
  const [vipPrice, setVipPrice] = useState('300');
  const [vipDesc, setVipDesc] = useState('');
  const [vipPerksText, setVipPerksText] = useState(
    'Exclusive behind-the-scenes posts\nPriority comment replies & Q&A\nVIP supporter badge'
  );
  const [savingVip, setSavingVip] = useState(false);

  const fetchMarketplace = useCallback(async () => {
    setLoadingMarket(true);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      const [listRes, buyRes] = await Promise.all([
        fetch('/api/marketplace', { cache: 'no-store' }),
        token
          ? fetch('/api/marketplace?scope=purchases', {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            })
          : Promise.resolve(null),
      ]);
      if (listRes.ok) {
        const data = await listRes.json();
        setListings(data.listings || []);
      }
      if (buyRes && buyRes.ok) {
        const buyData = await buyRes.json();
        setPurchases(buyData.orders || []);
      }
    } finally {
      setLoadingMarket(false);
    }
  }, []);

  const fetchVipClubs = useCallback(async () => {
    setLoadingVip(true);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      const [allRes, mineRes] = await Promise.all([
        fetch('/api/creator/subscriptions', { cache: 'no-store' }),
        token
          ? fetch('/api/creator/subscriptions?scope=mine', {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            })
          : Promise.resolve(null),
      ]);
      if (allRes.ok) {
        const data = await allRes.json();
        setVipTiers(data.tiers || []);
      }
      if (mineRes && mineRes.ok) {
        const mine = await mineRes.json();
        setMyVipTier(mine.myTier || null);
        setMyActiveSubscribers(Number(mine.activeSubscribersCount || 0));
        setMyMemberships(mine.myMemberships || []);
        if (mine.myTier) {
          setVipTitle(mine.myTier.title || 'VIP Inner Circle');
          setVipPrice(String(mine.myTier.monthlyCoins || 300));
          setVipDesc(mine.myTier.description || '');
          if (Array.isArray(mine.myTier.perks) && mine.myTier.perks.length > 0) {
            setVipPerksText(mine.myTier.perks.join('\n'));
          }
        }
      }
    } finally {
      setLoadingVip(false);
    }
  }, []);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged(() => {
      fetchMarketplace();
      fetchVipClubs();
    });
    return () => unsub();
  }, [fetchMarketplace, fetchVipClubs]);

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingListing(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in to publish a product or service.');
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          action: 'create_listing',
          title: newTitle,
          description: newDesc,
          category: newCategory,
          priceCoins: Number(newPrice),
          deliveryUrl: newDeliveryUrl,
          deliveryInstructions: newInstructions,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not publish listing.');

      toast({ title: 'Listing Published!', description: data.message });
      setIsCreateListingOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewDeliveryUrl('');
      setNewInstructions('');
      await fetchMarketplace();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Publish Failed', description: safeErrorMessage(err) });
    } finally {
      setSavingListing(false);
    }
  };

  const handlePurchaseListing = async (listing: MarketplaceListing) => {
    setBusyListingId(listing.id);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in to purchase.');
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
          listingId: listing.id,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Purchase failed.');

      toast({
        title: 'Purchase Unlocked!',
        description: data.message || `You unlocked "${listing.title}".`,
      });
      await fetchMarketplace();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Purchase Failed', description: safeErrorMessage(err) });
    } finally {
      setBusyListingId(null);
    }
  };

  const handleSaveVipTier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVip(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in to configure your VIP Club.');
      const appCheckHeaders = await getAppCheckHeaders();
      const perks = vipPerksText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/creator/subscriptions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          action: 'configure_tier',
          enabled: true,
          title: vipTitle,
          monthlyCoins: Number(vipPrice),
          description: vipDesc,
          perks,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Unable to save VIP Club.');
      toast({ title: 'VIP Club Saved!', description: data.message });
      await fetchVipClubs();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'VIP Save Failed', description: safeErrorMessage(err) });
    } finally {
      setSavingVip(false);
    }
  };

  const handleSubscribeCreator = async (tier: CreatorVipTier) => {
    setBusyCreatorUid(tier.creatorUid);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in to join a VIP Club.');
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/creator/subscriptions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({
          action: 'subscribe',
          creatorUid: tier.creatorUid,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Subscription failed.');
      toast({ title: 'VIP Membership Active!', description: data.message });
      await fetchVipClubs();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Could Not Join VIP Club', description: safeErrorMessage(err) });
    } finally {
      setBusyCreatorUid(null);
    }
  };

  const visibleListings = listings.filter((l) =>
    categoryFilter === 'All' ? true : l.category === categoryFilter
  );

  const currentUid = auth.currentUser?.uid || '';

  return (
    <div className="space-y-6">
      {/* Top Ecosystem Header */}
      <div className="rounded-2xl border border-primary/30 bg-gradient-to-r from-indigo-500/15 via-emerald-500/10 to-card p-5 space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5" /> Lonkind Hybrid Marketplace &amp; Creator Hub
        </p>
        <h1 className="text-2xl font-black tracking-tight">
          Marketplace, Creator VIP Clubs &amp; Lonkind Pro
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground">
          Buy &amp; sell <strong>local physical items &amp; services</strong> via direct DM chat, sell{' '}
          <strong>digital products</strong> instantly (keep <strong>90%</strong>), launch monthly Creator
          VIP Clubs (keep <strong>80%</strong>), or upgrade to <strong>Lonkind Pro</strong>.
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="space-y-5">
        <TabsList className="grid grid-cols-3 rounded-xl h-11">
          <TabsTrigger value="marketplace" className="rounded-lg font-bold text-xs gap-1.5">
            <ShoppingBag className="h-3.5 w-3.5" /> Marketplace
          </TabsTrigger>
          <TabsTrigger value="vip" className="rounded-lg font-bold text-xs gap-1.5">
            <Users className="h-3.5 w-3.5" /> Creator VIP (80%)
          </TabsTrigger>
          <TabsTrigger value="pro" className="rounded-lg font-bold text-xs gap-1.5">
            <Crown className="h-3.5 w-3.5" /> Lonkind Pro
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: HYBRID MARKETPLACE (LOCAL COMMUNITY MARKET + CREATOR DIGITAL SHOP) */}
        <TabsContent value="marketplace" className="space-y-5">
          <HybridMarketplaceView />
        </TabsContent>

        {/* TAB 2: PILLAR 3 — CREATOR VIP SUBSCRIPTIONS */}
        <TabsContent value="vip" className="space-y-5">
          {/* Creator's Own VIP Club Setup Card */}
          <Card className="rounded-2xl border-indigo-500/35">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-extrabold flex items-center gap-2">
                    <Lock className="h-4 w-4 text-indigo-400" />
                    Your Creator VIP Club (Keep 80% Recurring Diamonds)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Let fans subscribe monthly with Coins for exclusive perks. Lonkind retains a 20%
                    platform fee; you earn 80% directly as withdrawable Diamonds.
                  </CardDescription>
                </div>
                {myVipTier?.enabled && (
                  <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/35 font-bold">
                    {myActiveSubscribers} Active VIP Member{myActiveSubscribers === 1 ? '' : 's'}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveVipTier} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-bold">VIP Club Name</Label>
                    <Input
                      value={vipTitle}
                      onChange={(e) => setVipTitle(e.target.value)}
                      maxLength={60}
                      placeholder="VIP Inner Circle"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-bold">Monthly Price (Coins — min 100)</Label>
                    <Input
                      type="number"
                      min={100}
                      max={25000}
                      value={vipPrice}
                      onChange={(e) => setVipPrice(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold">Club Description</Label>
                  <Input
                    value={vipDesc}
                    onChange={(e) => setVipDesc(e.target.value)}
                    maxLength={240}
                    placeholder="What members get when they join your VIP Club..."
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold">Member Perks (one per line)</Label>
                  <Textarea
                    rows={3}
                    value={vipPerksText}
                    onChange={(e) => setVipPerksText(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={savingVip} className="rounded-xl font-bold gap-2">
                  {savingVip ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {myVipTier?.enabled ? 'Update My VIP Club' : 'Launch My VIP Club'}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* My Active VIP Memberships */}
          {myMemberships.length > 0 && (
            <Card className="rounded-2xl border-emerald-500/35 bg-emerald-500/5">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-extrabold">Your Active VIP Clubs</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {myMemberships.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-border/70 bg-background/80 p-3 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold">
                        {m.creatorName} — {m.tierTitle}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        @{m.creatorHandle} •{' '}
                        {m.active ? `Active until ${new Date(m.expiresAt).toLocaleDateString()}` : 'Expired'}
                      </p>
                    </div>
                    <Badge variant={m.active ? 'default' : 'secondary'}>
                      {m.active ? 'VIP Active' : 'Expired'}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Discover Creator VIP Clubs */}
          <div className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-muted-foreground">
              Discover Creator VIP Clubs
            </h2>
            {loadingVip ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : vipTiers.length === 0 ? (
              <Card className="rounded-2xl border-dashed">
                <CardContent className="p-6 text-center text-xs text-muted-foreground">
                  No Creator VIP Clubs published yet. Launch yours above to earn recurring monthly
                  Diamonds!
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {vipTiers.map((tier) => {
                  const isMine = tier.creatorUid === currentUid;
                  return (
                    <Card key={tier.creatorUid} className="rounded-2xl border-border/70">
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-extrabold text-sm">{tier.title}</h3>
                            <p className="text-xs text-muted-foreground">
                              {tier.creatorName} (@{tier.creatorHandle})
                            </p>
                          </div>
                          <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/35 font-bold">
                            {Number(tier.monthlyCoins).toLocaleString()} Coins / mo
                          </Badge>
                        </div>
                        {tier.description && (
                          <p className="text-xs text-muted-foreground">{tier.description}</p>
                        )}
                        {Array.isArray(tier.perks) && tier.perks.length > 0 && (
                          <ul className="space-y-1 text-xs">
                            {tier.perks.map((perk, idx) => (
                              <li key={idx} className="flex items-center gap-1.5">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                <span>{perk}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          disabled={isMine || busyCreatorUid === tier.creatorUid}
                          onClick={() => handleSubscribeCreator(tier)}
                          className="w-full rounded-xl font-bold"
                        >
                          {busyCreatorUid === tier.creatorUid ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : isMine ? (
                            'Your VIP Club'
                          ) : (
                            `Join VIP Club (${Number(tier.monthlyCoins).toLocaleString()} Coins / 30d)`
                          )}
                        </Button>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>

        {/* TAB 3: PILLAR 1 — LONKIND PRO MEMBERSHIP */}
        <TabsContent value="pro">
          <ProMembershipView />
        </TabsContent>
      </Tabs>

      {/* Create Marketplace Listing Modal */}
      <Dialog open={isCreateListingOpen} onOpenChange={setIsCreateListingOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-extrabold">List a Digital Product or Service</DialogTitle>
            <DialogDescription className="text-xs">
              Earn 90% of every sale directly in withdrawable Diamonds (10% Lonkind marketplace
              fee).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateListing} className="space-y-3 pt-1">
            <div className="space-y-1">
              <Label className="text-xs font-bold">Title</Label>
              <Input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                maxLength={90}
                placeholder="e.g. Afrobeats Drum Kit Vol. 1 or 1-on-1 Growth Audit"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs font-bold">Category</Label>
                <Select value={newCategory} onValueChange={(v) => setNewCategory(v as MarketplaceCategory)}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MARKETPLACE_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">Price (Coins — min 50)</Label>
                <Input
                  required
                  type="number"
                  min={50}
                  max={100000}
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">Description</Label>
              <Textarea
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                maxLength={400}
                placeholder="Explain what buyers receive after checkout..."
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">
                Unlocked Download / Booking URL (https:// — hidden until purchased)
              </Label>
              <Input
                value={newDeliveryUrl}
                onChange={(e) => setNewDeliveryUrl(e.target.value)}
                placeholder="https://drive.google.com/... or https://cal.com/..."
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">Fulfillment Instructions (shown after purchase)</Label>
              <Textarea
                rows={2}
                value={newInstructions}
                onChange={(e) => setNewInstructions(e.target.value)}
                maxLength={400}
                placeholder="e.g. DM me your order ID for a custom shoutout within 24 hours."
              />
            </div>
            <Button type="submit" disabled={savingListing} className="w-full rounded-xl font-bold">
              {savingListing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Publish Listing
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
