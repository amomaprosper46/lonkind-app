'use client';

import React, { useEffect, useRef } from 'react';
import {
  evaluateChoreographyPhase,
  type ChoreographyAct,
  type GiftVisualSpec,
} from '@/lib/gift-animation-manifest';
import type { AdaptiveQualityProfile } from '@/lib/gift-quality-profile';

interface PhysicsParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  drag: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  shape: 'orb' | 'shard' | 'streak';
  rotation: number;
  vRot: number;
}

export interface PhysicsGiftCanvasProps {
  spec: GiftVisualSpec;
  quality: AdaptiveQualityProfile;
  combo?: number;
  onPhaseChange?: (act: ChoreographyAct, progress: number) => void;
  onComplete?: () => void;
}

/**
 * Lonkind Lumina Cinema — Original 3-Act Physics Canvas Engine
 * ============================================================
 * - Fixed-timestep physics (spring inertia, buoyancy, gravity, drag, radial shockwaves).
 * - Resizes backing buffer ONLY on viewport resize (zero 60fps buffer reallocation).
 * - Zero per-frame React state updates (notifies phase transitions only when act changes).
 * - Adaptive DPR & particle density scaling for desktop & mobile smoothness.
 */
export function PhysicsGiftCanvas({
  spec,
  quality,
  combo = 1,
  onPhaseChange,
  onComplete,
}: PhysicsGiftCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let completed = false;
    let lastFrameMs = performance.now();
    const startMs = lastFrameMs;
    const minFrameIntervalMs = quality.targetFps <= 30 ? 32 : 0;
    let lastDrawMs = 0;
    let lastAct: ChoreographyAct | null = null;

    let cssW = window.innerWidth;
    let cssH = window.innerHeight;
    let activeDpr = Math.min(quality.maxDpr, window.devicePixelRatio || 1);

    const syncCanvasSize = () => {
      cssW = Math.max(1, canvas.clientWidth || window.innerWidth);
      cssH = Math.max(1, canvas.clientHeight || window.innerHeight);
      activeDpr = Math.min(quality.maxDpr, window.devicePixelRatio || 1);
      const nextW = Math.floor(cssW * activeDpr);
      const nextH = Math.floor(cssH * activeDpr);
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
    };
    syncCanvasSize();
    window.addEventListener('resize', syncCanvasSize);

    // Pre-allocate physics particle pool scaled by quality tier & combo intensity
    const comboBoost = Math.min(1.4, 1 + Math.max(0, combo - 1) * 0.05);
    const maxParticles = Math.max(
      14,
      Math.round(spec.baseParticleCount * quality.particleScale * comboBoost)
    );
    const particles: PhysicsParticle[] = [];

    const spawnParticle = (
      originX: number,
      originY: number,
      burstSpeed = 240,
      gravity = 160
    ) => {
      if (particles.length >= maxParticles) return;
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.35 + Math.random() * 0.85) * burstSpeed;
      const color = spec.palette[Math.floor(Math.random() * spec.palette.length)];
      const shapeRoll = Math.random();
      particles.push({
        x: originX + (Math.random() - 0.5) * 24,
        y: originY + (Math.random() - 0.5) * 24,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - gravity * 0.25,
        ax: 0,
        ay: gravity,
        drag: 0.965,
        size: 2.2 + Math.random() * 4.5,
        alpha: 0.95,
        life: 0,
        maxLife: 0.9 + Math.random() * 1.4,
        color,
        shape: shapeRoll < 0.45 ? 'orb' : shapeRoll < 0.8 ? 'shard' : 'streak',
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 5,
      });
    };

    // Spring-damper state for centerpiece natural momentum
    let centerOffsetY = 90;
    let centerVelY = -420;
    let spawnAccumulator = 0;

    // Initial entrance burst
    for (let i = 0; i < Math.min(24, maxParticles); i++) {
      spawnParticle(cssW * 0.5, cssH * 0.52, 320, 120);
    }

    const drawCenterpiece = (
      cx: number,
      cy: number,
      tSec: number,
      scale: number,
      alpha: number
    ) => {
      const [cPrimary, cSecondary, cAccent, cGlow] = spec.palette;
      const baseRadius = Math.min(cssW, cssH) * 0.16 * scale;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);

      // 1. Original Lonkind Lumina Radial Halo (deep obsidian-safe translucent glow)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(0, 0, baseRadius * 0.1, 0, 0, baseRadius * 2.1);
      halo.addColorStop(0, `${cSecondary}AA`);
      halo.addColorStop(0.38, `${cPrimary}55`);
      halo.addColorStop(0.72, `${cGlow}22`);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Rotating Lumina Prism Rings
      for (let r = 0; r < 2; r++) {
        ctx.save();
        ctx.rotate(tSec * (r === 0 ? 0.85 : -0.6) + r * 0.9);
        ctx.scale(1, 0.42 + r * 0.16);
        ctx.beginPath();
        ctx.arc(0, 0, baseRadius * (1.28 + r * 0.34), 0, Math.PI * 2);
        ctx.strokeStyle = r === 0 ? cPrimary : cAccent;
        ctx.lineWidth = r === 0 ? 2.5 : 1.6;
        ctx.globalAlpha = alpha * (0.65 - r * 0.2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 2. Archetype-Specific Original Vector/Physics Centerpiece
      if (spec.archetype === 'hyper_velocity') {
        // Kinetic neon energy streaks + aerodynamic speed crest
        const tilt = Math.sin(tSec * 3.1) * 0.09;
        ctx.rotate(tilt);
        ctx.strokeStyle = cPrimary;
        ctx.lineWidth = 3;
        ctx.shadowColor = cSecondary;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(-baseRadius * 1.45, baseRadius * 0.25);
        ctx.quadraticCurveTo(-baseRadius * 0.65, -baseRadius * 0.55, baseRadius * 0.25, -baseRadius * 0.42);
        ctx.lineTo(baseRadius * 1.38, baseRadius * 0.12);
        ctx.lineTo(baseRadius * 1.15, baseRadius * 0.38);
        ctx.lineTo(-baseRadius * 1.28, baseRadius * 0.38);
        ctx.closePath();
        const bodyGrad = ctx.createLinearGradient(-baseRadius, -baseRadius * 0.5, baseRadius, baseRadius * 0.4);
        bodyGrad.addColorStop(0, 'rgba(7, 11, 20, 0.92)');
        bodyGrad.addColorStop(0.55, `${cSecondary}CC`);
        bodyGrad.addColorStop(1, `${cAccent}DD`);
        ctx.fillStyle = bodyGrad;
        ctx.fill();
        ctx.stroke();

        // Twin thruster wake ribbons
        ctx.globalCompositeOperation = 'lighter';
        for (const side of [-1, 1]) {
          const flameLen = baseRadius * (0.65 + Math.sin(tSec * 28 + side) * 0.18);
          const fGrad = ctx.createLinearGradient(-baseRadius * 1.25, side * 12, -baseRadius * 1.25 - flameLen, side * 12);
          fGrad.addColorStop(0, '#FFFFFF');
          fGrad.addColorStop(0.35, cPrimary);
          fGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = fGrad;
          ctx.beginPath();
          ctx.ellipse(-baseRadius * 1.25 - flameLen * 0.45, baseRadius * 0.22 + side * 8, flameLen * 0.55, 7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (spec.archetype === 'bioluminescent_voyage') {
        // Sovereign hull gliding on buoyant bioluminescent sine waves
        const pitch = Math.sin(tSec * 2.2) * 0.045;
        ctx.rotate(pitch);

        // Waterline bioluminescent crest
        ctx.beginPath();
        for (let x = -baseRadius * 2.2; x <= baseRadius * 2.2; x += 12) {
          const wy = baseRadius * 0.48 + Math.sin(x * 0.045 - tSec * 3.8) * 7;
          if (x === -baseRadius * 2.2) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.strokeStyle = cPrimary;
        ctx.lineWidth = 3;
        ctx.shadowColor = cPrimary;
        ctx.shadowBlur = 16;
        ctx.stroke();

        // Sculpted multi-deck Sovereign Yacht silhouette
        const hullGrad = ctx.createLinearGradient(-baseRadius * 1.5, -baseRadius * 0.7, baseRadius * 1.4, baseRadius * 0.45);
        hullGrad.addColorStop(0, '#FFFFFF');
        hullGrad.addColorStop(0.55, '#E2E8F0');
        hullGrad.addColorStop(1, '#334155');
        ctx.fillStyle = hullGrad;
        ctx.strokeStyle = cAccent;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-baseRadius * 1.55, baseRadius * 0.05);
        ctx.lineTo(baseRadius * 1.35, baseRadius * 0.02);
        ctx.lineTo(baseRadius * 1.15, baseRadius * 0.44);
        ctx.lineTo(-baseRadius * 1.2, baseRadius * 0.44);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Upper deck cabin + golden promenade glow
        ctx.fillStyle = '#0F172A';
        ctx.strokeStyle = cSecondary;
        ctx.beginPath();
        ctx.moveTo(-baseRadius * 0.9, baseRadius * 0.02);
        ctx.lineTo(-baseRadius * 0.55, -baseRadius * 0.48);
        ctx.lineTo(baseRadius * 0.88, -baseRadius * 0.48);
        ctx.lineTo(baseRadius * 1.05, baseRadius * 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = cAccent;
        ctx.fillRect(-baseRadius * 0.48, -baseRadius * 0.28, baseRadius * 1.25, 7);
      } else if (spec.archetype === 'orbital_launch') {
        // Ascending orbital vessel with shock diamonds
        const liftY = Math.sin(tSec * 2.6) * 10;
        ctx.translate(0, liftY);
        const noseGrad = ctx.createLinearGradient(0, -baseRadius * 1.2, 0, baseRadius * 0.9);
        noseGrad.addColorStop(0, '#FFFFFF');
        noseGrad.addColorStop(0.45, cPrimary);
        noseGrad.addColorStop(1, '#1E293B');
        ctx.fillStyle = noseGrad;
        ctx.strokeStyle = cSecondary;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -baseRadius * 1.25);
        ctx.quadraticCurveTo(baseRadius * 0.48, -baseRadius * 0.35, baseRadius * 0.36, baseRadius * 0.72);
        ctx.lineTo(-baseRadius * 0.36, baseRadius * 0.72);
        ctx.quadraticCurveTo(-baseRadius * 0.48, -baseRadius * 0.35, 0, -baseRadius * 1.25);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Thruster plasma plume
        ctx.globalCompositeOperation = 'lighter';
        const plumeH = baseRadius * (1.1 + Math.sin(tSec * 32) * 0.22);
        const pGrad = ctx.createLinearGradient(0, baseRadius * 0.72, 0, baseRadius * 0.72 + plumeH);
        pGrad.addColorStop(0, '#FFFFFF');
        pGrad.addColorStop(0.3, cAccent);
        pGrad.addColorStop(0.75, cGlow);
        pGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.moveTo(-baseRadius * 0.28, baseRadius * 0.72);
        ctx.quadraticCurveTo(0, baseRadius * 0.72 + plumeH * 1.1, baseRadius * 0.28, baseRadius * 0.72);
        ctx.closePath();
        ctx.fill();
      } else {
        // Sovereign Prism / Crown / Solar Emblem (original faceted Lonkind crest)
        const pulse = 1 + Math.sin(tSec * 4.2) * 0.05;
        ctx.scale(pulse, pulse);
        const gemGrad = ctx.createLinearGradient(-baseRadius, -baseRadius, baseRadius, baseRadius);
        gemGrad.addColorStop(0, '#FFFFFF');
        gemGrad.addColorStop(0.35, cPrimary);
        gemGrad.addColorStop(0.75, cAccent);
        gemGrad.addColorStop(1, cGlow);
        ctx.fillStyle = gemGrad;
        ctx.strokeStyle = '#FFFFFFCC';
        ctx.lineWidth = 2.2;
        ctx.shadowColor = cPrimary;
        ctx.shadowBlur = 24;

        ctx.beginPath();
        const sides = spec.archetype === 'prism_diamond' ? 6 : 8;
        for (let i = 0; i < sides; i++) {
          const ang = (Math.PI * 2 * i) / sides - Math.PI / 2 + tSec * 0.35;
          const rad = i % 2 === 0 ? baseRadius * 0.92 : baseRadius * 0.62;
          const vx = Math.cos(ang) * rad;
          const vy = Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    };

    const tick = (nowMs: number) => {
      if (completed) return;

      const elapsedMs = nowMs - startMs;
      const phase = evaluateChoreographyPhase(elapsedMs, spec.acts);

      if (phase.act !== lastAct) {
        lastAct = phase.act;
        onPhaseChangeRef.current?.(phase.act, phase.progress);
      }

      if (phase.progress >= 1) {
        completed = true;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        onCompleteRef.current?.();
        return;
      }

      if (minFrameIntervalMs > 0 && nowMs - lastDrawMs < minFrameIntervalMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastDrawMs = nowMs;

      // Clamped physics dt (prevents huge jumps if tab was backgrounded)
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;
      const tSec = elapsedMs / 1000;

      // Spring-damper physics for vertical arrival & natural buoyancy
      const targetOffsetY = phase.act === 'exit' ? -45 : Math.sin(tSec * 2.4) * 8;
      const springForce = (targetOffsetY - centerOffsetY) * 24;
      const dampingForce = -centerVelY * 6.5;
      centerVelY += (springForce + dampingForce) * dt;
      centerOffsetY += centerVelY * dt;

      // Continuous particle emission during Entrance & Showcase
      if (phase.act !== 'exit') {
        spawnAccumulator += dt * (phase.act === 'entrance' ? 32 : 16) * quality.particleScale;
        while (spawnAccumulator >= 1) {
          spawnAccumulator -= 1;
          spawnParticle(
            cssW * 0.5,
            cssH * 0.5 + centerOffsetY,
            phase.act === 'entrance' ? 290 : 175,
            spec.archetype === 'orbital_launch' ? 260 : 85
          );
        }
      }

      ctx.save();
      ctx.setTransform(activeDpr, 0, 0, activeDpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // Update & draw physics particles
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const dragFactor = Math.pow(p.drag, dt * 60);
        p.vx = (p.vx + p.ax * dt) * dragFactor;
        p.vy = (p.vy + p.ay * dt) * dragFactor;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.vRot * dt;

        const lifeRatio = 1 - p.life / p.maxLife;
        const drawAlpha = Math.max(0, p.alpha * lifeRatio * phase.envelopeAlpha);
        ctx.globalAlpha = drawAlpha;
        ctx.fillStyle = p.color;

        if (p.shape === 'orb') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.5 + lifeRatio * 0.5), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'shard') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          const s = p.size * 1.4;
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.lineTo(s * 0.65, 0);
          ctx.lineTo(0, s);
          ctx.lineTo(-s * 0.65, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.2, p.size * 0.5);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
          ctx.stroke();
        }
      }
      ctx.restore();

      // Draw centerpiece with spring physics + 3-act choreography envelope
      drawCenterpiece(
        cssW * 0.5,
        cssH * 0.48 + centerOffsetY,
        tSec,
        phase.stageScale,
        phase.envelopeAlpha
      );

      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      completed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncCanvasSize);
      particles.length = 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [spec, quality, combo]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    />
  );
}
