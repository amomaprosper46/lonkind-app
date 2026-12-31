import type { Metadata } from 'next';
import Link from 'next/link';
import { BadgeCheck, Sparkles, Search, Users, Radio, ArrowUpRight } from 'lucide-react';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { PublicNavHeader } from '@/components/social/public-nav-header';
import { PublicFooter } from '@/components/social/public-footer';
import { fetchPublicCreatorsDirectory } from '@/lib/public-discovery-seo';
import { safeJsonLd } from '@/lib/safe-json-ld';

export const revalidate = 120;

export const metadata: Metadata = {
  title: 'Lonkind Creators — Verified Streamers, Voice Storytellers & Community Leaders',
  description:
    'Discover active Lonkind creators, live hosts, voice storytellers, and community builders on lonkind.com. Support creators with 75% creator payout share and follow public profiles.',
  alternates: {
    canonical: '/creators',
  },
  openGraph: {
    title: 'Lonkind Creators — Verified Streamers & Community Leaders',
    description:
      'Browse public creator profiles on Lonkind (lonkind.com) — built for live streaming, voice replies, and direct creator monetization.',
    url: 'https://lonkind.com/creators',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind Creators' }],
    type: 'website',
  },
};

type CreatorsPageProps = {
  searchParams?: Promise<{ q?: string }>;
};

export default async function CreatorsDirectoryPage({ searchParams }: CreatorsPageProps) {
  const resolvedParams = (await searchParams) ?? {};
  const searchQuery = typeof resolvedParams.q === 'string' ? resolvedParams.q.trim().slice(0, 80) : '';
  const creators = await fetchPublicCreatorsDirectory(searchQuery, 48);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Lonkind Creators Directory',
    url: 'https://lonkind.com/creators',
    description:
      'Public directory of active Lonkind creators, live hosts, and community voices on lonkind.com.',
    isPartOf: { '@id': 'https://lonkind.com/#website' },
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: creators.slice(0, 24).map((creator, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `https://lonkind.com/profile/${encodeURIComponent(creator.handle)}`,
        name: `${creator.name} (@${creator.handle})`,
      })),
    },
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PublicNavHeader active="creators" />

      <main className="flex-1 container max-w-5xl mx-auto px-4 py-10 sm:py-12 space-y-8">
        <section className="space-y-4">
          <Badge
            variant="outline"
            className="border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold px-3 py-1"
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            Creator-First Social &amp; Live Network
          </Badge>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
            Lonkind Creators — Live Hosts, Voice Voices &amp; Community Leaders
          </h1>

          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-3xl">
            Unlike traditional corporate resume sites, <strong className="text-foreground">Lonkind</strong> is built
            for everyday creators, live streamers, community organizers, and storytellers. Explore public Lonkind
            creator profiles below, watch interactive live broadcasts, or join Lonkind to keep a{' '}
            <strong className="text-foreground">75% creator revenue share</strong> on live gifts and supporter unlocks.
          </p>

          <form action="/creators" method="GET" className="flex flex-col sm:flex-row gap-2.5 max-w-xl pt-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                name="q"
                defaultValue={searchQuery}
                placeholder="Search creators by name, @handle, or bio..."
                className="pl-9 rounded-full"
              />
            </div>
            <Button type="submit" className="rounded-full font-bold px-6">
              Search Creators
            </Button>
          </form>

          {/* Nigeria & African Creator Local Payout Highlight */}
          <Card className="border-emerald-500/35 bg-emerald-500/5 mt-4">
            <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  🇳🇬 Built for Nigerian &amp; African Creators — Direct Local Bank Payouts
                </p>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Unlike platforms where Creator Rewards &amp; Shop aren&apos;t available in Nigeria, Lonkind lets Nigerian creators earn{' '}
                  <strong className="text-foreground">75%–80% on Live Gifts</strong>,{' '}
                  <strong className="text-foreground">80% on VIP Subscriptions</strong>, and{' '}
                  <strong className="text-foreground">90% on Marketplace sales</strong> — and withdraw in{' '}
                  <strong className="text-foreground">Naira (₦ NGN at ₦15/Diamond)</strong> straight to your Nigerian NUBAN bank account via Paystack &amp; Flutterwave.
                </p>
              </div>
              <Link
                href="/signup"
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2.5 text-xs sm:text-sm font-extrabold shrink-0 shadow"
              >
                Start Earning in NGN
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </CardContent>
          </Card>
        </section>

        {creators.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-8 text-center space-y-3">
              <p className="font-semibold text-foreground">
                {searchQuery
                  ? `No public Lonkind creators matched "${searchQuery}".`
                  : 'New Lonkind creator profiles are indexed here as creators join publicly.'}
              </p>
              <div className="flex flex-wrap justify-center gap-3 pt-1">
                {searchQuery && (
                  <Link href="/creators" className="text-sm font-semibold text-primary hover:underline">
                    View all public creators
                  </Link>
                )}
                <Link href="/signup" className="text-sm font-semibold text-primary hover:underline">
                  Create your Lonkind creator profile
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : (
          <section aria-label="Public Creator Profiles" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {creators.map((creator) => (
              <Card key={creator.uid} className="hover:border-primary/40 transition-colors flex flex-col">
                <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      <img
                        src={creator.avatarUrl || '/logo.png'}
                        alt={`${creator.name} on Lonkind`}
                        width={48}
                        height={48}
                        loading="lazy"
                        className="h-12 w-12 rounded-full object-cover border border-border shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h2 className="font-bold text-base truncate">{creator.name}</h2>
                          {creator.isVerified && (
                            <VerifiedBadge size="sm" />
                          )}
                        </div>
                        <p className="text-xs font-medium text-muted-foreground truncate">@{creator.handle}</p>
                        {creator.isProfessional && (
                          <Badge variant="secondary" className="mt-1 text-[10px]">
                            Pro Creator
                          </Badge>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground line-clamp-3 leading-relaxed">
                      {creator.bio || `Public creator profile on Lonkind (@${creator.handle}).`}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-border/60 text-xs">
                    <span className="inline-flex items-center gap-1 text-muted-foreground font-medium">
                      <Users className="h-3.5 w-3.5" />
                      {creator.friendsCount.toLocaleString()} connections
                    </span>
                    <Link
                      href={`/profile/${encodeURIComponent(creator.handle)}`}
                      className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
                    >
                      View Profile
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </section>
        )}

        <section className="rounded-2xl border border-border/70 bg-muted/30 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold flex items-center gap-2">
              <Radio className="h-4 w-4 text-rose-500" />
              Go Live &amp; Earn on Lonkind
            </h2>
            <p className="text-sm text-muted-foreground">
              Stream with PK battles, audience Q&amp;A overlays, voice communities, and 75% creator gift share.
            </p>
          </div>
          <Link
            href="/signup"
            className="inline-flex items-center gap-2 rounded-full bg-primary text-primary-foreground px-5 py-2.5 text-sm font-bold shrink-0 hover:opacity-90 transition-opacity"
          >
            Claim Your @Handle
          </Link>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
