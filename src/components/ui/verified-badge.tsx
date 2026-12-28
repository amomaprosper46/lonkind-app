'use client';

import React, { useId } from 'react';
import { cn } from '@/lib/utils';

export type VerifiedBadgeSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<VerifiedBadgeSize, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-[18px] w-[18px]',
  lg: 'h-6 w-6',
};

const OFFICIAL_VERIFIED_HANDLES = new Set([
  'admin_lonkind',
  'lonkind',
  'lonkindvibes',
  'lonkindnews',
  'mow',
]);

export function isVerifiedAccount(
  account?: {
    isProfessional?: boolean;
    handle?: string | null;
    role?: string | null;
  } | null
): boolean {
  if (!account) return false;
  if (account.isProfessional) return true;
  if (account.role === 'super_admin') return true;
  const cleanHandle = String(account.handle || '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();
  return OFFICIAL_VERIFIED_HANDLES.has(cleanHandle);
}

/**
 * Solid verified checkmark tick seal for verified creators & official Lonkind accounts.
 */
export function VerifiedBadge({
  size = 'sm',
  className,
  title = 'Verified Account',
}: {
  size?: VerifiedBadgeSize;
  className?: string;
  title?: string;
}) {
  const gradId = useId();

  return (
    <span
      title={title}
      aria-label={title}
      className={cn('inline-flex items-center justify-center shrink-0 align-middle', className)}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={cn(SIZE_CLASSES[size], 'drop-shadow-[0_1px_3px_rgba(37,99,235,0.4)]')}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#6366F1" />
            <stop offset="55%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#0EA5E9" />
          </linearGradient>
        </defs>
        <path
          d="M12 2L14.45 3.6L17.4 3.45L18.75 6.08L21.38 7.43L21.23 10.38L22.83 12.83L21.23 15.28L21.38 18.23L18.75 19.58L17.4 22.21L14.45 22.06L12 23.66L9.55 22.06L6.6 22.21L5.25 19.58L2.62 18.23L2.77 15.28L1.17 12.83L2.77 10.38L2.62 7.43L5.25 6.08L6.6 3.45L9.55 3.6L12 2Z"
          fill={`url(#${gradId})`}
        />
        <path
          d="M8.6 13.1L10.95 15.45L15.9 9.95"
          stroke="#FFFFFF"
          strokeWidth="2.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
