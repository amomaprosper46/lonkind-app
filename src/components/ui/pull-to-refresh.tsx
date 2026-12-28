'use client';

import React, { useCallback, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

const TRIGGER_THRESHOLD_PX = 58;
const MAX_PULL_PX = 88;

export function PullToRefresh({
  onRefresh,
  children,
  disabled = false,
  className,
}: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const pullingRef = useRef(false);

  const resetTouch = () => {
    startYRef.current = null;
    startXRef.current = null;
    pullingRef.current = false;
  };

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (disabled || isRefreshing) return;
      if (typeof window !== 'undefined' && window.scrollY > 2) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'input, textarea, select, video, [data-no-ptr="true"], [role="dialog"]'
        )
      ) {
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      startYRef.current = touch.clientY;
      startXRef.current = touch.clientX;
      pullingRef.current = false;
    },
    [disabled, isRefreshing]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (disabled || isRefreshing || startYRef.current === null || startXRef.current === null) {
        return;
      }
      if (typeof window !== 'undefined' && window.scrollY > 2) {
        resetTouch();
        setPullDistance(0);
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;

      const deltaY = touch.clientY - startYRef.current;
      const deltaX = Math.abs(touch.clientX - startXRef.current);

      if (!pullingRef.current) {
        if (deltaY <= 6) return;
        if (deltaX > deltaY) {
          resetTouch();
          return;
        }
        pullingRef.current = true;
      }

      if (deltaY > 0) {
        // Rubber-band dampening
        const damped = Math.min(MAX_PULL_PX, Math.round(deltaY * 0.48));
        setPullDistance(damped);
      } else {
        setPullDistance(0);
      }
    },
    [disabled, isRefreshing]
  );

  const handleTouchEnd = useCallback(async () => {
    const shouldRefresh = pullingRef.current && pullDistance >= TRIGGER_THRESHOLD_PX;
    resetTouch();
    if (!shouldRefresh) {
      setPullDistance(0);
      return;
    }

    setPullDistance(TRIGGER_THRESHOLD_PX);
    setIsRefreshing(true);
    try {
      await Promise.resolve(onRefresh());
    } finally {
      setTimeout(() => {
        setIsRefreshing(false);
        setPullDistance(0);
      }, 280);
    }
  }, [onRefresh, pullDistance]);

  const progress = Math.min(1, pullDistance / TRIGGER_THRESHOLD_PX);
  const ready = pullDistance >= TRIGGER_THRESHOLD_PX;

  return (
    <div
      className={cn('relative', className)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {(pullDistance > 6 || isRefreshing) && (
        <div
          aria-live="polite"
          className="pointer-events-none flex justify-center overflow-hidden transition-all duration-150"
          style={{ height: `${isRefreshing ? 46 : Math.min(54, pullDistance * 0.72)}px` }}
        >
          <div className="inline-flex items-center gap-2 self-center rounded-full border border-border/70 bg-card/95 px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-md backdrop-blur-md">
            <RefreshCw
              className={cn(
                'h-3.5 w-3.5 text-indigo-400 transition-transform',
                isRefreshing && 'animate-spin'
              )}
              style={
                !isRefreshing ? { transform: `rotate(${Math.round(progress * 270)}deg)` } : undefined
              }
            />
            <span>
              {isRefreshing
                ? 'Refreshing...'
                : ready
                ? 'Release to refresh'
                : 'Pull down to refresh'}
            </span>
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
