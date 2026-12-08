'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lottie as LottieReact } from 'lottie-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Volume2, VolumeX, X, Sparkles, EyeOff, Gauge } from 'lucide-react';
import {
  resolveGiftVisualSpec,
  type ChoreographyAct,
} from '@/lib/gift-animation-manifest';
import {
  useGiftPlaybackPreferences,
  type GiftAnimationsMode,
  type GiftQualityPreference,
} from '@/lib/gift-quality-profile';
import { giftAssetCache } from '@/lib/gift-asset-cache';
import { startGiftCinemaAudio } from '@/lib/gift-cinema-audio';
import { AlphaVideoLayer, type AlphaVideoMode } from './AlphaVideoLayer';
import { PhysicsGiftCanvas } from './PhysicsGiftCanvas';
import LuxuryYachtCinemaStage from './LuxuryYachtCinemaStage';
import RealisticCgiGiftStage from './RealisticCgiGiftStage';
import Phoenix3DGift from './Phoenix3DGift';
import UniverseGift from './UniverseGift';
import GoldenLionSvgGift from './GoldenLionSvgGift';

const CGI_GIFT_IMAGE_MAP: Record<string, string> = {
  diamond: '/gifts/cgi/diamond.jpg',
  crown: '/gifts/cgi/crown.jpg',
  car: '/gifts/cgi/car.jpg',
  neon_supercar: '/gifts/cgi/car.jpg',
  rocket: '/gifts/cgi/rocket.jpg',
  yacht: '/gifts/cgi/yacht.jpg',
  luxury_yacht: '/gifts/cgi/yacht.jpg',
  phoenix: '/gifts/cgi/phoenix.jpg',
};

const LottieAny = LottieReact as any;

export interface CinematicGiftStageEvent {
  id: string;
  giftId: string;
  giftName: string;
  giftIcon?: string;
  price?: number;
  senderName: string;
  senderAvatar?: string;
  combo?: number;
  /** Optional transparent-alpha video sources (WebM VP9 Alpha, HEVC .mov Alpha, or MP4/WebM) */
  webmAlphaUrl?: string;
  hevcAlphaUrl?: string;
  videoUrl?: string;
  alphaVideoMode?: AlphaVideoMode;
  /** Optional Lottie JSON URL or inline animation data */
  lottieUrl?: string;
  lottieData?: Record<string, unknown>;
}

export interface CinematicGiftStageProps {
  event: CinematicGiftStageEvent;
  onComplete: () => void;
  /** Optional explicit overrides (used by Preview Studio for side-by-side testing) */
  modeOverride?: GiftAnimationsMode;
  qualityOverride?: GiftQualityPreference;
  dataSaverMode?: boolean;
  settingsReduceMotion?: boolean;
  /** Callback for Preview Studio telemetry */
  onPhaseChange?: (act: ChoreographyAct, progress: number) => void;
  /** Whether to show a compact phase/tier badge (for Preview Studio) */
  showDiagnosticsBadge?: boolean;
}

/**
 * Lonkind Lumina Cinema — Unified Single-Stage Animated Gift Orchestrator
 * =======================================================================
 * - Enforces Accessibility (`full` | `reduced` | `disabled` + OS prefers-reduced-motion).
 * - Adapts automatically across `high` | `balanced` | `lite` quality tiers.
 * - Supports native WebM/HEVC alpha video, dual-track stacked alpha video, Lottie JSON (LRU cached),
 *   local 3D GLB (`phoenix`), original SVG/Universe renderers, and 3-Act Physics Canvas.
 * - Guarantees strictly ONE `onComplete()` call per playback lifecycle and full GPU/audio cleanup.
 * - Zero Cloudflare additions; zero financial/pricing logic changes.
 */
export default function CinematicGiftStage({
  event,
  onComplete,
  modeOverride,
  qualityOverride,
  dataSaverMode,
  settingsReduceMotion,
  onPhaseChange,
  showDiagnosticsBadge = false,
}: CinematicGiftStageProps) {
  const { preferences, effectiveMode, qualityProfile, updatePreferences } =
    useGiftPlaybackPreferences({
      dataSaverMode,
      settingsReduceMotion,
      explicitModeOverride: modeOverride,
      explicitQualityOverride: qualityOverride,
    });

  const spec = useMemo(
    () => resolveGiftVisualSpec(event.giftId, event.giftName),
    [event.giftId, event.giftName]
  );

  const [soundEnabled, setSoundEnabled] = useState<boolean>(preferences.soundEnabled);
  const [currentAct, setCurrentAct] = useState<ChoreographyAct>('entrance');
  const [lottieJson, setLottieJson] = useState<Record<string, unknown> | null>(
    event.lottieData || null
  );
  const [videoFailed, setVideoFailed] = useState<boolean>(false);

  const completedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finishOnce = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  useEffect(() => {
    setSoundEnabled(preferences.soundEnabled);
  }, [preferences.soundEnabled]);

  // Reset completion guard when a new event mounts
  useEffect(() => {
    completedRef.current = false;
    setVideoFailed(false);
    setCurrentAct('entrance');
  }, [event.id]);

  // MODE 1: DISABLED — immediately complete with zero fullscreen overlay
  useEffect(() => {
    if (effectiveMode === 'disabled') {
      const tid = window.setTimeout(finishOnce, 60);
      return () => clearTimeout(tid);
    }
  }, [effectiveMode, finishOnce]);

  // MODE 2: REDUCED MOTION — gentle non-flashing banner card (2.8s)
  useEffect(() => {
    if (effectiveMode !== 'reduced') return;
    const stopAudio = startGiftCinemaAudio({
      archetype: spec.archetype,
      durationMs: 2600,
      enabled: soundEnabled,
      reducedMotion: true,
    });
    const tid = window.setTimeout(finishOnce, 2800);
    return () => {
      clearTimeout(tid);
      stopAudio();
    };
  }, [effectiveMode, finishOnce, soundEnabled, spec.archetype]);

  // Cached Lottie JSON loader with AbortController cleanup
  useEffect(() => {
    if (effectiveMode !== 'full') return;
    if (event.lottieData) {
      setLottieJson(event.lottieData);
      return;
    }
    if (!event.lottieUrl) {
      setLottieJson(null);
      return;
    }
    const controller = new AbortController();
    giftAssetCache
      .loadLottieJson(event.lottieUrl, controller.signal)
      .then((json) => {
        if (!controller.signal.aborted && json) setLottieJson(json);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [effectiveMode, event.lottieData, event.lottieUrl]);

  // Determine which full-cinema visual layer renders (no Cloudflare additions!)
  const normalizedId = String(event.giftId || '').toLowerCase();
  const hasTransparentVideo =
    !videoFailed &&
    qualityProfile.allowAlphaVideo &&
    Boolean(event.webmAlphaUrl || event.hevcAlphaUrl || event.videoUrl);

  const useNativeThreePhoenix =
    effectiveMode === 'full' &&
    normalizedId === 'phoenix' &&
    qualityProfile.allowHeavy3DGlb &&
    !hasTransparentVideo &&
    !lottieJson;

  const useNativeUniverse =
    effectiveMode === 'full' &&
    normalizedId === 'universe' &&
    qualityProfile.tier !== 'lite' &&
    !hasTransparentVideo &&
    !lottieJson;

  const useNativeGoldenLion =
    effectiveMode === 'full' &&
    (normalizedId === 'lion' || normalizedId === 'majestic_lion') &&
    !hasTransparentVideo &&
    !lottieJson;

  const useSignatureLuxuryYacht =
    effectiveMode === 'full' &&
    spec.archetype === 'bioluminescent_voyage' &&
    !hasTransparentVideo &&
    !lottieJson;

  const cgiImageSrc = CGI_GIFT_IMAGE_MAP[normalizedId];
  const useRealisticCgiStage =
    effectiveMode === 'full' &&
    Boolean(cgiImageSrc) &&
    !useSignatureLuxuryYacht &&
    !useNativeThreePhoenix &&
    !useNativeUniverse &&
    !useNativeGoldenLion &&
    !hasTransparentVideo &&
    !lottieJson;

  const delegatesToSpecializedRenderer =
    useNativeThreePhoenix ||
    useNativeUniverse ||
    useNativeGoldenLion;

  // Synthesized Lonkind Cinema Audio for unified Physics/AlphaVideo/Lottie playback
  useEffect(() => {
    if (effectiveMode !== 'full' || delegatesToSpecializedRenderer) return;
    const stopAudio = startGiftCinemaAudio({
      archetype: spec.archetype,
      durationMs: spec.acts.totalDurationMs,
      enabled: soundEnabled,
      reducedMotion: false,
    });
    return () => stopAudio();
  }, [
    effectiveMode,
    delegatesToSpecializedRenderer,
    soundEnabled,
    spec.archetype,
    spec.acts.totalDurationMs,
  ]);

  // Safety timeout guard so the stage lock can NEVER hang indefinitely
  useEffect(() => {
    if (effectiveMode !== 'full') return;
    const maxSafetyMs = Math.max(spec.acts.totalDurationMs + 2800, 10500);
    const safety = window.setTimeout(finishOnce, maxSafetyMs);
    return () => clearTimeout(safety);
  }, [effectiveMode, finishOnce, spec.acts.totalDurationMs]);

  const handlePhase = useCallback(
    (act: ChoreographyAct, progress: number) => {
      setCurrentAct(act);
      onPhaseChange?.(act, progress);
    },
    [onPhaseChange]
  );

  if (effectiveMode === 'disabled') {
    return null;
  }

  // ── REDUCED MOTION PRESENTATION (Accessible, Zero Flashing / Zero Shake) ──
  if (effectiveMode === 'reduced') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-0 top-20 z-50 flex justify-center px-4 pointer-events-none"
      >
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-amber-400/40 bg-slate-950/92 backdrop-blur-xl px-4 py-3 shadow-2xl max-w-md w-full">
          <Avatar className="h-10 w-10 border-2 border-amber-400/80 shrink-0">
            <AvatarImage src={event.senderAvatar} alt={event.senderName} />
            <AvatarFallback className="bg-amber-500/20 text-amber-200 font-bold text-xs">
              {event.senderName?.charAt(0) || 'L'}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-white truncate">
              {event.senderName}
              {(event.combo || 1) > 1 && (
                <span className="ml-2 inline-block rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                  x{event.combo}
                </span>
              )}
            </p>
            <p className="text-xs text-amber-200 truncate">
              Sent {event.giftIcon ? `${event.giftIcon} ` : ''}
              <strong>{event.giftName}</strong>
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">Reduced Motion Mode</p>
          </div>
          <button
            type="button"
            onClick={finishOnce}
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Dismiss gift notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // ── FULL CINEMA: SPECIALIZED EXISTING RENDERERS (WITH ADAPTIVE QUALITY) ──
  if (useNativeThreePhoenix) {
    return (
      <Phoenix3DGift
        senderName={event.senderName}
        senderAvatar={event.senderAvatar}
        combo={event.combo || 1}
        muted={!soundEnabled}
        maxDpr={qualityProfile.maxDpr}
        particleScale={qualityProfile.particleScale}
        onComplete={finishOnce}
      />
    );
  }

  if (useNativeUniverse) {
    return (
      <UniverseGift
        senderName={event.senderName}
        senderAvatar={event.senderAvatar}
        combo={event.combo || 1}
        qualityTier={qualityProfile.tier === 'high' ? 'high' : 'medium'}
        onComplete={finishOnce}
      />
    );
  }

  if (useNativeGoldenLion) {
    return (
      <GoldenLionSvgGift
        senderName={event.senderName}
        senderAvatar={event.senderAvatar}
        combo={event.combo || 1}
        onComplete={finishOnce}
      />
    );
  }

  // ── FULL CINEMA: UNIFIED LONKIND LUMINA REALISTIC CGI + SIGNATURE YACHT + PHYSICS + ALPHA VIDEO ──
  const stageOpacityClass =
    currentAct === 'exit' ? 'opacity-0 scale-105' : 'opacity-100 scale-100';

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none overflow-hidden select-none flex flex-col justify-between"
      aria-live="polite"
    >
      {/* Layer 1: Signature Luxury Yacht (Slow-Play -> Speed-Out + Signature Hull + Party Crowd) OR Realistic 3D CGI Stage OR Physics Canvas */}
      {useSignatureLuxuryYacht ? (
        <LuxuryYachtCinemaStage
          senderName={event.senderName}
          combo={event.combo || 1}
          durationMs={spec.acts.totalDurationMs}
          quality={qualityProfile}
          reducedMotion={false}
          onPhaseChange={handlePhase}
          onComplete={finishOnce}
        />
      ) : useRealisticCgiStage && cgiImageSrc ? (
        <RealisticCgiGiftStage
          giftId={normalizedId}
          imageSrc={cgiImageSrc}
          spec={spec}
          combo={event.combo || 1}
          quality={qualityProfile}
          reducedMotion={false}
          onPhaseChange={handlePhase}
          onComplete={finishOnce}
        />
      ) : (
        <PhysicsGiftCanvas
          spec={spec}
          quality={qualityProfile}
          combo={event.combo || 1}
          onPhaseChange={handlePhase}
          onComplete={finishOnce}
        />
      )}

      {/* Layer 2: Transparent-Background Video (Native VP9/HEVC Alpha or Dual-Track Stacked Alpha) */}
      {hasTransparentVideo && (
        <div
          className={`absolute inset-0 z-20 flex items-center justify-center pointer-events-none transition-all duration-700 ${stageOpacityClass}`}
        >
          <AlphaVideoLayer
            webmAlphaUrl={event.webmAlphaUrl}
            hevcAlphaUrl={event.hevcAlphaUrl}
            videoUrl={event.videoUrl}
            mode={event.alphaVideoMode}
            maxDpr={qualityProfile.maxDpr}
            allowCache={qualityProfile.allowPrefetch}
            muted={!soundEnabled}
            loop={false}
            className="w-full h-full max-w-4xl max-h-[82vh]"
            onError={() => setVideoFailed(true)}
          />
        </div>
      )}

      {/* Layer 3: Cached Lottie Vector Animation Overlay */}
      {lottieJson && (
        <div
          className={`absolute inset-0 z-30 flex items-center justify-center pointer-events-none transition-all duration-700 ${stageOpacityClass}`}
        >
          <div className="w-full h-full max-w-2xl max-h-[70vh]">
            <LottieAny
              animationData={lottieJson}
              loop={true}
              autoplay={true}
              style={{ width: '100%', height: '100%' }}
            />
          </div>
        </div>
      )}

      {/* Top Safe-Zone Banner + Instant Accessibility & Audio Controls */}
      <div className="relative z-40 w-full max-w-5xl mx-auto pt-14 px-4 flex items-center justify-between gap-2 pointer-events-auto">
        <div
          className={`flex items-center gap-3 bg-slate-950/88 backdrop-blur-xl border border-amber-400/50 rounded-full pl-2 pr-4 py-1.5 shadow-[0_0_28px_rgba(245,196,81,0.32)] transition-all duration-500 ${
            currentAct === 'exit' ? 'opacity-0 -translate-y-2' : 'opacity-100 translate-y-0'
          }`}
        >
          <Avatar className="h-9 w-9 border-2 border-amber-400 shadow-md">
            <AvatarImage src={event.senderAvatar} alt={event.senderName} />
            <AvatarFallback className="bg-gradient-to-tr from-emerald-600 to-sky-600 text-white font-black text-xs">
              {event.senderName ? event.senderName.charAt(0) : 'L'}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col">
            <span className="text-xs sm:text-sm font-black text-white leading-tight">
              {event.senderName}
            </span>
            <span className="text-[11px] font-semibold text-amber-300 leading-tight">
              Sent <strong className="text-white">{event.giftName}</strong>{' '}
              {event.giftIcon || ''}
            </span>
          </div>
          {(event.combo || 1) > 1 && (
            <div className="ml-1 bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-300 text-slate-950 font-black text-xs px-2.5 py-0.5 rounded-full shadow">
              x{event.combo}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {showDiagnosticsBadge && (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-slate-950/85 border border-emerald-400/40 px-2.5 py-1 text-[10px] font-bold text-emerald-300 uppercase tracking-wider">
              <Gauge className="h-3 w-3" />
              {qualityProfile.tier} • {currentAct}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              const nextSound = !soundEnabled;
              setSoundEnabled(nextSound);
              updatePreferences({ soundEnabled: nextSound });
            }}
            className="p-2 rounded-full bg-slate-950/80 border border-white/20 text-white hover:bg-white/15 backdrop-blur-md transition-colors"
            title={soundEnabled ? 'Mute gift sound' : 'Unmute gift sound'}
            aria-label={soundEnabled ? 'Mute gift sound' : 'Unmute gift sound'}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-amber-300" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              updatePreferences({ animationsMode: 'reduced' });
              finishOnce();
            }}
            className="p-2 rounded-full bg-slate-950/80 border border-white/20 text-slate-200 hover:bg-white/15 backdrop-blur-md transition-colors"
            title="Switch to Reduced Motion"
            aria-label="Switch to Reduced Motion"
          >
            <EyeOff className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={finishOnce}
            className="p-2 rounded-full bg-slate-950/80 border border-white/20 text-slate-300 hover:text-white hover:bg-rose-500/20 backdrop-blur-md transition-colors"
            title="Dismiss animation"
            aria-label="Dismiss animation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Subtle Bottom Brand Signature Pill */}
      <div className="relative z-40 pb-6 flex justify-center pointer-events-none">
        <div
          className={`inline-flex items-center gap-1.5 rounded-full bg-slate-950/70 border border-white/15 px-3 py-1 text-[10px] font-semibold tracking-wider uppercase text-slate-200 transition-opacity duration-500 ${
            currentAct === 'showcase' ? 'opacity-85' : 'opacity-0'
          }`}
        >
          <Sparkles className="h-3 w-3 text-amber-300" />
          Lonkind Cinema • {spec.displayName}
        </div>
      </div>
    </div>
  );
}
