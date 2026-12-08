'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { AdaptiveQualityProfile } from '@/lib/gift-quality-profile';
import type { ChoreographyAct } from '@/lib/gift-animation-manifest';

export interface LuxuryYachtCinemaStageProps {
  senderName: string;
  combo?: number;
  durationMs?: number;
  quality: AdaptiveQualityProfile;
  reducedMotion?: boolean;
  onPhaseChange?: (act: ChoreographyAct, progress: number) => void;
  onComplete: () => void;
}

const DECK_SHOUTS = [
  { text: 'WOOHOO! 🎉', offset: 0.24, xBias: -0.22 },
  { text: 'LONKIND VIP! 🥂', offset: 0.34, xBias: 0.04 },
  { text: "LET'S GO! 🔥", offset: 0.46, xBias: 0.24 },
  { text: 'PARTY DECK! 💃', offset: 0.58, xBias: -0.1 },
  { text: 'BIG ENERGY! ⚡', offset: 0.68, xBias: 0.16 },
];

/**
 * Lonkind Signature Luxury Yacht Cinema Stage
 * ===========================================
 * Exact 3-Act Slow-Play -> Speed-Out Choreography:
 *   1. Entrance (0% - 22%): Cruises smoothly onto screen carving glowing cyan/gold ocean waves.
 *   2. Slow-Play Center Showcase (22% - 78%): Slows down right across center screen while
 *      the glowing gold "LONKIND" + sender signature nameplate shines on the hull, animated
 *      crowd silhouettes dance & shout on deck under sweeping spotlights, and fireworks burst.
 *   3. Speed-Out Exit (78% - 100%): Engines surge with turbo wake spray and the yacht
 *      accelerates cleanly off the right edge of the screen.
 */
export default function LuxuryYachtCinemaStage({
  senderName,
  combo = 1,
  durationMs = 6400,
  quality,
  reducedMotion = false,
  onPhaseChange,
  onComplete,
}: LuxuryYachtCinemaStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const yachtWrapRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const [activeShoutIdx, setActiveShoutIdx] = useState<number>(-1);
  const [actLabel, setActLabel] = useState<ChoreographyAct>('entrance');

  const signaturePlate = senderName
    ? `LONKIND • ${senderName.slice(0, 14).toUpperCase()}`
    : 'LONKIND VIP';

  useEffect(() => {
    let rafId = 0;
    let completed = false;
    let lastAct: ChoreographyAct | null = null;
    let lastShout = -1;
    const startMs = performance.now();
    const totalMs = Math.max(3200, durationMs);

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true }) || null;
    let cssW = window.innerWidth;
    let cssH = window.innerHeight;
    let dpr = Math.min(quality.maxDpr, window.devicePixelRatio || 1);

    const syncSize = () => {
      if (!canvas) return;
      cssW = Math.max(1, canvas.clientWidth || window.innerWidth);
      cssH = Math.max(1, canvas.clientHeight || window.innerHeight);
      dpr = Math.min(quality.maxDpr, window.devicePixelRatio || 1);
      const nextW = Math.floor(cssW * dpr);
      const nextH = Math.floor(cssH * dpr);
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
    };
    syncSize();
    window.addEventListener('resize', syncSize);

    // Pre-allocate ocean spray, fireworks & champagne sparkle particles
    const maxParticles = Math.max(24, Math.round(95 * quality.particleScale));
    const particles: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      color: string;
      life: number;
      maxLife: number;
      kind: 'spray' | 'firework' | 'streak';
    }> = [];

    const spawnFireworkBurst = (bx: number, by: number) => {
      const palette = ['#FDE047', '#38BDF8', '#10E8B5', '#F472B6', '#FFFFFF'];
      const count = quality.tier === 'lite' ? 10 : 20;
      for (let i = 0; i < count; i++) {
        if (particles.length >= maxParticles) break;
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.25;
        const spd = 90 + Math.random() * 170;
        particles.push({
          x: bx,
          y: by,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 35,
          size: 2.2 + Math.random() * 2.8,
          color: palette[i % palette.length],
          life: 0,
          maxLife: 0.75 + Math.random() * 0.55,
          kind: 'firework',
        });
      }
    };

    let lastFrameMs = startMs;
    let fireworkStage = 0;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;
      const elapsed = nowMs - startMs;
      const p = Math.min(1, elapsed / totalMs);
      const tSec = elapsed / 1000;

      // Exact 3-Act Velocity Profile:
      // Act 1 (0..0.22): Fast smooth cruise onto center-left (-55vw -> -6vw)
      // Act 2 (0.22..0.78): Cinematic SLOW-PLAY glide across center (-6vw -> +6vw)
      // Act 3 (0.78..1.00): Smooth SPEED-OUT acceleration off right edge (+6vw -> +125vw)
      let xVw = 0;
      let scale = 1;
      let tiltDeg = 0;
      let opacity = 1;
      let currentAct: ChoreographyAct = 'showcase';

      if (reducedMotion) {
        xVw = 0;
        scale = 1;
        opacity = p < 0.12 ? p / 0.12 : p > 0.88 ? (1 - p) / 0.12 : 1;
        currentAct = p < 0.18 ? 'entrance' : p > 0.82 ? 'exit' : 'showcase';
      } else if (p < 0.22) {
        currentAct = 'entrance';
        const u = p / 0.22;
        const easeOut = 1 - Math.pow(1 - u, 3);
        xVw = -58 + 52 * easeOut; // -58vw -> -6vw
        scale = 0.86 + 0.14 * easeOut;
        tiltDeg = (1 - easeOut) * -2.2;
        opacity = Math.min(1, u * 2.2);
      } else if (p <= 0.78) {
        currentAct = 'showcase';
        const u = (p - 0.22) / 0.56;
        // Slow-play luxury cruise right across center screen!
        xVw = -6 + 12 * u; // gentle slow glide -6vw -> +6vw
        scale = 1 + Math.sin(u * Math.PI) * 0.06;
        tiltDeg = Math.sin(tSec * 2.6) * 1.15;
        opacity = 1;
      } else {
        currentAct = 'exit';
        const u = (p - 0.78) / 0.22;
        // Speeds a little -> rockets smoothly out of the right side of the screen!
        const easeIn = Math.pow(u, 2.35);
        xVw = 6 + 122 * easeIn; // +6vw -> +128vw
        scale = 1.02 - 0.08 * easeIn;
        tiltDeg = -2.6 * easeIn; // Nose lifts slightly on throttle boost!
        opacity = Math.max(0, 1 - Math.pow(u, 3.2));
      }

      if (currentAct !== lastAct) {
        lastAct = currentAct;
        setActLabel(currentAct);
        onPhaseChangeRef.current?.(currentAct, p);
      }

      // Trigger celebratory deck shouts during slow-play
      let matchedShout = -1;
      for (let i = 0; i < DECK_SHOUTS.length; i++) {
        if (p >= DECK_SHOUTS[i].offset && p < DECK_SHOUTS[i].offset + 0.16) {
          matchedShout = i;
        }
      }
      if (matchedShout !== lastShout) {
        lastShout = matchedShout;
        setActiveShoutIdx(matchedShout);
      }

      // Update yacht DOM transform directly (zero React re-renders at 60fps!)
      const bobPx = reducedMotion ? 0 : Math.sin(tSec * 3.1) * 5;
      if (yachtWrapRef.current) {
        yachtWrapRef.current.style.transform = `translate3d(${xVw}vw, ${bobPx}px, 0) scale(${scale}) rotate(${tiltDeg}deg)`;
        yachtWrapRef.current.style.opacity = String(opacity);
      }

      // Draw dynamic bioluminescent ocean waves, party spotlights, wake spray & fireworks on canvas
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const yachtCenterX = cssW * 0.5 + (xVw / 100) * cssW;
        const waterY = cssH * 0.67;

        // 1. Celebratory party spotlights sweeping upwards during slow-play
        if (!reducedMotion && p > 0.14 && p < 0.9) {
          const beamAlpha = Math.min(0.28, opacity * 0.26);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const beamColors = ['rgba(250, 204, 21, 0.35)', 'rgba(56, 189, 248, 0.32)', 'rgba(16, 232, 181, 0.28)'];
          for (let b = 0; b < 3; b++) {
            const originX = yachtCenterX + (b - 1) * Math.min(110, cssW * 0.14);
            const angle = Math.sin(tSec * (2.4 + b * 0.55) + b * 1.7) * 0.42 - Math.PI / 2;
            const len = cssH * 0.58;
            const spread = 0.14;
            const grad = ctx.createLinearGradient(originX, waterY - 40, originX + Math.cos(angle) * len, waterY - 40 + Math.sin(angle) * len);
            grad.addColorStop(0, beamColors[b]);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.globalAlpha = beamAlpha;
            ctx.beginPath();
            ctx.moveTo(originX, waterY - 36);
            ctx.lineTo(originX + Math.cos(angle - spread) * len, waterY - 36 + Math.sin(angle - spread) * len);
            ctx.lineTo(originX + Math.cos(angle + spread) * len, waterY - 36 + Math.sin(angle + spread) * len);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }

        // 2. Bioluminescent cyan-gold water ribbon & shimmering wake under the yacht
        const waveAlpha = opacity * 0.85;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let layer = 0; layer < 2; layer++) {
          ctx.beginPath();
          const yBase = waterY + layer * 14;
          for (let sx = 0; sx <= cssW; sx += 18) {
            const distFromBoat = Math.abs(sx - yachtCenterX);
            const nearBoatBoost = Math.max(0, 1 - distFromBoat / (cssW * 0.45));
            const wy =
              yBase +
              Math.sin(sx * 0.022 - tSec * (layer === 0 ? 5.2 : 3.6) + layer) * (4 + nearBoatBoost * 7);
            if (sx === 0) ctx.moveTo(sx, wy);
            else ctx.lineTo(sx, wy);
          }
          ctx.strokeStyle = layer === 0 ? `rgba(56, 189, 248, ${waveAlpha * 0.65})` : `rgba(250, 204, 21, ${waveAlpha * 0.42})`;
          ctx.lineWidth = layer === 0 ? 3 : 2;
          ctx.stroke();
        }
        ctx.restore();

        // 3. Trigger champagne fireworks in the night sky during slow-play
        if (!reducedMotion) {
          if (p > 0.25 && fireworkStage < 1) {
            fireworkStage = 1;
            spawnFireworkBurst(cssW * 0.28, cssH * 0.28);
          }
          if (p > 0.44 && fireworkStage < 2) {
            fireworkStage = 2;
            spawnFireworkBurst(cssW * 0.72, cssH * 0.24);
          }
          if (p > 0.62 && fireworkStage < 3) {
            fireworkStage = 3;
            spawnFireworkBurst(cssW * 0.5, cssH * 0.22);
          }

          // Continuous glowing wake spray + exit speed-streaks behind the stern
          const sprayRate = currentAct === 'exit' ? 4 : 2;
          for (let s = 0; s < sprayRate; s++) {
            if (particles.length < maxParticles) {
              particles.push({
                x: yachtCenterX - Math.min(130, cssW * 0.2) + (Math.random() - 0.5) * 35,
                y: waterY - 4 + (Math.random() - 0.5) * 14,
                vx: -(currentAct === 'exit' ? 280 : 95) - Math.random() * 110,
                vy: -25 - Math.random() * 55,
                size: currentAct === 'exit' ? 3.4 : 2.4,
                color: Math.random() < 0.35 ? '#FDE047' : '#38BDF8',
                life: 0,
                maxLife: 0.45 + Math.random() * 0.4,
                kind: currentAct === 'exit' ? 'streak' : 'spray',
              });
            }
          }
        }

        // 4. Advance & render particles
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = particles.length - 1; i >= 0; i--) {
          const pt = particles[i];
          pt.life += dt;
          if (pt.life >= pt.maxLife) {
            particles.splice(i, 1);
            continue;
          }
          pt.vy += (pt.kind === 'firework' ? 140 : 120) * dt;
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          const fade = Math.max(0, 1 - pt.life / pt.maxLife) * opacity;
          ctx.globalAlpha = fade;
          ctx.fillStyle = pt.color;
          ctx.strokeStyle = pt.color;
          if (pt.kind === 'streak') {
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(pt.x + 26, pt.y);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
        ctx.restore();
      }

      if (p >= 1) {
        if (!completed) {
          completed = true;
          onCompleteRef.current();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncSize);
    };
  }, [durationMs, quality.maxDpr, quality.particleScale, quality.tier, reducedMotion]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[45] overflow-hidden select-none">
      {/* Dynamic ocean waves, party spotlights, wake spray & fireworks */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />

      {/* Center Yacht Vessel Assembly (Slow-play center cruise -> Speed-out exit) */}
      <div className="absolute inset-0 flex items-center justify-center pt-16 sm:pt-20">
        <div
          ref={yachtWrapRef}
          className="relative w-[88vw] max-w-[540px] will-change-transform"
          style={{ opacity: 0 }}
        >
          {/* Celebratory Crowd Shouts Rising from the Party Deck */}
          {activeShoutIdx >= 0 && DECK_SHOUTS[activeShoutIdx] && (
            <div
              key={activeShoutIdx}
              style={{
                left: `${50 + DECK_SHOUTS[activeShoutIdx].xBias * 100}%`,
              }}
              className="absolute -top-8 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-cyan-300 text-slate-950 font-black text-xs sm:text-sm shadow-[0_0_24px_rgba(250,204,21,0.85)] animate-bounce whitespace-nowrap"
            >
              {DECK_SHOUTS[activeShoutIdx].text}
            </div>
          )}

          {/* Animated Dancing Crowd Silhouettes on Upper Deck (pulsing with party beat) */}
          <div className="absolute top-[22%] left-[24%] right-[24%] z-10 flex items-end justify-around pointer-events-none">
            {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                className="flex flex-col items-center animate-bounce"
                style={{
                  animationDuration: `${0.46 + (idx % 3) * 0.14}s`,
                  animationDelay: `${idx * 0.08}s`,
                }}
              >
                <span className="h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full bg-amber-300 shadow-[0_0_8px_#FDE047]" />
                <span className="w-1.5 sm:w-2 h-2.5 sm:h-3.5 rounded-t-full bg-gradient-to-b from-amber-200/90 to-cyan-300/60 mt-0.5" />
              </div>
            ))}
          </div>

          {/* Photorealistic 3D CGI Luxury Yacht Render (Pure-black screen composited with radial feather) */}
          <div
            className="relative w-full aspect-[16/10] flex items-center justify-center"
            style={{
              WebkitMaskImage:
                'radial-gradient(ellipse 84% 78% at 50% 52%, #000 58%, rgba(0,0,0,0.6) 78%, transparent 100%)',
              maskImage:
                'radial-gradient(ellipse 84% 78% at 50% 52%, #000 58%, rgba(0,0,0,0.6) 78%, transparent 100%)',
            }}
          >
            <img
              src="/gifts/cgi/yacht.jpg"
              alt="Lonkind Luxury Yacht"
              className="w-full h-full object-contain mix-blend-screen drop-shadow-[0_14px_38px_rgba(56,189,248,0.55)]"
            />
          </div>

          {/* Signature Embossed Gold Nameplate Mounted Right on the Yacht Hull */}
          <div className="absolute bottom-[25%] left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-gradient-to-r from-slate-950/90 via-amber-950/85 to-slate-950/90 border border-amber-300/80 shadow-[0_0_22px_rgba(250,204,21,0.75)] backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-300 animate-ping" />
            <span className="text-[10px] sm:text-xs font-black tracking-[0.18em] bg-gradient-to-r from-amber-200 via-yellow-300 to-amber-100 bg-clip-text text-transparent whitespace-nowrap">
              {signaturePlate}
            </span>
            {combo > 1 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                x{combo}
              </span>
            )}
          </div>

          {/* Subtle Speed-Out Boost Tag */}
          {actLabel === 'exit' && (
            <div className="absolute -bottom-2 left-[12%] text-[10px] font-black uppercase tracking-widest text-cyan-300/90 drop-shadow">
              FULL THROTTLE 🌊⚡
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
