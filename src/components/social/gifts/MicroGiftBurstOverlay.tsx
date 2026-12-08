'use client';

import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export interface MicroGiftBurstItem {
  id: string;
  giftId: string;
  giftName: string;
  giftIcon: string;
  image3d?: string;
  senderName: string;
  combo: number;
  xPercent: number;
}

/**
 * Tactile TikTok-Style Micro-Gift Burst Overlay for Small Combo Gifts
 * (Rose, Finger Heart, Luxury Perfume, Gold Ring).
 * Flies photorealistic 3D CGI icons & sparkle bursts smoothly up the right side
 * without blocking the host's face or clogging the fullscreen super-gift queue.
 */
export default function MicroGiftBurstOverlay({
  bursts,
  reducedMotion = false,
}: {
  bursts: MicroGiftBurstItem[];
  reducedMotion?: boolean;
}) {
  if (bursts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[42] overflow-hidden select-none">
      <AnimatePresence>
        {bursts.map((item) => (
          <motion.div
            key={item.id}
            initial={
              reducedMotion
                ? { opacity: 0, scale: 0.9 }
                : { opacity: 0, y: 20, scale: 0.55, rotate: -10 }
            }
            animate={
              reducedMotion
                ? { opacity: 1, scale: 1 }
                : { opacity: [0, 1, 1, 0], y: -240, scale: [0.65, 1.15, 1.0, 0.85], rotate: [0, 6, -5, 4] }
            }
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 1.2 : 2.1, ease: 'easeOut' }}
            style={{ left: `${item.xPercent}%`, bottom: '18%' }}
            className="absolute -translate-x-1/2 flex flex-col items-center gap-1"
          >
            <div className="relative h-16 w-16 sm:h-20 sm:w-20 flex items-center justify-center">
              {item.image3d ? (
                <img
                  src={item.image3d}
                  alt={item.giftName}
                  className="h-full w-full object-contain mix-blend-screen drop-shadow-[0_0_18px_rgba(251,191,36,0.75)]"
                />
              ) : (
                <span className="text-4xl sm:text-5xl drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)]">
                  {item.giftIcon}
                </span>
              )}
              {item.combo > 1 && (
                <span className="absolute -top-1 -right-2 px-1.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-rose-500 text-slate-950 font-black text-[10px] shadow-lg">
                  x{item.combo}
                </span>
              )}
            </div>
            <span className="px-2 py-0.5 rounded-full bg-slate-950/75 border border-white/15 text-[10px] font-bold text-white shadow backdrop-blur-md whitespace-nowrap">
              {item.senderName} • {item.giftName}
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
