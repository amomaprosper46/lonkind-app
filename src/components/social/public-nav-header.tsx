import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

interface PublicNavHeaderProps {
  active?: 'creators' | 'live' | 'communities' | 'ai' | 'posts';
}

const NAV_ITEMS: Array<{ key: NonNullable<PublicNavHeaderProps['active']>; href: string; label: string }> = [
  { key: 'creators', href: '/creators', label: 'Creators' },
  { key: 'live', href: '/live', label: 'Live' },
  { key: 'communities', href: '/communities', label: 'Communities' },
  { key: 'ai', href: '/ai', label: 'Lonkind AI' },
  { key: 'posts', href: '/posts', label: 'Popular Posts' },
];

export function PublicNavHeader({ active }: PublicNavHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-md">
      <div className="container max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 font-black text-lg tracking-tight shrink-0">
          <img
            src="/logo.png"
            alt="Lonkind"
            width={32}
            height={32}
            className="h-8 w-8 rounded-lg object-cover border border-cyan-400/30"
          />
          <span>Lonkind</span>
        </Link>

        <nav aria-label="Lonkind Public Directory" className="hidden md:flex items-center gap-1 text-sm font-semibold">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className={
                active === item.key
                  ? 'px-3 py-1.5 rounded-full bg-primary/10 text-primary'
                  : 'px-3 py-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors'
              }
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-4 py-1.5 text-xs sm:text-sm font-bold shadow-sm hover:opacity-90 transition-opacity shrink-0"
        >
          Open Lonkind
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Mobile horizontal nav */}
      <nav
        aria-label="Lonkind Mobile Directory"
        className="md:hidden border-t border-border/50 px-4 py-2 flex items-center gap-2 overflow-x-auto text-xs font-semibold"
      >
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={
              active === item.key
                ? 'px-3 py-1 rounded-full bg-primary/10 text-primary whitespace-nowrap'
                : 'px-3 py-1 rounded-full bg-muted/50 text-muted-foreground whitespace-nowrap'
            }
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
