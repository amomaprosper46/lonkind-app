'use client';

import React from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';

interface LonkindLoaderProps {
  variant?: 'fullscreen' | 'inline';
  label?: string;
  className?: string;
}

/**
 * Sleek branded Lonkind loader with glowing orbital gradient ring and smooth progress shimmer.
 */
export function LonkindLoader({
  variant = 'fullscreen',
  label = 'Loading Lonkind...',
  className,
}: LonkindLoaderProps) {
  if (variant === 'inline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn('flex flex-col items-center justify-center py-14 px-4 gap-3', className)}
      >
        <div className="relative h-14 w-14 flex items-center justify-center">
          <div
            className="absolute inset-0 rounded-full p-[2.5px] animate-spin"
            style={{
              background: 'conic-gradient(from 0deg, transparent 0deg, #6366f1 140deg, #06b6d4 280deg, transparent 360deg)',
              WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px))',
              mask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px))',
            }}
          />
          <Image
            src="/logo.png"
            alt="Lonkind"
            width={34}
            height={34}
            className="h-8 w-8 rounded-xl object-cover shadow-md shadow-indigo-500/25"
          />
        </div>
        <span className="text-xs font-semibold text-muted-foreground tracking-wide">
          {label}
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'min-h-screen w-full bg-background text-foreground flex flex-col items-center justify-center px-6 relative overflow-hidden',
        className
      )}
    >
      <div
        className="pointer-events-none absolute h-64 w-64 rounded-full bg-indigo-500/15 blur-3xl"
        aria-hidden="true"
      />
      <div className="relative flex flex-col items-center gap-5">
        <div className="relative h-24 w-24 flex items-center justify-center">
          <div
            className="absolute inset-0 rounded-full animate-spin"
            style={{
              animationDuration: '1.15s',
              background: 'conic-gradient(from 0deg, transparent 15%, #6366f1 55%, #06b6d4 85%, transparent 100%)',
              WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 3px))',
              mask: 'radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 3px))',
            }}
          />
          <div className="h-[68px] w-[68px] rounded-2xl overflow-hidden border border-cyan-400/35 shadow-2xl shadow-indigo-500/30 bg-card flex items-center justify-center">
            <Image
              src="/logo.png"
              alt="Lonkind"
              width={68}
              height={68}
              priority
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 text-center">
          <span className="text-xl font-black tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-indigo-400 via-sky-300 to-cyan-300">
            Lonkind
          </span>
          <div className="w-36 h-1.5 rounded-full bg-secondary/70 overflow-hidden relative">
            <div className="absolute inset-y-0 w-1/2 rounded-full bg-gradient-to-r from-indigo-500 via-blue-500 to-cyan-400 animate-shimmer" />
          </div>
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
        </div>
      </div>
    </div>
  );
}
