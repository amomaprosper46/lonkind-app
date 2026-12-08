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

const ACCENT_RING: Record<string, string> = {
  rose: 'from-rose-500/80 via-pink-500/70 to-amber-400/70 shadow-rose-500/60',
  heart: 'from-pink-500/80 via-rose-500/70 to-fuchsia-500/70 shadow-pink-500/60',
  perfume: 'from-fuchsia-500/80 via-purple-500/70 to-amber-300/70 shadow-fuchsia-500/60',
  ring: 'from-amber-400/90 via-yellow-300/80 to-cyan-300/70 shadow-amber-400/70',
};

/**
 * Tactile Micro-Gift Burst Overlay for Small Combo Gifts (Rose, Finger Heart, Luxury Perfume, Gold Ring).
 * Renders sleek glowing circular glass orbs with sparkling halos (no flat square images) rising smoothly
 * along the right edge without blocking the host's face.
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
        {bursts.map((item) => {
          const ringStyle = ACCENT_RING[item.giftId] || ACCENT_RING.rose;
          return (
            <motion.div
              key={item.id}
              initial={
                reducedMotion
                  ? { opacity: 0, scale: 0.9 }
                  : { opacity: 0, y: 24, scale: 0.5, rotate: -12 }
              }
              animate={
                reducedMotion
                  ? { opacity: 1, scale: 1 }
                  : {
                      opacity: [0, 1, 1, 0],
                      y: -250,
                      scale: [0.6, 1.18, 1.0, 0.82],
                      rotate: [0, 8, -6, 4],
                    }
              }
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 1.2 : 2.1, ease: 'easeOut' }}
              style={{ left: `${item.xPercent}%`, bottom: '18%' }}
              className="absolute -translate-x-1/2 flex flex-col items-center gap-1"
            >
              <div
                className={`relative h-14 w-14 sm:h-16 sm:w-16 rounded-full p-[2px] bg-gradient-to-tr ${ringStyle} shadow-[0_0_24px_rgba(251,191,36,0.65)]`}
              >
                <div className="h-full w-full rounded-full bg-slate-950/90 backdrop-blur-md flex items-center justify-center overflow-hidden">
                  <span className="text-3xl sm:text-4xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)]">
                    {item.giftIcon}
                  </span>
                </div>
                {item.combo > 1 && (
                  <span className="absolute -top-1 -right-2 px-1.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-rose-500 text-slate-950 font-black text-[10px] shadow-lg">
                    x{item.combo}
                  </span>
                )}
              </div>
              <span className="px-2 py-0.5 rounded-full bg-slate-950/80 border border-white/15 text-[10px] font-bold text-white shadow backdrop-blur-md whitespace-nowrap">
                {item.senderName} • {item.giftName}
              </span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
