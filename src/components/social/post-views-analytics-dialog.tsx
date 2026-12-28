'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  BarChart3,
  Clock,
  CalendarDays,
  TrendingUp,
  Eye,
  Loader2,
  Film,
  Image as ImageIcon,
  Music,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { fetchAuthedJson } from '@/lib/authed-fetch';
import {
  formatCompactViews,
  type AuthorOverviewViewStats,
  type AuthorPostViewBreakdown,
  type PostViewWindowStats,
} from '@/lib/post-view-analytics';
import { cn } from '@/lib/utils';

interface PostViewsAnalyticsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPostId?: string | null;
  authorName?: string;
}

type ChartWindow = 'hourly' | 'daily';

function MediaTypeIcon({ mediaType }: { mediaType: string }) {
  switch (mediaType) {
    case 'video':
      return <Film className="h-3.5 w-3.5 text-indigo-400 shrink-0" />;
    case 'photo':
      return <ImageIcon className="h-3.5 w-3.5 text-emerald-400 shrink-0" />;
    case 'music':
      return <Music className="h-3.5 w-3.5 text-amber-400 shrink-0" />;
    default:
      return <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
  }
}

export default function PostViewsAnalyticsDialog({
  open,
  onOpenChange,
  initialPostId = null,
  authorName = 'Your',
}: PostViewsAnalyticsDialogProps) {
  const [selectedPostId, setSelectedPostId] = useState<string | null>(initialPostId);
  const [scopeTab, setScopeTab] = useState<'single' | 'overview'>(
    initialPostId ? 'single' : 'overview'
  );
  const [chartWindow, setChartWindow] = useState<ChartWindow>('hourly');

  const [singlePostStats, setSinglePostStats] = useState<AuthorPostViewBreakdown | null>(null);
  const [overviewStats, setOverviewStats] = useState<AuthorOverviewViewStats | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedPostId(initialPostId || null);
      setScopeTab(initialPostId ? 'single' : 'overview');
      setErrorMsg(null);
    }
  }, [open, initialPostId]);

  const loadAnalytics = async (
    targetScope: 'single' | 'overview',
    targetPostId: string | null
  ) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const url =
        targetScope === 'single' && targetPostId
          ? `/api/posts/analytics?postId=${encodeURIComponent(targetPostId)}`
          : '/api/posts/analytics';

      const res = await fetchAuthedJson<{
        success?: boolean;
        scope?: 'single' | 'overview';
        post?: AuthorPostViewBreakdown;
        overview?: AuthorOverviewViewStats;
        error?: string;
      }>(url);

      if (!res.ok || !res.data?.success) {
        setErrorMsg(res.data?.error || 'Could not load post views right now.');
        return;
      }

      if (res.data.scope === 'single' && res.data.post) {
        setSinglePostStats(res.data.post);
      } else if (res.data.scope === 'overview' && res.data.overview) {
        setOverviewStats(res.data.overview);
      }
    } catch {
      setErrorMsg('Unable to reach analytics service.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (scopeTab === 'single' && selectedPostId) {
      loadAnalytics('single', selectedPostId);
    } else {
      loadAnalytics('overview', null);
    }
  }, [open, scopeTab, selectedPostId]);

  const activeStats: PostViewWindowStats | null =
    scopeTab === 'single' && selectedPostId ? singlePostStats : overviewStats;

  const chartSeries = useMemo(() => {
    if (!activeStats) return [];
    return chartWindow === 'hourly' ? activeStats.hourlySeries : activeStats.dailySeries;
  }, [activeStats, chartWindow]);

  const maxBarValue = useMemo(() => {
    if (chartSeries.length === 0) return 1;
    return Math.max(1, ...chartSeries.map((pt) => pt.views));
  }, [chartSeries]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[88vh] overflow-y-auto rounded-3xl border-border/70 bg-background/95 backdrop-blur-xl">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-lg sm:text-xl font-extrabold">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                  <BarChart3 className="h-4 w-4" />
                </span>
                <span>Post Views Dashboard</span>
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs sm:text-sm">
                {scopeTab === 'single' && singlePostStats
                  ? singlePostStats.title
                  : `${authorName} post reach across past hours, weeks, and months`}
              </DialogDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={isLoading}
              onClick={() => loadAnalytics(scopeTab, selectedPostId)}
              title="Refresh view stats"
              className="rounded-xl shrink-0"
            >
              <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} />
            </Button>
          </div>
        </DialogHeader>

        {selectedPostId && (
          <Tabs
            value={scopeTab}
            onValueChange={(v) => setScopeTab(v as 'single' | 'overview')}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-2 rounded-2xl bg-secondary/50 p-1">
              <TabsTrigger value="single" className="rounded-xl text-xs font-bold">
                This Post
              </TabsTrigger>
              <TabsTrigger value="overview" className="rounded-xl text-xs font-bold">
                All My Posts
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        {isLoading && !activeStats ? (
          <div className="py-14 flex flex-col items-center justify-center gap-2.5 text-muted-foreground">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
            <span className="text-xs font-medium">Loading your view analytics...</span>
          </div>
        ) : errorMsg ? (
          <div className="py-10 px-4 rounded-2xl border border-destructive/30 bg-destructive/10 text-center space-y-2">
            <p className="text-sm font-semibold text-destructive">{errorMsg}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => loadAnalytics(scopeTab, selectedPostId)}
              className="rounded-xl"
            >
              Try Again
            </Button>
          </div>
        ) : activeStats ? (
          <div className="space-y-4">
            {/* Hero All-Time Total */}
            <div className="rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-indigo-500/10 via-background to-purple-500/10 p-4 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-400">
                  <Eye className="h-3.5 w-3.5" />
                  <span>Total Public Views</span>
                </div>
                <div className="text-3xl font-black tracking-tight tabular-nums">
                  {activeStats.allTime.toLocaleString()}
                </div>
                {scopeTab === 'overview' && overviewStats && (
                  <p className="text-xs text-muted-foreground">
                    Across {overviewStats.totalPosts}{' '}
                    {overviewStats.totalPosts === 1 ? 'post' : 'posts'}
                  </p>
                )}
              </div>
              <div className="text-right space-y-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-400">
                  <TrendingUp className="h-3 w-3" />
                  +{formatCompactViews(activeStats.last24h)} in 24h
                </span>
                <p className="text-[11px] text-muted-foreground">
                  +{formatCompactViews(activeStats.last1h)} in last hour
                </p>
              </div>
            </div>

            {/* Past Hours / Weeks / Months Breakdown Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Past Hours */}
              <div className="rounded-2xl border border-border/60 bg-secondary/25 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-sky-400">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Past Hours</span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Last 1 hour</span>
                    <span className="font-bold tabular-nums">{activeStats.last1h.toLocaleString()}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Last 6 hours</span>
                    <span className="font-bold tabular-nums">{activeStats.last6h.toLocaleString()}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40">
                    <span className="font-semibold">Last 24 hours</span>
                    <span className="font-extrabold text-sky-400 tabular-nums">
                      {activeStats.last24h.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Past Weeks */}
              <div className="rounded-2xl border border-border/60 bg-secondary/25 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-400">
                  <CalendarDays className="h-3.5 w-3.5" />
                  <span>Past Weeks</span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Past 1 week (7d)</span>
                    <span className="font-extrabold text-indigo-400 tabular-nums">
                      {activeStats.last7d.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40">
                    <span className="text-muted-foreground">Past 2 weeks (14d)</span>
                    <span className="font-bold tabular-nums">
                      {activeStats.last14d.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Past Months */}
              <div className="rounded-2xl border border-border/60 bg-secondary/25 p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-purple-400">
                  <TrendingUp className="h-3.5 w-3.5" />
                  <span>Past Months</span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Past 1 month (30d)</span>
                    <span className="font-extrabold text-purple-400 tabular-nums">
                      {activeStats.last30d.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40">
                    <span className="text-muted-foreground">Past 3 months (90d)</span>
                    <span className="font-bold tabular-nums">
                      {activeStats.last90d.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Bar Chart (24 Hours vs 30 Days) */}
            <div className="rounded-2xl border border-border/60 bg-secondary/20 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {chartWindow === 'hourly' ? 'Last 24 Hours (UTC)' : 'Last 30 Days (UTC)'}
                  </h4>
                </div>
                <div className="inline-flex rounded-xl bg-secondary/60 p-0.5 border border-border/50">
                  <button
                    type="button"
                    onClick={() => setChartWindow('hourly')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors',
                      chartWindow === 'hourly'
                        ? 'bg-indigo-600 text-white'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Hours (24h)
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartWindow('daily')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors',
                      chartWindow === 'daily'
                        ? 'bg-indigo-600 text-white'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Days (30d)
                  </button>
                </div>
              </div>

              <div className="h-28 flex items-end gap-1 pt-2">
                {chartSeries.map((point) => {
                  const pct = point.views > 0 ? Math.max(8, Math.round((point.views / maxBarValue) * 100)) : 4;
                  return (
                    <div
                      key={point.key}
                      title={`${point.label} — ${point.views.toLocaleString()} views`}
                      className="flex-1 h-full flex flex-col justify-end group cursor-pointer"
                    >
                      <div
                        style={{ height: `${pct}%` }}
                        className={cn(
                          'w-full rounded-t-sm transition-all',
                          point.views > 0
                            ? 'bg-indigo-500/80 group-hover:bg-indigo-400'
                            : 'bg-secondary/70 group-hover:bg-secondary'
                        )}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono">
                <span>{chartSeries[0]?.label || ''}</span>
                <span>{chartSeries[Math.floor(chartSeries.length / 2)]?.label || ''}</span>
                <span>{chartSeries[chartSeries.length - 1]?.label || ''}</span>
              </div>
            </div>

            {/* Per-Post Breakdown when viewing All My Posts */}
            {scopeTab === 'overview' && overviewStats && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
                  Your Posts Performance
                </h4>
                {overviewStats.posts.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">
                    No posts published yet. Share a post to track its views here.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {overviewStats.posts.map((item) => (
                      <button
                        key={item.postId}
                        type="button"
                        onClick={() => {
                          setSelectedPostId(item.postId);
                          setSinglePostStats(item);
                          setScopeTab('single');
                        }}
                        className="w-full text-left rounded-2xl border border-border/50 bg-secondary/20 hover:bg-secondary/45 hover:border-indigo-500/40 p-3 transition-all flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <MediaTypeIcon mediaType={item.mediaType} />
                            <span className="text-xs font-bold truncate">{item.title}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                            <span>24h: {formatCompactViews(item.last24h)}</span>
                            <span>7d: {formatCompactViews(item.last7d)}</span>
                            <span>30d: {formatCompactViews(item.last30d)}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-extrabold tabular-nums">
                            {formatCompactViews(item.allTime)}
                          </div>
                          <div className="text-[10px] text-muted-foreground">views</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
