'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import {
  Bookmark,
  CheckCircle2,
  Coins,
  Edit3,
  ExternalLink,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Package,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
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
import { auth, getAppCheckHeaders, storage } from '@/lib/firebase';
import { compressImage } from '@/lib/image-compression';
import { toast } from '@/hooks/use-toast';
import { safeErrorMessage } from '@/utils/safeErrorMessage';
import { formatCurrencyAmount } from '@/lib/monetization-regions';
import { buildCanonicalShareUrl } from '@/lib/share-url';
import {
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_FIAT_CURRENCIES,
  MARKETPLACE_ITEM_CONDITIONS,
  MARKETPLACE_MAX_COINS,
  MARKETPLACE_MIN_COINS,
  PHYSICAL_MARKETPLACE_CATEGORIES,
  type MarketplaceFiatCurrency,
  type MarketplaceItemCondition,
  type MarketplaceListingType,
} from '@/lib/creator-monetization';

export interface HybridMarketplaceListing {
  id: string;
  listingType: MarketplaceListingType;
  creatorUid: string;
  creatorName: string;
  creatorHandle: string;
  creatorAvatar: string;
  creatorVerified?: boolean;
  title: string;
  description: string;
  category: string;
  coverImageUrl: string;
  images: string[];
  priceCoins: number;
  fiatPrice: number;
  fiatCurrency: MarketplaceFiatCurrency;
  condition?: MarketplaceItemCondition | null;
  location?: string;
  salesCount: number;
  inquiriesCount?: number;
  status: 'active' | 'paused' | 'sold' | string;
  deliveryUrl?: string;
  deliveryInstructions?: string;
  createdAt: string | null;
}

interface MarketplaceOrder {
  id: string;
  listingId?: string;
  title: string;
  category: string;
  buyerName?: string;
  creatorName: string;
  creatorHandle: string;
  priceCoins: number;
  creatorDiamonds?: number;
  deliveryUrl: string;
  deliveryInstructions: string;
  createdAt: string | null;
}

const SAVED_STORAGE_KEY = 'lonkind_marketplace_saved_v1';

function loadSavedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function formatListingPrice(item: HybridMarketplaceListing): string {
  if (item.listingType === 'physical') {
    return formatCurrencyAmount(Number(item.fiatPrice || 0), item.fiatCurrency || 'NGN');
  }
  return `${Number(item.priceCoins || 0).toLocaleString()} Coins`;
}

export function HybridMarketplaceView() {
  const searchParams = useSearchParams();
  const initialItemId = searchParams?.get('item') || '';
  const initialSection = searchParams?.get('section') || '';

  // Navigation sub-mode inside Marketplace: Explore vs My Shop & Purchases
  const [viewMode, setViewMode] = useState<'explore' | 'my_shop'>(
    initialSection === 'shop' ? 'my_shop' : 'explore'
  );

  // Explore Filters
  const [marketSegment, setMarketSegment] = useState<'all' | 'digital' | 'physical'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [searchText, setSearchText] = useState<string>('');
  const [locationSearch, setLocationSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'price_low' | 'price_high'>('newest');
  const [showSavedOnly, setShowSavedOnly] = useState<boolean>(false);
  const [savedIds, setSavedIds] = useState<string[]>([]);

  // Data state
  const [listings, setListings] = useState<HybridMarketplaceListing[]>([]);
  const [myListings, setMyListings] = useState<HybridMarketplaceListing[]>([]);
  const [mySales, setMySales] = useState<MarketplaceOrder[]>([]);
  const [myPurchases, setMyPurchases] = useState<MarketplaceOrder[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMyShop, setLoadingMyShop] = useState<boolean>(false);
  const [currentUid, setCurrentUid] = useState<string | null>(null);

  // Product Detail Modal + DM Inquiry state
  const [selectedListing, setSelectedListing] = useState<HybridMarketplaceListing | null>(null);
  const [activeGalleryIdx, setActiveGalleryIdx] = useState<number>(0);
  const [inquiryMessage, setInquiryMessage] = useState<string>('');
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [sendingInquiry, setSendingInquiry] = useState<boolean>(false);

  // Create / Edit Listing Modal state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [formType, setFormType] = useState<MarketplaceListingType>('physical');
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formCategory, setFormCategory] = useState<string>('Phones & Gadgets');
  const [formCondition, setFormCondition] = useState<MarketplaceItemCondition>('New');
  const [formCurrency, setFormCurrency] = useState<MarketplaceFiatCurrency>('NGN');
  const [formFiatPrice, setFormFiatPrice] = useState('50000');
  const [formLocation, setFormLocation] = useState('Lagos, Nigeria');
  const [formCoinsPrice, setFormCoinsPrice] = useState('250');
  const [formDeliveryUrl, setFormDeliveryUrl] = useState('');
  const [formInstructions, setFormInstructions] = useState('');
  const [formImages, setFormImages] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState<boolean>(false);
  const [uploadingDigitalFile, setUploadingDigitalFile] = useState<boolean>(false);
  const [savingForm, setSavingForm] = useState<boolean>(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const digitalFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSavedIds(loadSavedIds());
  }, []);

  const toggleSaved = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSavedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try {
        window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const fetchExploreListings = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (marketSegment !== 'all') params.set('listingType', marketSegment);
      if (categoryFilter && categoryFilter !== 'All') params.set('category', categoryFilter);
      if (searchText.trim()) params.set('q', searchText.trim());
      if (locationSearch.trim()) params.set('location', locationSearch.trim());
      params.set('sort', sortBy);

      const res = await fetch(`/api/marketplace?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const items: HybridMarketplaceListing[] = data.listings || [];
        setListings(items);
        if (initialItemId) {
          const deepMatch = items.find((i) => i.id === initialItemId);
          if (deepMatch) {
            setSelectedListing(deepMatch);
            setActiveGalleryIdx(0);
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, [marketSegment, categoryFilter, searchText, locationSearch, sortBy, initialItemId]);

  const fetchMyShopData = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) {
      setMyListings([]);
      setMySales([]);
      setMyPurchases([]);
      return;
    }
    setLoadingMyShop(true);
    try {
      const token = await user.getIdToken().catch(() => null);
      if (!token) return;
      const [salesRes, buyRes] = await Promise.all([
        fetch('/api/marketplace?scope=sales', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
        fetch('/api/marketplace?scope=purchases', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
      ]);
      if (salesRes.ok) {
        const d = await salesRes.json();
        setMyListings(d.listings || []);
        setMySales(d.sales || []);
      }
      if (buyRes.ok) {
        const b = await buyRes.json();
        setMyPurchases(b.orders || []);
      }
    } finally {
      setLoadingMyShop(false);
    }
  }, []);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((u) => {
      setCurrentUid(u?.uid || null);
      void fetchMyShopData();
    });
    return () => unsub();
  }, [fetchMyShopData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchExploreListings();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fetchExploreListings]);

  // Reset category filter when switching segments
  const handleSegmentChange = (seg: 'all' | 'digital' | 'physical') => {
    setMarketSegment(seg);
    setCategoryFilter('All');
  };

  const activeCategoryChoices = useMemo(() => {
    if (marketSegment === 'digital') return ['All', ...MARKETPLACE_CATEGORIES];
    if (marketSegment === 'physical') return ['All', ...PHYSICAL_MARKETPLACE_CATEGORIES];
    return ['All', ...PHYSICAL_MARKETPLACE_CATEGORIES.slice(0, 4), ...MARKETPLACE_CATEGORIES.slice(0, 4)];
  }, [marketSegment]);

  const displayedListings = useMemo(() => {
    if (!showSavedOnly) return listings;
    return listings.filter((item) => savedIds.includes(item.id));
  }, [listings, showSavedOnly, savedIds]);

  const openCreateModal = (defaultType: MarketplaceListingType = 'physical') => {
    if (!auth.currentUser) {
      toast({
        title: 'Sign In Required',
        description: 'Please sign in to list items or digital products on Lonkind Marketplace.',
      });
      return;
    }
    setEditingListingId(null);
    setFormType(defaultType);
    setFormTitle('');
    setFormDesc('');
    setFormCategory(defaultType === 'physical' ? 'Phones & Gadgets' : 'Digital Downloads');
    setFormCondition('New');
    setFormCurrency('NGN');
    setFormFiatPrice('50000');
    setFormLocation('Lagos, Nigeria');
    setFormCoinsPrice('250');
    setFormDeliveryUrl('');
    setFormInstructions('');
    setFormImages([]);
    setIsFormOpen(true);
  };

  const openEditModal = (item: HybridMarketplaceListing) => {
    setEditingListingId(item.id);
    setFormType(item.listingType || 'digital');
    setFormTitle(item.title || '');
    setFormDesc(item.description || '');
    setFormCategory(item.category || (item.listingType === 'physical' ? 'Other Items' : 'Digital Downloads'));
    setFormCondition((item.condition as MarketplaceItemCondition) || 'New');
    setFormCurrency(item.fiatCurrency || 'NGN');
    setFormFiatPrice(String(item.fiatPrice || 0));
    setFormLocation(item.location || '');
    setFormCoinsPrice(String(item.priceCoins || 250));
    setFormDeliveryUrl(item.deliveryUrl || '');
    setFormInstructions(item.deliveryInstructions || '');
    setFormImages(item.images?.length ? item.images : item.coverImageUrl ? [item.coverImageUrl] : []);
    setIsFormOpen(true);
  };

  const handleUploadProductPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const uid = auth.currentUser?.uid;
    if (!uid) {
      toast({ variant: 'destructive', title: 'Sign In Required', description: 'Please sign in first.' });
      return;
    }

    const remainingSlots = Math.max(0, 4 - formImages.length);
    const toUpload = files.slice(0, remainingSlots);
    if (!toUpload.length) {
      toast({ title: 'Maximum 4 Photos', description: 'Remove an existing photo to add a new one.' });
      return;
    }

    setUploadingImage(true);
    try {
      const uploadedUrls: string[] = [];
      for (const rawFile of toUpload) {
        if (!rawFile.type.startsWith('image/')) continue;
        const compressed = await compressImage(rawFile, 1200, 0.82);
        const safeName = compressed.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
        const storageRef = ref(storage, `posts/${uid}/mkt_${Date.now()}_${safeName}`);
        const snap = await uploadBytes(storageRef, compressed, { contentType: compressed.type });
        const downloadUrl = await getDownloadURL(snap.ref);
        uploadedUrls.push(downloadUrl);
      }
      if (uploadedUrls.length > 0) {
        setFormImages((prev) => [...prev, ...uploadedUrls].slice(0, 4));
        toast({ title: `${uploadedUrls.length} Photo${uploadedUrls.length > 1 ? 's' : ''} Uploaded` });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Photo Upload Failed',
        description: safeErrorMessage(err?.message || 'Ensure image is JPG, PNG, or WebP under 5MB.'),
      });
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleUploadDigitalAsset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const uid = auth.currentUser?.uid;
    if (!file || !uid) return;

    const allowed =
      file.type.startsWith('image/') ||
      file.type.startsWith('video/') ||
      file.type.startsWith('audio/');
    if (!allowed) {
      toast({
        variant: 'destructive',
        title: 'Use External Link for PDFs/ZIPs',
        description: 'Direct upload supports audio, video, and images (up to 15MB). Paste a Google Drive/Dropbox https:// link for PDFs or ZIP packs.',
      });
      return;
    }

    setUploadingDigitalFile(true);
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
      const storageRef = ref(storage, `posts/${uid}/mkt_asset_${Date.now()}_${safeName}`);
      const snap = await uploadBytes(storageRef, file, { contentType: file.type });
      const url = await getDownloadURL(snap.ref);
      setFormDeliveryUrl(url);
      toast({ title: 'Digital File Uploaded', description: 'Private download link attached for buyers.' });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'File Upload Failed',
        description: safeErrorMessage(err?.message || 'File exceeded limit or could not upload.'),
      });
    } finally {
      setUploadingDigitalFile(false);
      if (digitalFileInputRef.current) digitalFileInputRef.current.value = '';
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in first.');
      const appCheckHeaders = await getAppCheckHeaders();

      const payload: Record<string, any> = {
        action: editingListingId ? 'update_listing' : 'create_listing',
        ...(editingListingId ? { listingId: editingListingId } : {}),
        listingType: formType,
        title: formTitle.trim(),
        description: formDesc.trim(),
        category: formCategory,
        images: formImages,
        coverImageUrl: formImages[0] || '',
      };

      if (formType === 'physical') {
        payload.condition = formCondition;
        payload.fiatCurrency = formCurrency;
        payload.fiatPrice = Number(formFiatPrice);
        payload.location = formLocation.trim();
      } else {
        payload.priceCoins = Number(formCoinsPrice);
        payload.deliveryUrl = formDeliveryUrl.trim();
        payload.deliveryInstructions = formInstructions.trim();
      }

      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save listing.');

      toast({
        title: editingListingId ? 'Listing Updated' : 'Published on Lonkind Marketplace!',
        description: data.message,
      });
      setIsFormOpen(false);
      await Promise.all([fetchExploreListings(), fetchMyShopData()]);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to Save Listing',
        description: safeErrorMessage(err?.message),
      });
    } finally {
      setSavingForm(false);
    }
  };

  const handleBuyDigitalListing = async (item: HybridMarketplaceListing) => {
    if (!auth.currentUser) {
      toast({ title: 'Sign In Required', description: 'Please sign in to purchase digital items.' });
      return;
    }
    setBusyActionId(item.id);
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
        body: JSON.stringify({ action: 'purchase', listingId: item.id }),
      });
      const data = await res.json();
      if (res.status === 402) {
        toast({
          variant: 'destructive',
          title: 'Insufficient Coins',
          description: `${data.error} Visit your Wallet to top up Coins.`,
        });
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Purchase could not be completed.');

      toast({
        title: 'Purchase Unlocked!',
        description: data.message,
      });
      setSelectedListing(null);
      setViewMode('my_shop');
      await Promise.all([fetchExploreListings(), fetchMyShopData()]);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Purchase Failed',
        description: safeErrorMessage(err?.message),
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleContactSeller = async (item: HybridMarketplaceListing, customNote?: string) => {
    if (!auth.currentUser) {
      toast({ title: 'Sign In Required', description: 'Please sign in to message sellers on Lonkind.' });
      return;
    }
    if (item.creatorUid === auth.currentUser.uid) {
      toast({ title: 'Your Own Listing', description: 'Manage this item under My Shop & Orders.' });
      return;
    }

    setSendingInquiry(true);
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
          listingId: item.id,
          message: customNote || inquiryMessage.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send message to seller.');

      toast({
        title: 'Message Sent to Seller!',
        description: `Opening your chat with @${item.creatorHandle}...`,
      });
      setInquiryMessage('');
      setSelectedListing(null);
      window.location.href = `/?view=messages`;
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Message Failed',
        description: safeErrorMessage(err?.message),
      });
    } finally {
      setSendingInquiry(false);
    }
  };

  const handleUpdateListingStatus = async (
    listingId: string,
    nextStatus: 'active' | 'paused' | 'sold'
  ) => {
    setBusyActionId(listingId);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({ action: 'toggle_listing', listingId, status: nextStatus }),
      });
      if (!res.ok) throw new Error('Could not update listing status.');
      toast({ title: `Listing marked as ${nextStatus}` });
      await Promise.all([fetchExploreListings(), fetchMyShopData()]);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Update Failed', description: safeErrorMessage(err?.message) });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteListing = async (listingId: string) => {
    setBusyActionId(listingId);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
        },
        body: JSON.stringify({ action: 'delete_listing', listingId }),
      });
      if (!res.ok) throw new Error('Could not delete listing.');
      toast({ title: 'Listing Deleted' });
      await Promise.all([fetchExploreListings(), fetchMyShopData()]);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Delete Failed', description: safeErrorMessage(err?.message) });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleShareItem = async (item: HybridMarketplaceListing) => {
    const url = buildCanonicalShareUrl(`/marketplace?item=${item.id}`);
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Listing Link Copied', description: url });
    } catch {
      toast({ title: 'Share Link', description: url });
    }
  };

  const estimatedCreatorDiamonds = Math.max(0, Math.round(Number(formCoinsPrice || 0) * 0.9));

  return (
    <div className="space-y-5">
      {/* Top Action Strip: Explore vs My Shop + Sell CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-2xl bg-muted/60 border border-border/60 w-fit">
          <button
            type="button"
            onClick={() => setViewMode('explore')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all ${
              viewMode === 'explore'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Store className="h-3.5 w-3.5" />
            <span>Explore Market</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('my_shop')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all ${
              viewMode === 'my_shop'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            <span>My Shop &amp; Orders</span>
            {(myListings.length > 0 || myPurchases.length > 0) && (
              <Badge variant="secondary" className="text-[10px] h-4 px-1.5 ml-0.5">
                {myListings.length + myPurchases.length}
              </Badge>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {viewMode === 'explore' && (
            <Button
              size="sm"
              variant={showSavedOnly ? 'default' : 'outline'}
              onClick={() => setShowSavedOnly((v) => !v)}
              className="rounded-xl text-xs font-bold gap-1.5"
            >
              <Bookmark className={`h-3.5 w-3.5 ${showSavedOnly ? 'fill-current' : ''}`} />
              <span>Saved ({savedIds.length})</span>
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => openCreateModal(marketSegment === 'digital' ? 'digital' : 'physical')}
            className="rounded-xl text-xs font-extrabold gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Sell Item or Product</span>
          </Button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* VIEW 1: EXPLORE HYBRID MARKETPLACE                                   */}
      {/* ==================================================================== */}
      {viewMode === 'explore' && (
        <div className="space-y-4">
          {/* Hybrid Market Mode Switcher Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
            {[
              {
                id: 'all' as const,
                title: 'All Listings',
                sub: 'Digital & Local combined',
                icon: Store,
              },
              {
                id: 'physical' as const,
                title: 'Community Market',
                sub: 'Local goods · Chat to buy',
                icon: MapPin,
              },
              {
                id: 'digital' as const,
                title: 'Creator Digital Shop',
                sub: 'Instant unlock · Keep 90%',
                icon: Zap,
              },
            ].map((seg) => {
              const Icon = seg.icon;
              const active = marketSegment === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => handleSegmentChange(seg.id)}
                  className={`p-3 rounded-2xl border text-left transition-all ${
                    active
                      ? 'border-primary bg-primary/10 shadow-sm'
                      : 'border-border/60 bg-card/70 hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-extrabold text-xs sm:text-sm">
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                    <span className="truncate">{seg.title}</span>
                  </div>
                  <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 truncate">
                    {seg.sub}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Search, Location, & Sort Bar */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 p-3 rounded-2xl bg-card border border-border/60">
            <div className="relative md:col-span-5">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search phones, beats, presets, services, creators..."
                className="pl-9 rounded-xl h-10 text-xs"
              />
            </div>

            <div className="relative md:col-span-4">
              <MapPin className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={locationSearch}
                onChange={(e) => setLocationSearch(e.target.value)}
                placeholder="Filter by city (e.g. Lagos, Abuja, London)..."
                className="pl-9 rounded-xl h-10 text-xs"
                disabled={marketSegment === 'digital'}
              />
            </div>

            <div className="md:col-span-3 flex gap-2">
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as any)}>
                <SelectTrigger className="rounded-xl h-10 text-xs font-semibold">
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest First</SelectItem>
                  <SelectItem value="popular">Most Popular</SelectItem>
                  <SelectItem value="price_low">Price: Low to High</SelectItem>
                  <SelectItem value="price_high">Price: High to Low</SelectItem>
                </SelectContent>
              </Select>

              <Button
                size="icon"
                variant="outline"
                onClick={() => void fetchExploreListings()}
                className="rounded-xl h-10 w-10 shrink-0"
                title="Refresh listings"
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Category Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {activeCategoryChoices.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                  categoryFilter === cat
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted/70 text-muted-foreground hover:text-foreground'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Listings Grid */}
          {loading ? (
            <div className="py-16 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : displayedListings.length === 0 ? (
            <Card className="rounded-2xl border-dashed">
              <CardContent className="p-6 sm:p-8 text-center space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                  {marketSegment === 'digital' ? (
                    <Zap className="h-6 w-6" />
                  ) : (
                    <Store className="h-6 w-6" />
                  )}
                </div>
                <div className="space-y-1">
                  <p className="font-extrabold text-base">
                    {showSavedOnly
                      ? 'No Saved Listings Yet'
                      : searchText || locationSearch
                      ? 'No Matching Listings Found'
                      : marketSegment === 'digital'
                      ? 'Launch the First Digital Product'
                      : marketSegment === 'physical'
                      ? 'List the First Local Item'
                      : 'Be the First to List in Lonkind Marketplace'}
                  </p>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                    {showSavedOnly
                      ? 'Tap the heart icon on any item to bookmark it here for later.'
                      : marketSegment === 'digital'
                      ? 'Sell instant digital downloads, beats, presets, or courses with Coins and keep 90% in withdrawable Diamonds.'
                      : 'Sell local physical goods (phones, fashion, gadgets, services) with direct DM chat, or sell digital downloads and keep 90% in Diamonds.'}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2.5 pt-1 flex-wrap">
                  {marketSegment !== 'digital' && (
                    <Button
                      size="sm"
                      onClick={() => openCreateModal('physical')}
                      className="rounded-xl text-xs font-bold gap-1.5"
                    >
                      <MapPin className="h-3.5 w-3.5" /> List Local Item (Free)
                    </Button>
                  )}
                  {marketSegment !== 'physical' && (
                    <Button
                      size="sm"
                      variant={marketSegment === 'digital' ? 'default' : 'outline'}
                      onClick={() => openCreateModal('digital')}
                      className="rounded-xl text-xs font-bold gap-1.5"
                    >
                      <Zap className="h-3.5 w-3.5" /> Sell Digital Product (90%)
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {displayedListings.map((item) => {
                const isOwn = currentUid === item.creatorUid;
                const isSaved = savedIds.includes(item.id);
                const isPhysical = item.listingType === 'physical';
                const cover = item.images?.[0] || item.coverImageUrl;

                return (
                  <Card
                    key={item.id}
                    onClick={() => {
                      setSelectedListing(item);
                      setActiveGalleryIdx(0);
                      setInquiryMessage('');
                    }}
                    className="rounded-2xl border-border/60 overflow-hidden flex flex-col cursor-pointer hover:border-primary/50 hover:shadow-md transition-all group"
                  >
                    {/* Cover Photo Area */}
                    <div className="relative aspect-[4/3] w-full bg-gradient-to-br from-slate-900 via-indigo-950/80 to-slate-900 overflow-hidden">
                      {cover ? (
                        <img
                          src={cover}
                          alt={item.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-white/60 gap-2 p-4">
                          {isPhysical ? (
                            <ShoppingBag className="h-10 w-10 text-emerald-400/80" />
                          ) : (
                            <Sparkles className="h-10 w-10 text-indigo-400/80" />
                          )}
                          <span className="text-[11px] font-bold uppercase tracking-wider text-white/70">
                            {item.category}
                          </span>
                        </div>
                      )}

                      {/* Type Pill */}
                      <Badge
                        className={`absolute top-2.5 left-2.5 text-[10px] font-extrabold border-0 shadow ${
                          isPhysical
                            ? 'bg-emerald-600/90 text-white'
                            : 'bg-indigo-600/90 text-white'
                        }`}
                      >
                        {isPhysical ? '📍 Local Market' : '⚡ Instant Digital'}
                      </Badge>

                      {/* Save Heart & Photo Count */}
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                        {item.images && item.images.length > 1 && (
                          <span className="px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-bold">
                            {item.images.length} photos
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => toggleSaved(item.id, e)}
                          className="h-8 w-8 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
                          title={isSaved ? 'Remove from Saved' : 'Save item'}
                        >
                          <Heart
                            className={`h-4 w-4 ${isSaved ? 'fill-rose-500 text-rose-500' : ''}`}
                          />
                        </button>
                      </div>

                      {/* Price Overlay Badge */}
                      <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-xl bg-black/80 backdrop-blur-md text-white text-xs font-black flex items-center gap-1 shadow">
                        {!isPhysical && <Coins className="h-3.5 w-3.5 text-amber-400" />}
                        <span>{formatListingPrice(item)}</span>
                      </div>
                    </div>

                    {/* Card Details */}
                    <CardContent className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-muted-foreground">
                          <span className="truncate">{item.category}</span>
                          {isPhysical && item.condition ? (
                            <Badge variant="outline" className="text-[10px] h-5 px-1.5 shrink-0">
                              {item.condition}
                            </Badge>
                          ) : (
                            <span>{item.salesCount} sold</span>
                          )}
                        </div>

                        <h3 className="font-extrabold text-sm leading-snug line-clamp-2 group-hover:text-primary transition-colors">
                          {item.title}
                        </h3>

                        {isPhysical && item.location && (
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
                            <MapPin className="h-3 w-3 text-emerald-500 shrink-0" />
                            <span className="truncate">{item.location}</span>
                          </p>
                        )}
                      </div>

                      {/* Seller & Quick CTA */}
                      <div className="pt-2.5 border-t border-border/50 flex items-center justify-between gap-2">
                        <Link
                          href={`/profile/${encodeURIComponent(item.creatorHandle)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-2 min-w-0 hover:underline"
                        >
                          <Avatar className="h-6 w-6 border border-border">
                            <AvatarImage src={item.creatorAvatar} alt={item.creatorName} />
                            <AvatarFallback className="text-[10px] font-bold">
                              {item.creatorName?.charAt(0) || 'S'}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-[11px] font-semibold text-muted-foreground truncate">
                            @{item.creatorHandle}
                          </span>
                        </Link>

                        {isOwn ? (
                          <Badge variant="secondary" className="text-[10px] shrink-0">
                            Your Listing
                          </Badge>
                        ) : isPhysical ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedListing(item);
                              setActiveGalleryIdx(0);
                            }}
                            className="h-7 px-2.5 rounded-lg text-[11px] font-bold gap-1 shrink-0"
                          >
                            <MessageCircle className="h-3 w-3" /> Chat
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={busyActionId === item.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleBuyDigitalListing(item);
                            }}
                            className="h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0"
                          >
                            {busyActionId === item.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              'Buy Now'
                            )}
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 2: MY SHOP, SALES & UNLOCKED PURCHASES                          */}
      {/* ==================================================================== */}
      {viewMode === 'my_shop' && (
        <div className="space-y-6">
          {!currentUid ? (
            <Card className="rounded-2xl border-dashed">
              <CardContent className="p-8 text-center space-y-3">
                <Lock className="h-7 w-7 mx-auto text-muted-foreground" />
                <div className="space-y-1">
                  <p className="font-bold text-sm">Sign in to manage your Shop &amp; Orders</p>
                  <p className="text-xs text-muted-foreground">
                    Track your active listings, incoming digital sales, and unlocked downloads.
                  </p>
                </div>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center rounded-xl bg-primary text-primary-foreground px-5 py-2 text-xs font-bold hover:opacity-90 transition-opacity"
                >
                  Sign In to Lonkind
                </Link>
              </CardContent>
            </Card>
          ) : loadingMyShop ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : (
            <>
              {/* Seller Active & Paused Listings */}
              <Card className="rounded-2xl border-border/60">
                <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base font-extrabold flex items-center gap-2">
                      <Store className="h-4 w-4 text-primary" /> My Shop Listings ({myListings.length})
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Edit details, mark items sold, pause, or remove listings anytime.
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => openCreateModal('physical')}
                    className="rounded-xl text-xs font-bold gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" /> New Listing
                  </Button>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {myListings.length === 0 ? (
                    <div className="p-6 text-center rounded-xl border border-dashed text-xs text-muted-foreground">
                      You have not listed any items or digital products yet.
                    </div>
                  ) : (
                    myListings.map((item) => {
                      const cover = item.images?.[0] || item.coverImageUrl;
                      return (
                        <div
                          key={item.id}
                          className="p-3 rounded-xl border border-border/60 bg-background/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-14 w-14 rounded-xl overflow-hidden bg-muted shrink-0 flex items-center justify-center">
                              {cover ? (
                                <img src={cover} alt={item.title} className="h-full w-full object-cover" />
                              ) : (
                                <Tag className="h-5 w-5 text-muted-foreground" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-sm truncate">{item.title}</span>
                                <Badge
                                  variant={item.status === 'active' ? 'default' : 'secondary'}
                                  className="text-[10px] capitalize"
                                >
                                  {item.status}
                                </Badge>
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {formatListingPrice(item)} ·{' '}
                                {item.listingType === 'physical'
                                  ? `${item.inquiriesCount || 0} buyer chats · ${item.location || 'Local'}`
                                  : `${item.salesCount || 0} sales`}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditModal(item)}
                              className="h-8 px-2.5 rounded-lg text-xs gap-1"
                            >
                              <Edit3 className="h-3.5 w-3.5" /> Edit
                            </Button>

                            {item.status === 'active' ? (
                              <>
                                {item.listingType === 'physical' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={busyActionId === item.id}
                                    onClick={() => void handleUpdateListingStatus(item.id, 'sold')}
                                    className="h-8 px-2.5 rounded-lg text-xs text-emerald-600 border-emerald-500/40"
                                  >
                                    Mark Sold
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busyActionId === item.id}
                                  onClick={() => void handleUpdateListingStatus(item.id, 'paused')}
                                  className="h-8 px-2.5 rounded-lg text-xs gap-1"
                                >
                                  <PauseCircle className="h-3.5 w-3.5" /> Pause
                                </Button>
                              </>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyActionId === item.id}
                                onClick={() => void handleUpdateListingStatus(item.id, 'active')}
                                className="h-8 px-2.5 rounded-lg text-xs gap-1"
                              >
                                <PlayCircle className="h-3.5 w-3.5" /> Reactivate
                              </Button>
                            )}

                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={busyActionId === item.id}
                              onClick={() => void handleDeleteListing(item.id)}
                              className="h-8 w-8 rounded-lg text-rose-500 hover:bg-rose-500/10"
                              title="Delete listing"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              {/* Unlocked Digital Purchases */}
              <Card className="rounded-2xl border-emerald-500/30 bg-emerald-500/5">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-extrabold flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" /> Your Unlocked Purchases ({myPurchases.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {myPurchases.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Digital products and services you buy will appear here with instant access links.
                    </p>
                  ) : (
                    myPurchases.map((order) => (
                      <div
                        key={order.id}
                        className="p-3 rounded-xl border border-border/60 bg-background flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-bold text-sm truncate">{order.title}</p>
                          <p className="text-xs text-muted-foreground">
                            By @{order.creatorHandle} · {order.priceCoins.toLocaleString()} Coins
                          </p>
                          {order.deliveryInstructions && (
                            <p className="text-xs text-foreground/85 pt-1">
                              {order.deliveryInstructions}
                            </p>
                          )}
                        </div>
                        {order.deliveryUrl && (
                          <a
                            href={order.deliveryUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 shrink-0"
                          >
                            Open Download <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              {/* Recent Creator Digital Sales */}
              {mySales.length > 0 && (
                <Card className="rounded-2xl border-border/60">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base font-extrabold flex items-center gap-2">
                      <Coins className="h-4 w-4 text-amber-500" /> Recent Digital Sales ({mySales.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {mySales.map((sale) => (
                      <div
                        key={sale.id}
                        className="p-2.5 rounded-xl border border-border/50 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold">{sale.title}</span>
                          <span className="text-muted-foreground"> · Buyer: {sale.buyerName || 'Member'}</span>
                        </div>
                        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0 font-bold">
                          +{(sale.creatorDiamonds || Math.round(sale.priceCoins * 0.9)).toLocaleString()} Diamonds
                        </Badge>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* PRODUCT DETAIL & DIRECT SELLER DM MODAL                              */}
      {/* ==================================================================== */}
      <Dialog open={Boolean(selectedListing)} onOpenChange={(open) => !open && setSelectedListing(null)}>
        <DialogContent className="sm:max-w-2xl rounded-2xl max-h-[90vh] overflow-y-auto">
          {selectedListing && (() => {
            const gallery = selectedListing.images?.length
              ? selectedListing.images
              : selectedListing.coverImageUrl
              ? [selectedListing.coverImageUrl]
              : [];
            const activePhoto = gallery[activeGalleryIdx] || gallery[0] || '';
            const isPhysical = selectedListing.listingType === 'physical';
            const isOwn = currentUid === selectedListing.creatorUid;

            return (
              <div className="space-y-4">
                <DialogHeader>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={isPhysical ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white'}>
                      {isPhysical ? '📍 Community Local Market' : '⚡ Creator Digital Shop'}
                    </Badge>
                    <Badge variant="outline">{selectedListing.category}</Badge>
                    {isPhysical && selectedListing.condition && (
                      <Badge variant="secondary">{selectedListing.condition}</Badge>
                    )}
                  </div>
                  <DialogTitle className="text-xl font-black pt-1">{selectedListing.title}</DialogTitle>
                  <DialogDescription className="flex items-center gap-3 flex-wrap pt-0.5">
                    <span className="text-base font-black text-foreground">
                      {formatListingPrice(selectedListing)}
                    </span>
                    {isPhysical && selectedListing.location && (
                      <span className="inline-flex items-center gap-1 text-xs">
                        <MapPin className="h-3.5 w-3.5 text-emerald-500" />
                        {selectedListing.location}
                      </span>
                    )}
                    {!isPhysical && (
                      <span className="text-xs">{selectedListing.salesCount} verified sales</span>
                    )}
                  </DialogDescription>
                </DialogHeader>

                {/* Photo Gallery */}
                {gallery.length > 0 && (
                  <div className="space-y-2">
                    <div className="aspect-[16/10] w-full rounded-2xl overflow-hidden bg-slate-950 border border-border/60">
                      <img src={activePhoto} alt={selectedListing.title} className="w-full h-full object-contain" />
                    </div>
                    {gallery.length > 1 && (
                      <div className="flex items-center gap-2 overflow-x-auto">
                        {gallery.map((imgUrl, idx) => (
                          <button
                            key={imgUrl}
                            type="button"
                            onClick={() => setActiveGalleryIdx(idx)}
                            className={`h-14 w-16 rounded-xl overflow-hidden border-2 shrink-0 ${
                              idx === activeGalleryIdx ? 'border-primary' : 'border-transparent opacity-70'
                            }`}
                          >
                            <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Description */}
                {selectedListing.description && (
                  <p className="text-sm text-foreground/90 whitespace-pre-line leading-relaxed">
                    {selectedListing.description}
                  </p>
                )}

                {/* Seller Card + Share */}
                <div className="p-3 rounded-xl border border-border/60 bg-muted/30 flex items-center justify-between gap-2">
                  <Link
                    href={`/profile/${encodeURIComponent(selectedListing.creatorHandle)}`}
                    className="flex items-center gap-2.5 min-w-0 hover:underline"
                  >
                    <Avatar className="h-10 w-10 border border-border">
                      <AvatarImage src={selectedListing.creatorAvatar} alt={selectedListing.creatorName} />
                      <AvatarFallback>{selectedListing.creatorName?.charAt(0) || 'S'}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{selectedListing.creatorName}</p>
                      <p className="text-xs text-muted-foreground truncate">@{selectedListing.creatorHandle} · View Shop</p>
                    </div>
                  </Link>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleShareItem(selectedListing)}
                      className="rounded-xl text-xs gap-1"
                    >
                      <Share2 className="h-3.5 w-3.5" /> Share
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => toggleSaved(selectedListing.id)}
                      className="rounded-xl h-8 w-8"
                    >
                      <Heart
                        className={`h-4 w-4 ${
                          savedIds.includes(selectedListing.id) ? 'fill-rose-500 text-rose-500' : ''
                        }`}
                      />
                    </Button>
                  </div>
                </div>

                {/* Trust & Safety Tip */}
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    {isPhysical
                      ? 'Safety Tip: Chat directly inside Lonkind DMs, meet in a safe public place, and inspect the item before paying.'
                      : 'Instant Protected Checkout: Digital downloads & instructions unlock immediately in Your Purchases after Coin payment.'}
                  </span>
                </div>

                {/* Buyer Actions */}
                {!isOwn && (
                  <div className="space-y-3 pt-1">
                    {!isPhysical && (
                      <Button
                        disabled={busyActionId === selectedListing.id}
                        onClick={() => void handleBuyDigitalListing(selectedListing)}
                        className="w-full rounded-xl h-11 font-extrabold text-sm gap-2"
                      >
                        {busyActionId === selectedListing.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Coins className="h-4 w-4" />
                        )}
                        Buy Now &amp; Unlock Instantly ({selectedListing.priceCoins.toLocaleString()} Coins)
                      </Button>
                    )}

                    {/* Direct DM Inquiry Box (Primary for Physical, Optional Pre-Purchase Q&A for Digital) */}
                    <div className="space-y-2 p-3 rounded-xl border border-border/60 bg-card">
                      <Label className="text-xs font-bold">
                        {isPhysical ? 'Message Seller Directly in Lonkind DM' : 'Have a Question? Message Creator'}
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          value={inquiryMessage}
                          onChange={(e) => setInquiryMessage(e.target.value)}
                          placeholder={`Hi, is "${selectedListing.title}" still available?`}
                          className="rounded-xl text-xs"
                        />
                        <Button
                          disabled={sendingInquiry}
                          variant={isPhysical ? 'default' : 'outline'}
                          onClick={() => void handleContactSeller(selectedListing)}
                          className="rounded-xl text-xs font-bold gap-1.5 shrink-0"
                        >
                          {sendingInquiry ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <MessageCircle className="h-3.5 w-3.5" />
                          )}
                          Send DM
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ==================================================================== */}
      {/* UNIFIED CREATE / EDIT LISTING MODAL (WITH MULTI-PHOTO UPLOAD)        */}
      {/* ==================================================================== */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="sm:max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-black">
              {editingListingId ? 'Edit Marketplace Listing' : 'Sell on Lonkind Marketplace'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Choose whether you are selling a local physical item / service or a digital creator product.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitForm} className="space-y-4">
            {/* Listing Type Selector (locked while editing) */}
            {!editingListingId && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setFormType('physical');
                    setFormCategory('Phones & Gadgets');
                  }}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    formType === 'physical'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-border hover:border-emerald-500/40'
                  }`}
                >
                  <div className="font-extrabold text-xs flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-emerald-500" />
                    Local Item / Service
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Free to list · Chat with buyers in DM
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFormType('digital');
                    setFormCategory('Digital Downloads');
                  }}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    formType === 'digital'
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-border hover:border-indigo-500/40'
                  }`}
                >
                  <div className="font-extrabold text-xs flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-indigo-500" />
                    Digital Creator Shop
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Instant Coin checkout · Keep 90%
                  </p>
                </button>
              </div>
            )}

            {/* Multi-Photo Uploader (Up to 4 Real Images) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold">Product Photos (up to 4)</Label>
                <span className="text-[11px] text-muted-foreground">{formImages.length}/4 added</span>
              </div>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={handleUploadProductPhotos}
              />
              <div className="grid grid-cols-4 gap-2">
                {formImages.map((url, idx) => (
                  <div key={url} className="relative aspect-square rounded-xl overflow-hidden border border-border">
                    <img src={url} alt="" className="w-full h-full object-cover" />
                    {idx === 0 && (
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-bold">
                        Cover
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setFormImages((prev) => prev.filter((u) => u !== url))}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/75 text-white flex items-center justify-center"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {formImages.length < 4 && (
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => imageInputRef.current?.click()}
                    className="aspect-square rounded-xl border-2 border-dashed border-border hover:border-primary/60 flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-primary transition-colors"
                  >
                    {uploadingImage ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <>
                        <ImagePlus className="h-5 w-5" />
                        <span className="text-[10px] font-bold">Add Photo</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Title</Label>
              <Input
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder={
                  formType === 'physical'
                    ? 'e.g. iPhone 14 Pro 256GB Clean UK Used'
                    : 'e.g. Afrobeats Drum Kit Vol. 3 (50+ WAV Stems)'
                }
                maxLength={90}
                required
              />
            </div>

            {/* Type-Specific Pricing & Metadata */}
            {formType === 'physical' ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">Category</Label>
                    <Select value={formCategory} onValueChange={setFormCategory}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PHYSICAL_MARKETPLACE_CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">Condition</Label>
                    <Select
                      value={formCondition}
                      onValueChange={(v) => setFormCondition(v as MarketplaceItemCondition)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MARKETPLACE_ITEM_CONDITIONS.map((cond) => (
                          <SelectItem key={cond} value={cond}>
                            {cond}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">Currency</Label>
                    <Select
                      value={formCurrency}
                      onValueChange={(v) => setFormCurrency(v as MarketplaceFiatCurrency)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MARKETPLACE_FIAT_CURRENCIES.map((cur) => (
                          <SelectItem key={cur} value={cur}>
                            {cur}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2 space-y-1.5">
                    <Label className="text-xs font-bold">Price</Label>
                    <Input
                      type="number"
                      min={1}
                      step="any"
                      value={formFiatPrice}
                      onChange={(e) => setFormFiatPrice(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">City / Location</Label>
                  <Input
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="e.g. Ikeja, Lagos or Abuja, Nigeria"
                    maxLength={80}
                    required
                  />
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">Category</Label>
                    <Select value={formCategory} onValueChange={setFormCategory}>
                      <SelectTrigger>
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
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      Price (Coins · {MARKETPLACE_MIN_COINS}–{MARKETPLACE_MAX_COINS.toLocaleString()})
                    </Label>
                    <Input
                      type="number"
                      min={MARKETPLACE_MIN_COINS}
                      max={MARKETPLACE_MAX_COINS}
                      value={formCoinsPrice}
                      onChange={(e) => setFormCoinsPrice(e.target.value)}
                      required
                    />
                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                      You keep 90% = {estimatedCreatorDiamonds.toLocaleString()} Diamonds per sale
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold">Private Download Link (Unlocked After Purchase)</Label>
                    <input
                      ref={digitalFileInputRef}
                      type="file"
                      accept="audio/*,video/*,image/*"
                      className="hidden"
                      onChange={handleUploadDigitalAsset}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={uploadingDigitalFile}
                      onClick={() => digitalFileInputRef.current?.click()}
                      className="h-6 px-2 text-[11px] font-bold gap-1 text-primary"
                    >
                      {uploadingDigitalFile ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Upload className="h-3 w-3" />
                      )}
                      Upload Media
                    </Button>
                  </div>
                  <Input
                    value={formDeliveryUrl}
                    onChange={(e) => setFormDeliveryUrl(e.target.value)}
                    placeholder="https://drive.google.com/... or upload audio/video above"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">Fulfillment Instructions (Optional)</Label>
                  <Textarea
                    rows={2}
                    value={formInstructions}
                    onChange={(e) => setFormInstructions(e.target.value)}
                    placeholder="DM your booking details or how you will deliver a custom service..."
                    maxLength={500}
                  />
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Description</Label>
              <Textarea
                rows={3}
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                placeholder="Describe condition, specs, what's included, pickup or delivery details..."
                maxLength={800}
              />
            </div>

            <Button type="submit" disabled={savingForm || uploadingImage} className="w-full rounded-xl h-11 font-extrabold">
              {savingForm ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : null}
              {editingListingId ? 'Save Changes' : 'Publish Listing Now'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
