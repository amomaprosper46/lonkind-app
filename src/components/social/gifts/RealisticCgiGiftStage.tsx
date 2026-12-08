'use client';

import React, { useEffect, useRef } from 'react';
import type { AdaptiveQualityProfile } from '@/lib/gift-quality-profile';
import type { ChoreographyAct, GiftVisualSpec } from '@/lib/gift-animation-manifest';

export interface RealisticCgiGiftStageProps {
  giftId: string;
  imageSrc: string;
  spec: GiftVisualSpec;
  combo?: number;
  quality: AdaptiveQualityProfile;
  reducedMotion?: boolean;
  onPhaseChange?: (act: ChoreographyAct, progress: number) => void;
  onComplete: () => void;
}

/**
 * Lonkind Lumina Realistic 3D CGI Stage + Option C Interactive Screen FX
 * ======================================================================
 * Composites photorealistic 3D CGI gift artwork seamlessly over the live broadcast
 * (pure-black screen blend + soft radial edge feather) with bespoke 3-Act kinetic
 * choreography per gift:
 *  - Supercar: drifts in from left -> slow rev showcase -> speeds out right
 *  - Rocket: ignites from bottom -> orbital hover slow-play -> blasts off upward
 *  - Crown: descends from top with a golden Host Spotlight Beam -> regal float -> dissolves
 *  - Diamond: bursts with prismatic rays across the live room -> faceted showcase -> shimmer exit
 *  - Phoenix: fiery winged sweep across center screen -> blazing showcase -> ember ascent
 */
export default function RealisticCgiGiftStage({
  giftId,
  imageSrc,
  spec,
  combo = 1,
  quality,
  reducedMotion = false,
  onPhaseChange,
  onComplete,
}: RealisticCgiGiftStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;

  useEffect(() => {
    let rafId = 0;
    let completed = false;
    let lastAct: ChoreographyAct | null = null;
    const startMs = performance.now();
    const totalMs = Math.max(3000, spec.acts.totalDurationMs);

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

    const maxParticles = Math.max(18, Math.round(spec.baseParticleCount * quality.particleScale));
    const particles: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      color: string;
      life: number;
      maxLife: number;
    }> = [];

    const spawnBurst = (ox: number, oy: number, count: number, speed = 240) => {
      for (let i = 0; i < count; i++) {
        if (particles.length >= maxParticles) break;
        const ang = Math.random() * Math.PI * 2;
        const spd = (0.35 + Math.random() * 0.85) * speed;
        particles.push({
          x: ox + (Math.random() - 0.5) * 30,
          y: oy + (Math.random() - 0.5) * 30,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 2 + Math.random() * 3.8,
          color: spec.palette[i % spec.palette.length],
          life: 0,
          maxLife: 0.7 + Math.random() * 0.75,
        });
      }
    };

    let lastFrameMs = startMs;
    let impactSpawned = false;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;
      const elapsed = nowMs - startMs;
      const p = Math.min(1, elapsed / totalMs);
      const tSec = elapsed / 1000;

      const currentAct: ChoreographyAct =
        p < spec.acts.entranceEnd ? 'entrance' : p <= spec.acts.showcaseEnd ? 'showcase' : 'exit';

      if (currentAct !== lastAct) {
        lastAct = currentAct;
        onPhaseChangeRef.current?.(currentAct, p);
      }

      let txVw = 0;
      let tyVh = 0;
      let scale = 1;
      let rotDeg = 0;
      let opacity = 1;

      if (reducedMotion) {
        opacity = p < 0.14 ? p / 0.14 : p > 0.84 ? (1 - p) / 0.16 : 1;
      } else if (spec.archetype === 'hyper_velocity') {
        // Supercar: fast drift in from left -> slow rev center showcase -> turbo speed-out right
        if (p < 0.22) {
          const u = 1 - Math.pow(1 - p / 0.22, 3);
          txVw = -65 + 61 * u;
          tyVh = 10;
          scale = 0.85 + 0.18 * u;
          rotDeg = -4 * (1 - u);
          opacity = Math.min(1, (p / 0.22) * 2.5);
        } else if (p <= 0.78) {
          const u = (p - 0.22) / 0.56;
          txVw = -4 + 8 * u;
          tyVh = 10 + Math.sin(tSec * 14) * 0.45; // Subtle engine idle rumble
          scale = 1.03 + Math.sin(u * Math.PI) * 0.05;
        } else {
          const u = Math.pow((p - 0.78) / 0.22, 2.4);
          txVw = 4 + 125 * u;
          tyVh = 10;
          scale = 1.04 - 0.1 * u;
          rotDeg = -2.5 * u;
          opacity = Math.max(0, 1 - Math.pow((p - 0.78) / 0.22, 3));
        }
      } else if (spec.archetype === 'orbital_launch') {
        // Space Rocket: ignites from bottom -> slow orbital hover -> blasts straight up off-screen
        if (p < 0.24) {
          const u = 1 - Math.pow(1 - p / 0.24, 3);
          tyVh = 55 - 57 * u;
          txVw = Math.sin(tSec * 28) * 0.5; // Ignition rumble
          scale = 0.82 + 0.2 * u;
          opacity = Math.min(1, (p / 0.24) * 2.2);
        } else if (p <= 0.76) {
          const u = (p - 0.24) / 0.52;
          tyVh = -2 - 5 * u + Math.sin(tSec * 5) * 1.1;
          txVw = Math.sin(tSec * 18) * 0.25;
          scale = 1.02 + Math.sin(u * Math.PI) * 0.06;
        } else {
          const u = Math.pow((p - 0.76) / 0.24, 2.5);
          tyVh = -7 - 95 * u;
          scale = 1.06 - 0.25 * u;
          opacity = Math.max(0, 1 - Math.pow((p - 0.76) / 0.24, 2.6));
        }
      } else if (spec.archetype === 'sovereign_crown') {
        // Royal Crown: descends majestically over top-center with Host Spotlight Beam
        if (p < 0.22) {
          const u = 1 - Math.pow(1 - p / 0.22, 3);
          tyVh = -45 + 37 * u;
          scale = 0.75 + 0.28 * u;
          opacity = Math.min(1, (p / 0.22) * 2);
        } else if (p <= 0.8) {
          tyVh = -8 + Math.sin(tSec * 3) * 1.5;
          scale = 1.03 + Math.sin(tSec * 2.5) * 0.03;
          rotDeg = Math.sin(tSec * 1.8) * 2.5;
        } else {
          const u = (p - 0.8) / 0.2;
          tyVh = -8 - 22 * u;
          scale = 1.03 + 0.14 * u;
          opacity = Math.max(0, 1 - u);
        }
      } else {
        // Diamond Radiance / Fire Phoenix / Golden Lion: dramatic spring zoom + slow-play aura + radiant exit
        if (p < 0.2) {
          const u = 1 - Math.pow(1 - p / 0.2, 3);
          scale = 0.45 + 0.6 * u;
          tyVh = 10 * (1 - u);
          opacity = Math.min(1, (p / 0.2) * 2);
        } else if (p <= 0.8) {
          scale = 1.05 + Math.sin(tSec * 3.2) * 0.04;
          tyVh = Math.sin(tSec * 2.4) * 1.6;
          rotDeg = Math.sin(tSec * 1.6) * 2;
        } else {
          const u = (p - 0.8) / 0.2;
          scale = 1.05 + 0.22 * u;
          opacity = Math.max(0, 1 - u);
        }
      }

      if (heroRef.current) {
        heroRef.current.style.transform = `translate3d(${txVw}vw, ${tyVh}vh, 0) scale(${scale}) rotate(${rotDeg}deg)`;
        heroRef.current.style.opacity = String(opacity);
      }

      if (!impactSpawned && p > 0.16 && !reducedMotion) {
        impactSpawned = true;
        spawnBurst(cssW * 0.5, cssH * 0.48, Math.min(34, maxParticles), 290);
      }

      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        // Option C Interactive Screen-Edge Aura & Host Spotlight Beam
        if (!reducedMotion) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          if (spec.archetype === 'sovereign_crown') {
            // Golden Host Spotlight Cone shining down from top-center over the live host!
            const cone = ctx.createLinearGradient(cssW * 0.5, 0, cssW * 0.5, cssH * 0.85);
            cone.addColorStop(0, `${spec.palette[0]}55`);
            cone.addColorStop(0.55, `${spec.palette[1]}22`);
            cone.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = cone;
            ctx.globalAlpha = opacity * 0.8;
            ctx.beginPath();
            ctx.moveTo(cssW * 0.38, 0);
            ctx.lineTo(cssW * 0.62, 0);
            ctx.lineTo(cssW * 0.84, cssH * 0.85);
            ctx.lineTo(cssW * 0.16, cssH * 0.85);
            ctx.closePath();
            ctx.fill();
          } else {
            // Radiant prism / nitro glow behind hero
            const cx = cssW * 0.5 + (txVw / 100) * cssW;
            const cy = cssH * 0.5 + (tyVh / 100) * cssH;
            const r = Math.min(cssW, cssH) * 0.34;
            const glow = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
            glow.addColorStop(0, `${spec.palette[0]}66`);
            glow.addColorStop(0.5, `${spec.palette[1]}28`);
            glow.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = glow;
            ctx.globalAlpha = opacity * 0.9;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
          }

          // Continuous trail sparkles
          if (particles.length < maxParticles && Math.random() < 0.65) {
            const cx = cssW * 0.5 + (txVw / 100) * cssW;
            const cy = cssH * 0.5 + (tyVh / 100) * cssH;
            spawnBurst(cx, cy + (spec.archetype === 'orbital_launch' ? 90 : 0), 2, 130);
          }

          for (let i = particles.length - 1; i >= 0; i--) {
            const pt = particles[i];
            pt.life += dt;
            if (pt.life >= pt.maxLife) {
              particles.splice(i, 1);
              continue;
            }
            pt.vy += 85 * dt;
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            ctx.globalAlpha = Math.max(0, 1 - pt.life / pt.maxLife) * opacity;
            ctx.fillStyle = pt.color;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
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
  }, [spec, quality.maxDpr, quality.particleScale, reducedMotion]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[45] overflow-hidden select-none">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div
          ref={heroRef}
          className="relative w-[78vw] max-w-[430px] aspect-square flex items-center justify-center will-change-transform"
          style={{ opacity: 0 }}
        >
          <div
            className="w-full h-full flex items-center justify-center"
            style={{
              WebkitMaskImage:
                'radial-gradient(circle at 50% 50%, #000 54%, rgba(0,0,0,0.6) 76%, transparent 98%)',
              maskImage:
                'radial-gradient(circle at 50% 50%, #000 54%, rgba(0,0,0,0.6) 76%, transparent 98%)',
            }}
          >
            <img
              src={imageSrc}
              alt={spec.displayName}
              data-cgi-gift={giftId}
              className="w-full h-full object-contain mix-blend-screen drop-shadow-[0_12px_36px_rgba(245,196,81,0.45)]"
            />
          </div>
          {combo > 1 && (
            <div className="absolute bottom-[10%] right-[12%] px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-950 font-black text-sm shadow-[0_0_24px_rgba(250,204,21,0.85)]">
              x{combo}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
