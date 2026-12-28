export interface PostViewTimeseriesDoc {
  hourlyCounts?: Record<string, number>;
  dailyCounts?: Record<string, number>;
  totalViews?: number;
  lastViewedAt?: unknown;
}

export interface TimeSeriesPoint {
  key: string;
  label: string;
  views: number;
}

export interface PostViewWindowStats {
  last1h: number;
  last6h: number;
  last24h: number;
  last7d: number;
  last14d: number;
  last30d: number;
  last90d: number;
  allTime: number;
  hourlySeries: TimeSeriesPoint[];
  dailySeries: TimeSeriesPoint[];
}

export interface AuthorPostViewBreakdown extends PostViewWindowStats {
  postId: string;
  title: string;
  mediaType: string;
  timestampMs: number;
}

export interface AuthorOverviewViewStats extends PostViewWindowStats {
  totalPosts: number;
  posts: AuthorPostViewBreakdown[];
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Formats a epoch-ms timestamp into a UTC hour bucket key (`YYYY-MM-DDTHH`).
 */
export function formatUtcHourKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}`;
}

/**
 * Formats a epoch-ms timestamp into a UTC day bucket key (`YYYY-MM-DD`).
 */
export function formatUtcDayKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats large view counts compactly for public post cards (`0`, `14`, `1.2K`, `3.4M`).
 */
export function formatCompactViews(count: number | undefined | null): string {
  const safe = Math.max(0, Math.floor(Number(count || 0)));
  if (safe < 1000) return String(safe);
  if (safe < 1_000_000) {
    const val = safe / 1000;
    return `${val >= 100 ? Math.round(val) : Number(val.toFixed(1))}K`;
  }
  const val = safe / 1_000_000;
  return `${val >= 100 ? Math.round(val) : Number(val.toFixed(1))}M`;
}

function safeBucketCount(map: Record<string, number> | undefined, key: string): number {
  if (!map || typeof map !== 'object') return 0;
  const raw = Number(map[key] ?? 0);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

/**
 * Aggregates hourly and daily Firestore view buckets into past-hour, past-week,
 * past-month, and all-time metrics plus chartable time-series arrays.
 */
export function aggregatePostViewWindows(
  timeseriesData: PostViewTimeseriesDoc | null | undefined,
  fallbackTotalViews = 0,
  nowMs: number = Date.now()
): PostViewWindowStats {
  const hourlyCounts = timeseriesData?.hourlyCounts;
  const dailyCounts = timeseriesData?.dailyCounts;

  const alignedHourNowMs = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const alignedDayNowMs = Math.floor(nowMs / DAY_MS) * DAY_MS;

  let last1h = 0;
  let last6h = 0;
  let last24h = 0;
  const hourlySeries: TimeSeriesPoint[] = [];

  for (let offset = 23; offset >= 0; offset--) {
    const bucketMs = alignedHourNowMs - offset * HOUR_MS;
    const key = formatUtcHourKey(bucketMs);
    const views = safeBucketCount(hourlyCounts, key);
    const hourLabel = `${key.slice(11, 13)}:00`;
    hourlySeries.push({ key, label: hourLabel, views });

    if (offset === 0) last1h += views;
    if (offset < 6) last6h += views;
    last24h += views;
  }

  let last7d = 0;
  let last14d = 0;
  let last30d = 0;
  let last90d = 0;
  const dailySeries: TimeSeriesPoint[] = [];

  for (let offset = 89; offset >= 0; offset--) {
    const bucketMs = alignedDayNowMs - offset * DAY_MS;
    const key = formatUtcDayKey(bucketMs);
    const views = safeBucketCount(dailyCounts, key);

    if (offset < 7) last7d += views;
    if (offset < 14) last14d += views;
    if (offset < 30) {
      last30d += views;
      dailySeries.push({ key, label: key.slice(5), views });
    }
    last90d += views;
  }

  // Ensure monotonic sanity (e.g., if daily bucket lags slightly behind hourly or post viewsCount)
  last6h = Math.max(last6h, last1h);
  last24h = Math.max(last24h, last6h);
  last7d = Math.max(last7d, last24h);
  last14d = Math.max(last14d, last7d);
  last30d = Math.max(last30d, last14d);
  last90d = Math.max(last90d, last30d);

  const docTotal = Math.max(0, Math.floor(Number(timeseriesData?.totalViews ?? 0)));
  const flatTotal = Math.max(0, Math.floor(Number(fallbackTotalViews ?? 0)));
  const allTime = Math.max(last90d, docTotal, flatTotal);

  return {
    last1h,
    last6h,
    last24h,
    last7d,
    last14d,
    last30d,
    last90d,
    allTime,
    hourlySeries,
    dailySeries,
  };
}

/**
 * Merges multiple post window stats into a creator-wide overview.
 */
export function mergeAuthorPostViewWindows(
  posts: AuthorPostViewBreakdown[]
): AuthorOverviewViewStats {
  const hourlyMap = new Map<string, TimeSeriesPoint>();
  const dailyMap = new Map<string, TimeSeriesPoint>();

  let last1h = 0;
  let last6h = 0;
  let last24h = 0;
  let last7d = 0;
  let last14d = 0;
  let last30d = 0;
  let last90d = 0;
  let allTime = 0;

  for (const post of posts) {
    last1h += post.last1h;
    last6h += post.last6h;
    last24h += post.last24h;
    last7d += post.last7d;
    last14d += post.last14d;
    last30d += post.last30d;
    last90d += post.last90d;
    allTime += post.allTime;

    for (const pt of post.hourlySeries) {
      const existing = hourlyMap.get(pt.key);
      if (existing) {
        existing.views += pt.views;
      } else {
        hourlyMap.set(pt.key, { ...pt });
      }
    }

    for (const pt of post.dailySeries) {
      const existing = dailyMap.get(pt.key);
      if (existing) {
        existing.views += pt.views;
      } else {
        dailyMap.set(pt.key, { ...pt });
      }
    }
  }

  const baseEmpty = posts.length === 0 ? aggregatePostViewWindows(null, 0) : null;

  return {
    totalPosts: posts.length,
    last1h,
    last6h,
    last24h,
    last7d,
    last14d,
    last30d,
    last90d,
    allTime,
    hourlySeries: baseEmpty ? baseEmpty.hourlySeries : Array.from(hourlyMap.values()),
    dailySeries: baseEmpty ? baseEmpty.dailySeries : Array.from(dailyMap.values()),
    posts: [...posts].sort((a, b) => b.allTime - a.allTime || b.last24h - a.last24h),
  };
}
