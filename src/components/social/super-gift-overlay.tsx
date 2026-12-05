'use client';

import React, { useEffect, useState } from 'react';
import CinematicGiftStage from './gifts/CinematicGiftStage';
import { useGiftPlaybackPreferences } from '@/lib/gift-quality-profile';

interface SuperGiftDetail {
  id: string;
  emoji: string;
  label: string;
  coins: number;
  senderName: string;
  recipientName: string;
  giftId?: string;
}

function inferGiftIdFromLabel(label: string): string {
  const l = label.toLowerCase();
  if (l.includes('lion')) return 'lion';
  if (l.includes('crown')) return 'crown';
  if (l.includes('phoenix')) return 'phoenix';
  if (l.includes('yacht')) return 'yacht';
  if (l.includes('car') || l.includes('supercar')) return 'car';
  if (l.includes('rocket')) return 'rocket';
  if (l.includes('universe')) return 'universe';
  if (l.includes('diamond')) return 'diamond';
  return 'custom';
}

/**
 * Global Feed/Post Super Gift Overlay.
 * Routes all post/profile gifts >= 100 Coins through the unified `CinematicGiftStage`,
 * honoring reduced-motion, disable-animations, adaptive quality, and single-stage locking
 * (automatically suppressed when a live stream gift stage is mounted).
 */
export default function SuperGiftOverlay() {
  const [currentGift, setCurrentGift] = useState<SuperGiftDetail | null>(null);
  const { effectiveMode } = useGiftPlaybackPreferences();

  useEffect(() => {
    const handleSuperGift = (event: Event) => {
      // Do not double-play if the Live Stream stage renderer is currently active
      if (
        typeof document !== 'undefined' &&
        document.querySelector('[data-live-gift-stage="active"]')
      ) {
        return;
      }
      const customEvent = event as CustomEvent<SuperGiftDetail>;
      if (customEvent.detail && customEvent.detail.coins >= 100) {
        const newId = `sg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        setCurrentGift({
          ...customEvent.detail,
          id: newId,
        });
      }
    };

    window.addEventListener('super-gift', handleSuperGift);
    return () => window.removeEventListener('super-gift', handleSuperGift);
  }, []);

  if (!currentGift || effectiveMode === 'disabled') {
    return null;
  }

  const resolvedGiftId = currentGift.giftId || inferGiftIdFromLabel(currentGift.label);

  return (
    <CinematicGiftStage
      key={currentGift.id}
      event={{
        id: currentGift.id,
        giftId: resolvedGiftId,
        giftName: `${currentGift.label} (${currentGift.coins.toLocaleString()} Coins)`,
        giftIcon: currentGift.emoji,
        price: currentGift.coins,
        senderName: `${currentGift.senderName} → @${currentGift.recipientName}`,
        combo: 1,
      }}
      onComplete={() => setCurrentGift(null)}
    />
  );
}
