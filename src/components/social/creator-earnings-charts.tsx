'use client';

import React, { useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { BarChart3, Calendar, Filter, Gem, TrendingUp } from 'lucide-react';
import { formatCurrencyAmount } from '@/lib/monetization-regions';
import type {
  AnalyticsGranularity,
  ChartBucketPoint,
  RevenueSourceKey,
  SourceBreakdownItem,
} from '@/lib/creator-analytics-server';

interface CreatorEarningsChartsProps {
  currency: string;
  granularity: AnalyticsGranularity;
  onGranularityChange: (g: AnalyticsGranularity) => void;
  range: string;
  onRangeChange: (r: string) => void;
  sourceFilter: string;
  onSourceFilterChange: (s: string) => void;
  startDate: string;
  endDate: string;
  onStartDateChange: (d: string) => void;
  onEndDateChange: (d: string) => void;
  chartSeries: ChartBucketPoint[];
  sourceBreakdown: SourceBreakdownItem[];
  filteredDiamonds: number;
  filteredFiatNet: number;
  isLoading: boolean;
}

const SOURCE_COLORS: Record<RevenueSourceKey, string> = {
  live_gift: 'bg-pink-500',
  post_tip: 'bg-amber-500',
  vip_unlock: 'bg-violet-500',
  vip_subscription: 'bg-emerald-500',
  marketplace: 'bg-sky-500',
};

export function CreatorEarningsCharts({
  currency,
  granularity,
  onGranularityChange,
  range,
  onRangeChange,
  sourceFilter,
  onSourceFilterChange,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  chartSeries,
  sourceBreakdown,
  filteredDiamonds,
  filteredFiatNet,
  isLoading,
}: CreatorEarningsChartsProps) {
  const [metric, setMetric] = useState<'netFiat' | 'diamonds'>('netFiat');
  const hasData = chartSeries.some((p) => p.diamonds > 0);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      {/* Main Earnings Trend Chart */}
      <Card className="xl:col-span-2 border-border/60 shadow-sm">
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-emerald-500" />
                Earnings Analytics
              </CardTitle>
              <CardDescription className="text-xs">
                Verified creator earnings only — zero simulated projections.
              </CardDescription>
            </div>

            {/* Granularity Toggle: Daily / Weekly / Monthly / Yearly */}
            <div className="inline-flex items-center rounded-lg border bg-muted/50 p-0.5 self-start sm:self-auto">
              {(['daily', 'weekly', 'monthly', 'yearly'] as AnalyticsGranularity[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onGranularityChange(g)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md capitalize transition-colors ${
                    granularity === g
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
              <Select value={range} onValueChange={onRangeChange}>
                <SelectTrigger className="h-8 w-[122px] text-xs">
                  <SelectValue placeholder="Date range" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7d">Last 7 days</SelectItem>
                  <SelectItem value="30d">Last 30 days</SelectItem>
                  <SelectItem value="90d">Last 90 days</SelectItem>
                  <SelectItem value="1y">Last 12 months</SelectItem>
                  <SelectItem value="all">All time</SelectItem>
                  <SelectItem value="custom">Custom dates</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-muted-foreground" />
              <Select value={sourceFilter} onValueChange={onSourceFilterChange}>
                <SelectTrigger className="h-8 w-[165px] text-xs">
                  <SelectValue placeholder="Revenue source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Revenue Sources</SelectItem>
                  <SelectItem value="live_gift">Live Stream Gifts</SelectItem>
                  <SelectItem value="post_tip">Post &amp; Profile Tips</SelectItem>
                  <SelectItem value="vip_unlock">VIP Post Unlocks</SelectItem>
                  <SelectItem value="vip_subscription">VIP Club Subscriptions</SelectItem>
                  <SelectItem value="marketplace">Digital Marketplace</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="ml-auto flex items-center gap-1 rounded-md border p-0.5 bg-muted/40">
              <Button
                type="button"
                size="sm"
                variant={metric === 'netFiat' ? 'secondary' : 'ghost'}
                className="h-6 px-2 text-[11px]"
                onClick={() => setMetric('netFiat')}
              >
                {currency}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={metric === 'diamonds' ? 'secondary' : 'ghost'}
                className="h-6 px-2 text-[11px]"
                onClick={() => setMetric('diamonds')}
              >
                Diamonds
              </Button>
            </div>
          </div>

          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Input
                type="date"
                value={startDate}
                onChange={(e) => onStartDateChange(e.target.value)}
                className="h-8 w-[150px] text-xs"
                aria-label="Start date"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => onEndDateChange(e.target.value)}
                className="h-8 w-[150px] text-xs"
                aria-label="End date"
              />
            </div>
          )}
        </CardHeader>

        <CardContent>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3 rounded-lg bg-muted/40 px-3 py-2 border border-border/50">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                Filtered Period Total (Net Est.)
              </p>
              <p className="text-lg font-extrabold tracking-tight">
                {formatCurrencyAmount(filteredFiatNet, currency)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-muted-foreground">Diamonds Earned</p>
              <p className="text-sm font-bold text-sky-500 flex items-center justify-end gap-1">
                <Gem className="h-3.5 w-3.5" />
                {filteredDiamonds.toLocaleString()}
              </p>
            </div>
          </div>

          <div className="h-[250px] w-full">
            {isLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                Loading verified earnings chart…
              </div>
            ) : !hasData ? (
              <div className="h-full flex flex-col items-center justify-center text-center border border-dashed rounded-xl p-6 bg-muted/20">
                <BarChart3 className="h-8 w-8 text-muted-foreground/60 mb-2" />
                <p className="text-sm font-semibold">No verified earnings in this period yet</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                  Earnings from Live Gifts, Post Tips, VIP Post Unlocks, VIP Clubs, and Marketplace sales will appear here automatically once confirmed.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lonkindEarningsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    width={58}
                    tickFormatter={(v) =>
                      metric === 'diamonds'
                        ? Number(v).toLocaleString()
                        : formatCurrencyAmount(Number(v), currency, { maximumFractionDigits: 0 })
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid rgba(148,163,184,0.25)',
                      backgroundColor: 'rgba(15,23,42,0.95)',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                    formatter={(value: any) =>
                      metric === 'diamonds'
                        ? [`${Number(value).toLocaleString()} Diamonds`, 'Earned']
                        : [formatCurrencyAmount(Number(value), currency), 'Net Est.']
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey={metric}
                    stroke="#10b981"
                    strokeWidth={2.2}
                    fill="url(#lonkindEarningsFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Revenue Source Breakdown */}
      <Card className="border-border/60 shadow-sm flex flex-col">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" />
            Revenue by Source
          </CardTitle>
          <CardDescription className="text-xs">
            Breakdown of verified earnings across active monetization channels.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 flex-1">
          {sourceBreakdown.map((item) => (
            <div key={item.source} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${SOURCE_COLORS[item.source]}`} />
                  {item.label}
                </span>
                <span className="font-bold tabular-nums">
                  {formatCurrencyAmount(item.netFiat, currency)}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${SOURCE_COLORS[item.source]}`}
                  style={{ width: `${Math.min(100, item.sharePercent)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  {item.diamonds.toLocaleString()} Diamonds ({item.count} tx)
                </span>
                <span>{item.sharePercent}%</span>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
