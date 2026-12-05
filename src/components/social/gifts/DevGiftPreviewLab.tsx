'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import CinematicGiftStage, { type CinematicGiftStageEvent } from './CinematicGiftStage';
import type { AlphaVideoMode } from './AlphaVideoLayer';
import { useGiftQueueManager } from '@/lib/gift-queue-manager';
import { GIFT_CATALOG } from '@/components/social/live-stream-view';
import {
  useGiftPlaybackPreferences,
  type GiftAnimationsMode,
  type GiftQualityPreference,
} from '@/lib/gift-quality-profile';
import { giftAssetCache } from '@/lib/gift-asset-cache';
import type { ChoreographyAct } from '@/lib/gift-animation-manifest';
import {
  Play,
  RotateCcw,
  Trash2,
  Layers,
  Smartphone,
  Monitor,
  CheckCircle2,
  Sparkles,
  Gauge,
  Eye,
  Film,
  Activity,
} from 'lucide-react';

type PreviewGiftId = 'crown' | 'car' | 'rocket' | 'yacht' | 'phoenix' | 'diamond' | 'lion' | 'universe';

interface TelemetryEntry {
  runId: string;
  giftId: PreviewGiftId;
  giftName: string;
  senderName: string;
  combo: number;
  source: 'direct' | 'queue';
  startedAtMs: number;
  completedAtMs?: number;
  durationMs?: number;
  onCompleteCount: number;
}

const EXISTING_PREVIEW_GIFTS: Array<{
  id: PreviewGiftId;
  name: string;
  icon: string;
  price: number;
  gradient: string;
}> = [
  { id: 'crown', name: 'Royal Crown', icon: '👑', price: 2500, gradient: 'from-amber-400 via-yellow-500 to-orange-500' },
  { id: 'diamond', name: 'Diamond Radiance', icon: '💎', price: 1000, gradient: 'from-sky-400 via-cyan-500 to-indigo-500' },
  { id: 'car', name: 'Neon Supercar', icon: '🏎️', price: 5000, gradient: 'from-emerald-400 via-sky-500 to-fuchsia-500' },
  { id: 'rocket', name: 'Space Rocket', icon: '🚀', price: 10000, gradient: 'from-sky-500 via-indigo-600 to-amber-500' },
  { id: 'yacht', name: 'Luxury Yacht', icon: '🛥️', price: 30000, gradient: 'from-teal-400 via-sky-500 to-indigo-600' },
  { id: 'phoenix', name: 'Fire Phoenix', icon: '🦅', price: 40000, gradient: 'from-amber-400 via-orange-500 to-rose-600' },
  { id: 'lion', name: 'Golden Lion', icon: '🦁', price: 20000, gradient: 'from-amber-500 via-yellow-500 to-orange-600' },
  { id: 'universe', name: 'Universe', icon: '🌌', price: 50000, gradient: 'from-indigo-500 via-purple-600 to-sky-500' },
];

export default function DevGiftPreviewLab() {
  const [senderName, setSenderName] = useState<string>('Lonkind');
  const [comboCount, setComboCount] = useState<number>(3);
  const [viewportMode, setViewportMode] = useState<'desktop' | 'ios' | 'android'>('desktop');
  const [backdropMode, setBackdropMode] = useState<'stream' | 'checkerboard'>('stream');

  // Interactive Mode & Quality Testing Controls
  const [modeOverride, setModeOverride] = useState<GiftAnimationsMode>('full');
  const [qualityOverride, setQualityOverride] = useState<GiftQualityPreference>('auto');

  // Custom Local/Compatible Transparent Video & Lottie Asset Tester (Zero Cloudflare)
  const [customWebmUrl, setCustomWebmUrl] = useState<string>('');
  const [customHevcUrl, setCustomHevcUrl] = useState<string>('');
  const [customStackedUrl, setCustomStackedUrl] = useState<string>('');
  const [customLottieUrl, setCustomLottieUrl] = useState<string>('');
  const [alphaMode, setAlphaMode] = useState<AlphaVideoMode>('native_alpha');

  const [directEvent, setDirectEvent] = useState<CinematicGiftStageEvent | null>(null);
  const [lastGiftId, setLastGiftId] = useState<PreviewGiftId>('yacht');
  const [activePhase, setActivePhase] = useState<ChoreographyAct>('entrance');
  const [fps, setFps] = useState<number>(60);
  const [cacheStats, setCacheStats] = useState(() => giftAssetCache.getStats());
  const [telemetry, setTelemetry] = useState<TelemetryEntry[]>([]);

  const { qualityProfile, osReducedMotion } = useGiftPlaybackPreferences({
    explicitModeOverride: modeOverride,
    explicitQualityOverride: qualityOverride,
  });

  const {
    activeGift: queuedActiveGift,
    queuedGifts,
    enqueueGift,
    completeActiveGift,
    resetGiftQueue,
    simulateSimultaneousBurst,
  } = useGiftQueueManager('lonkind-preview-studio');

  const queueRunStartRef = useRef<Record<string, number>>({});

  // Lightweight live FPS telemetry meter
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let lastSample = performance.now();
    const measure = (now: number) => {
      frames += 1;
      if (now - lastSample >= 750) {
        setFps(Math.min(120, Math.round((frames * 1000) / (now - lastSample))));
        setCacheStats(giftAssetCache.getStats());
        frames = 0;
        lastSample = now;
      }
      raf = requestAnimationFrame(measure);
    };
    raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  }, []);

  const triggerDirect = useCallback(
    (giftId: PreviewGiftId) => {
      resetGiftQueue();
      const meta = EXISTING_PREVIEW_GIFTS.find((g) => g.id === giftId) || EXISTING_PREVIEW_GIFTS[0];
      const runId = `preview_${giftId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setLastGiftId(giftId);
      setActivePhase('entrance');

      const eventObj: CinematicGiftStageEvent = {
        id: runId,
        giftId,
        giftName: meta.name,
        giftIcon: meta.icon,
        price: meta.price,
        senderName: senderName.trim() || 'Lonkind',
        combo: Math.max(1, comboCount),
        webmAlphaUrl: customWebmUrl.trim() || undefined,
        hevcAlphaUrl: customHevcUrl.trim() || undefined,
        videoUrl: customStackedUrl.trim() || undefined,
        alphaVideoMode: customStackedUrl.trim() ? alphaMode : undefined,
        lottieUrl: customLottieUrl.trim() || undefined,
      };
      setDirectEvent(eventObj);

      setTelemetry((prev) => [
        {
          runId,
          giftId,
          giftName: meta.name,
          senderName: eventObj.senderName,
          combo: eventObj.combo || 1,
          source: 'direct',
          startedAtMs: performance.now(),
          onCompleteCount: 0,
        },
        ...prev.slice(0, 11),
      ]);
    },
    [
      alphaMode,
      comboCount,
      customHevcUrl,
      customLottieUrl,
      customStackedUrl,
      customWebmUrl,
      resetGiftQueue,
      senderName,
    ]
  );

  const handleDirectComplete = useCallback((runId: string) => {
    const doneAt = performance.now();
    setTelemetry((prev) =>
      prev.map((t) =>
        t.runId === runId
          ? {
              ...t,
              completedAtMs: doneAt,
              durationMs: Math.round(doneAt - t.startedAtMs),
              onCompleteCount: t.onCompleteCount + 1,
            }
          : t
      )
    );
    setDirectEvent((cur) => (cur?.id === runId ? null : cur));
  }, []);

  const handleEnqueueSequence = useCallback(() => {
    setDirectEvent(null);
    resetGiftQueue();
    const seq: PreviewGiftId[] = ['crown', 'car', 'yacht'];
    seq.forEach((gid, idx) => {
      const cat = GIFT_CATALOG.find((g) => g.id === gid);
      const meta = EXISTING_PREVIEW_GIFTS.find((g) => g.id === gid)!;
      const item = enqueueGift({
        roomId: 'lonkind-preview-studio',
        gift: {
          id: gid,
          name: cat?.name || meta.name,
          icon: cat?.icon || meta.icon,
          price: cat?.price || meta.price,
          isSuper: true,
        },
        senderId: `seq_${idx}`,
        senderName: `${senderName.trim() || 'Lonkind'}_${idx + 1}`,
        quantity: idx + 1,
      });
      queueRunStartRef.current[item.queueId] = performance.now();
      setTelemetry((prev) => [
        {
          runId: item.queueId,
          giftId: gid,
          giftName: meta.name,
          senderName: item.displaySenderLabel,
          combo: item.combo,
          source: 'queue',
          startedAtMs: performance.now(),
          onCompleteCount: 0,
        },
        ...prev.slice(0, 11),
      ]);
    });
  }, [enqueueGift, resetGiftQueue, senderName]);

  const handleQueueBurstTest = useCallback(() => {
    setDirectEvent(null);
    const meta = EXISTING_PREVIEW_GIFTS.find((g) => g.id === lastGiftId) || EXISTING_PREVIEW_GIFTS[0];
    simulateSimultaneousBurst(
      { id: meta.id, name: meta.name, icon: meta.icon, price: meta.price, isSuper: true },
      25,
      'multi-viewer',
      senderName.trim() || 'Lonkind'
    );
  }, [lastGiftId, senderName, simulateSimultaneousBurst]);

  const handleQueueComplete = useCallback(
    (queueId: string) => {
      const doneAt = performance.now();
      setTelemetry((prev) =>
        prev.map((t) =>
          t.runId === queueId
            ? {
                ...t,
                completedAtMs: doneAt,
                durationMs: Math.round(doneAt - (queueRunStartRef.current[queueId] || t.startedAtMs)),
                onCompleteCount: t.onCompleteCount + 1,
              }
            : t
        )
      );
      completeActiveGift();
    },
    [completeActiveGift]
  );

  const frameClasses =
    viewportMode === 'ios'
      ? 'w-[390px] h-[680px] rounded-[40px] border-4 border-slate-700'
      : viewportMode === 'android'
      ? 'w-[412px] h-[700px] rounded-[34px] border-4 border-slate-700'
      : 'w-full h-[640px] rounded-3xl border border-white/15';

  const checkerboardBg =
    backdropMode === 'checkerboard'
      ? {
          backgroundImage:
            'linear-gradient(45deg, #1e293b 25%, transparent 25%), linear-gradient(-45deg, #1e293b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1e293b 75%), linear-gradient(-45deg, transparent 75%, #1e293b 75%)',
          backgroundSize: '28px 28px',
          backgroundPosition: '0 0, 0 14px, 14px -14px, -14px 0px',
          backgroundColor: '#0f172a',
        }
      : undefined;

  return (
    <div className="min-h-screen bg-[#070B14] text-white p-4 sm:p-6">
      <div data-live-gift-stage="active" className="hidden" aria-hidden="true" />

      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Studio Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl border border-amber-400/30 bg-slate-900/90 p-4 shadow-xl">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-black uppercase tracking-wider">
                Lonkind Lumina Cinema
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold">
                Zero Coin Cost • Existing Gifts Only
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              Animated Gift Preview &amp; Performance Studio
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Test 3-Act choreography, transparent alpha video formats, adaptive quality tiers, reduced motion, and queue coalescing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-slate-950 border border-white/10 p-1 text-xs">
              {(
                [
                  { id: 'desktop', label: 'Desktop', Icon: Monitor },
                  { id: 'ios', label: 'iOS', Icon: Smartphone },
                  { id: 'android', label: 'Android', Icon: Smartphone },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewportMode(id)}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold transition ${
                    viewportMode === id ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setBackdropMode((prev) => (prev === 'stream' ? 'checkerboard' : 'stream'))
              }
              className="px-3 py-2 rounded-xl border border-white/15 bg-slate-950 text-xs font-bold text-slate-200 hover:bg-white/10 transition flex items-center gap-1.5"
            >
              <Eye className="h-3.5 w-3.5 text-emerald-400" />
              {backdropMode === 'stream' ? 'Alpha Checkerboard' : 'Live Stream Backdrop'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Controls Column */}
          <div className="lg:col-span-5 space-y-4">
            {/* 1. Trigger Existing Gifts */}
            <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <Play className="h-3.5 w-3.5" />
                  1. Preview Existing Gifts
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerDirect(lastGiftId)}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold flex items-center gap-1"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Replay
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDirectEvent(null);
                      resetGiftQueue();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {EXISTING_PREVIEW_GIFTS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => triggerDirect(g.id)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl bg-gradient-to-r ${g.gradient} text-slate-950 font-black text-xs shadow hover:brightness-110 active:scale-95 transition`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span>{g.icon}</span>
                      <span>{g.name}</span>
                    </span>
                    <span className="text-[10px] bg-black/25 text-white px-1.5 py-0.5 rounded-full">
                      {g.price.toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="text-[11px] text-slate-300 space-y-1">
                  <span className="font-semibold">Sender Name</span>
                  <input
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="text-[11px] text-slate-300 space-y-1">
                  <span className="font-semibold">Combo Multiplier</span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={comboCount}
                    onChange={(e) => setComboCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
            </div>

            {/* 2. Adaptive Quality & Accessibility Controls */}
            <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-4 space-y-3">
              <h2 className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                <Gauge className="h-3.5 w-3.5" />
                2. Adaptive Quality &amp; Reduced Motion
              </h2>

              <div className="space-y-2">
                <p className="text-[11px] text-slate-400">
                  Motion Mode (OS reduced-motion: <strong>{osReducedMotion ? 'ON' : 'OFF'}</strong>)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['full', 'reduced', 'disabled'] as GiftAnimationsMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModeOverride(m)}
                      className={`py-1.5 rounded-lg border text-xs font-bold capitalize transition ${
                        modeOverride === m
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-slate-950 text-slate-400'
                      }`}
                    >
                      {m === 'full' ? 'Full Cinema' : m === 'reduced' ? 'Reduced' : 'Disabled'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] text-slate-400">
                  Quality Tier (Resolved: <strong className="uppercase text-sky-300">{qualityProfile.tier}</strong> • Max DPR {qualityProfile.maxDpr}x)
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['auto', 'high', 'balanced', 'lite'] as GiftQualityPreference[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQualityOverride(q)}
                      className={`py-1.5 rounded-lg border text-xs font-bold capitalize transition ${
                        qualityOverride === q
                          ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                          : 'border-white/10 bg-slate-950 text-slate-400'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 3. Transparent Video & Lottie Asset Tester (Local/Compatible URLs only) */}
            <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-4 space-y-2.5">
              <h2 className="text-xs font-black uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                <Film className="h-3.5 w-3.5" />
                3. Transparent Video &amp; Lottie Compatibility Tester
              </h2>
              <input
                placeholder="WebM VP9 Alpha URL (.webm)"
                value={customWebmUrl}
                onChange={(e) => setCustomWebmUrl(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white"
              />
              <input
                placeholder="Safari HEVC Alpha URL (.mov)"
                value={customHevcUrl}
                onChange={(e) => setCustomHevcUrl(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white"
              />
              <div className="flex gap-2">
                <input
                  placeholder="Dual-Track Stacked Alpha or MP4 URL"
                  value={customStackedUrl}
                  onChange={(e) => setCustomStackedUrl(e.target.value)}
                  className="flex-1 rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
                <select
                  value={alphaMode}
                  onChange={(e) => setAlphaMode(e.target.value as AlphaVideoMode)}
                  className="rounded-lg bg-slate-950 border border-white/15 px-2 py-1.5 text-xs text-white"
                >
                  <option value="stacked_alpha">Stacked Alpha</option>
                  <option value="native_alpha">Native Alpha</option>
                  <option value="luma_key">Luma Key</option>
                </select>
              </div>
              <input
                placeholder="Lottie JSON URL (.json)"
                value={customLottieUrl}
                onChange={(e) => setCustomLottieUrl(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white"
              />
            </div>

            {/* 4. Queue & Burst Coalescing Stress Test */}
            <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-black uppercase tracking-wider text-purple-400 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5" />
                  4. Queue &amp; Overlap Protection
                </h2>
                <span className="text-[11px] text-slate-400">
                  Queued: <strong>{queuedGifts.length}</strong>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleEnqueueSequence}
                  className="py-2 px-3 rounded-xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-bold text-xs hover:bg-indigo-500/30 transition"
                >
                  Queue 3 Gifts (Sequential)
                </button>
                <button
                  type="button"
                  onClick={handleQueueBurstTest}
                  className="py-2 px-3 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 font-bold text-xs hover:bg-amber-500/30 transition"
                >
                  Simulate x25 Burst Stack
                </button>
              </div>
            </div>
          </div>

          {/* Stage & Live Telemetry Column */}
          <div className="lg:col-span-7 space-y-4">
            {/* Live Diagnostics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl border border-white/10 bg-slate-900/90 p-3">
                <span className="text-[10px] uppercase text-slate-400 block">Frame Rate</span>
                <span className="text-base font-black text-emerald-400 flex items-center gap-1">
                  <Activity className="h-3.5 w-3.5" />
                  {fps} FPS
                </span>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/90 p-3">
                <span className="text-[10px] uppercase text-slate-400 block">3-Act Phase</span>
                <span className="text-base font-black text-amber-300 capitalize">{activePhase}</span>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/90 p-3">
                <span className="text-[10px] uppercase text-slate-400 block">LRU Cache</span>
                <span className="text-base font-black text-sky-300">
                  {cacheStats.entryCount}/{cacheStats.maxEntries}
                </span>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/90 p-3 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase text-slate-400 block">Cache Hits</span>
                  <span className="text-base font-black text-white">{cacheStats.hits}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    giftAssetCache.clear();
                    setCacheStats(giftAssetCache.getStats());
                  }}
                  className="text-[10px] px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-bold"
                >
                  Flush
                </button>
              </div>
            </div>

            {/* Preview Viewport Frame */}
            <div className="flex justify-center">
              <div
                style={checkerboardBg}
                className={`relative overflow-hidden shadow-2xl flex items-center justify-center ${frameClasses} ${
                  backdropMode === 'stream'
                    ? 'bg-gradient-to-b from-slate-900 via-slate-950 to-black'
                    : ''
                }`}
              >
                {backdropMode === 'stream' && (
                  <div className="text-center space-y-2 px-6 opacity-60 pointer-events-none select-none">
                    <Sparkles className="h-8 w-8 text-amber-400 mx-auto" />
                    <p className="text-sm font-bold text-white">Simulated Live Stream Stage</p>
                    <p className="text-xs text-slate-400">
                      Select any existing gift on the left to inspect smooth Entrance → Showcase → Exit transitions.
                    </p>
                  </div>
                )}

                {directEvent && (
                  <CinematicGiftStage
                    key={directEvent.id}
                    event={directEvent}
                    modeOverride={modeOverride}
                    qualityOverride={qualityOverride}
                    showDiagnosticsBadge={true}
                    onPhaseChange={(act) => setActivePhase(act)}
                    onComplete={() => handleDirectComplete(directEvent.id)}
                  />
                )}

                {!directEvent && queuedActiveGift && (
                  <CinematicGiftStage
                    key={queuedActiveGift.queueId}
                    event={{
                      id: queuedActiveGift.queueId,
                      giftId: queuedActiveGift.giftId,
                      giftName: queuedActiveGift.giftName,
                      giftIcon: queuedActiveGift.giftIcon,
                      price: queuedActiveGift.price,
                      senderName: queuedActiveGift.displaySenderLabel,
                      senderAvatar: queuedActiveGift.senderAvatar,
                      combo: queuedActiveGift.combo,
                    }}
                    modeOverride={modeOverride}
                    qualityOverride={qualityOverride}
                    showDiagnosticsBadge={true}
                    onPhaseChange={(act) => setActivePhase(act)}
                    onComplete={() => handleQueueComplete(queuedActiveGift.queueId)}
                  />
                )}
              </div>
            </div>

            {/* Playback Lifecycle Telemetry */}
            <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-4 space-y-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Playback &amp; Cleanup Telemetry
              </h3>
              {telemetry.length === 0 ? (
                <p className="text-xs text-slate-400">Trigger any preview to inspect lifecycle duration and single-fire cleanup.</p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {telemetry.map((t) => (
                    <div
                      key={t.runId}
                      className="flex items-center justify-between text-[11px] rounded-lg bg-slate-950/80 border border-white/5 px-3 py-1.5"
                    >
                      <span className="font-semibold text-white">
                        {t.giftName} x{t.combo}{' '}
                        <span className="text-slate-400 font-normal">({t.source})</span>
                      </span>
                      <span className="text-emerald-300 font-mono">
                        {t.durationMs ? `${t.durationMs}ms` : 'playing…'} • complete={t.onCompleteCount}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
