/**
 * Bounded LRU Gift Asset Cache & Prefetch Manager
 * ===============================================
 * Caches decoded Lottie JSON payloads and transparent video Object URLs in memory
 * with deterministic size/count limits and Blob URL revocation on eviction so
 * mobile browsers never leak RAM during long live stream sessions.
 */

export type CachedAssetKind = 'lottie_json' | 'video_blob_url';

export interface CachedAssetEntry {
  url: string;
  kind: CachedAssetKind;
  data: unknown;
  byteSize: number;
  lastAccessedAt: number;
}

export interface GiftAssetCacheStats {
  entryCount: number;
  totalBytes: number;
  maxEntries: number;
  maxBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

export class GiftAssetCacheManager {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly entries = new Map<string, CachedAssetEntry>();
  private readonly inflight = new Map<string, Promise<CachedAssetEntry | null>>();
  private totalBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options?: { maxEntries?: number; maxBytes?: number }) {
    this.maxEntries = Math.max(1, options?.maxEntries ?? 6);
    this.maxBytes = Math.max(1024 * 256, options?.maxBytes ?? 15 * 1024 * 1024);
  }

  public get(url: string): CachedAssetEntry | null {
    const found = this.entries.get(url);
    if (!found) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    // Refresh LRU recency by reinserting
    found.lastAccessedAt = Date.now();
    this.entries.delete(url);
    this.entries.set(url, found);
    return found;
  }

  public put(url: string, kind: CachedAssetKind, data: unknown, byteSize: number): CachedAssetEntry {
    const safeBytes = Math.max(0, Math.floor(byteSize));
    if (this.entries.has(url)) {
      this.remove(url);
    }

    // Evict least-recently-used entries until budget is satisfied
    while (
      this.entries.size > 0 &&
      (this.entries.size >= this.maxEntries || this.totalBytes + safeBytes > this.maxBytes)
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.remove(oldestKey, true);
    }

    const entry: CachedAssetEntry = {
      url,
      kind,
      data,
      byteSize: safeBytes,
      lastAccessedAt: Date.now(),
    };
    this.entries.set(url, entry);
    this.totalBytes += safeBytes;
    return entry;
  }

  public remove(url: string, countAsEviction = false): void {
    const existing = this.entries.get(url);
    if (!existing) return;
    this.entries.delete(url);
    this.totalBytes = Math.max(0, this.totalBytes - existing.byteSize);
    if (countAsEviction) this.evictions += 1;

    if (
      existing.kind === 'video_blob_url' &&
      typeof existing.data === 'string' &&
      existing.data.startsWith('blob:') &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      try {
        URL.revokeObjectURL(existing.data);
      } catch {
        // Ignore revoke errors
      }
    }
  }

  public clear(): void {
    for (const key of Array.from(this.entries.keys())) {
      this.remove(key, false);
    }
    this.inflight.clear();
  }

  /**
   * Fetches and caches a Lottie JSON animation safely with AbortController support.
   */
  public async loadLottieJson(
    url: string,
    signal?: AbortSignal
  ): Promise<Record<string, unknown> | null> {
    if (!url) return null;
    const cached = this.get(url);
    if (cached && cached.kind === 'lottie_json') {
      return cached.data as Record<string, unknown>;
    }

    const existingPromise = this.inflight.get(url);
    if (existingPromise) {
      const res = await existingPromise;
      return (res?.data as Record<string, unknown>) || null;
    }

    const task = (async (): Promise<CachedAssetEntry | null> => {
      try {
        const res = await fetch(url, { signal });
        if (!res.ok) return null;
        const text = await res.text();
        const parsed = JSON.parse(text);
        return this.put(url, 'lottie_json', parsed, text.length);
      } catch {
        return null;
      } finally {
        this.inflight.delete(url);
      }
    })();

    this.inflight.set(url, task);
    const entry = await task;
    return (entry?.data as Record<string, unknown>) || null;
  }

  /**
   * Prefetches a small transparent video asset into a cached Blob URL when allowed by quality profile.
   * Skips files larger than 8 MB so memory remains bounded.
   */
  public async prefetchTransparentVideo(
    url: string,
    allowPrefetch: boolean,
    signal?: AbortSignal
  ): Promise<string | null> {
    if (!url || !allowPrefetch) return null;
    const cached = this.get(url);
    if (cached && cached.kind === 'video_blob_url') {
      return String(cached.data);
    }
    if (typeof window === 'undefined' || typeof URL === 'undefined') return null;

    const existingPromise = this.inflight.get(url);
    if (existingPromise) {
      const res = await existingPromise;
      return res ? String(res.data) : null;
    }

    const task = (async (): Promise<CachedAssetEntry | null> => {
      try {
        const res = await fetch(url, { signal });
        if (!res.ok) return null;
        const blob = await res.blob();
        if (blob.size <= 0 || blob.size > 8 * 1024 * 1024) {
          return null;
        }
        const blobUrl = URL.createObjectURL(blob);
        return this.put(url, 'video_blob_url', blobUrl, blob.size);
      } catch {
        return null;
      } finally {
        this.inflight.delete(url);
      }
    })();

    this.inflight.set(url, task);
    const entry = await task;
    return entry ? String(entry.data) : null;
  }

  public getStats(): GiftAssetCacheStats {
    return {
      entryCount: this.entries.size,
      totalBytes: this.totalBytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }
}

const globalForGiftCache = globalThis as unknown as {
  __lonkindGiftAssetCache?: GiftAssetCacheManager;
};

export const giftAssetCache =
  globalForGiftCache.__lonkindGiftAssetCache ||
  (globalForGiftCache.__lonkindGiftAssetCache = new GiftAssetCacheManager());
