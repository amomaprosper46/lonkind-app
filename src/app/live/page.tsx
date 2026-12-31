import type { Metadata } from 'next';
import Link from 'next/link';
import { Radio, Swords, MessageSquareQuote, Gift, Users, ArrowUpRight, Sparkles } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicNavHeader } from '@/components/social/public-nav-header';
import { PublicFooter } from '@/components/social/public-footer';
import { fetchPublicLiveStreams } from '@/lib/public-discovery-seo';
import { safeJsonLd } from '@/lib/safe-json-ld';

export const revalidate = 60;

export const metadata: Metadata = {
  title: 'Lonkind Live — Interactive Live Streams, PK Battles, Co-Host & Live Q&A',
  description:
    'Watch active creators on Lonkind Live (lonkind.com) or launch your own mobile/web broadcast with 1-tap Co-Host rooms, PK battles, pinned Live Q&A, and 3D gift bursts.',
  alternates: {
    canonical: '/live',
  },
  openGraph: {
    title: 'Lonkind Live — Interactive Creator Broadcasting',
    description:
      'Discover live creator rooms, interactive Q&A, PK challenges, and real-time community support on Lonkind.',
    url: 'https://lonkind.com/live',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind Live' }],
    type: 'website',
  },
};

export default async function LonkindLiveDirectoryPage() {
  const activeStreams = await fetchPublicLiveStreams(24);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'Lonkind Live — Interactive Live Streaming Hub',
    url: 'https://lonkind.com/live',
    description:
      'Interactive live broadcasting on Lonkind featuring PK battles, co-host rooms, pinned Q&A, and direct creator gift monetization.',
    isPartOf: { '@id': 'https://lonkind.com/#website' },
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PublicNavHeader active="live" />

      <main className="flex-1 container max-w-5xl mx-auto px-4 py-10 sm:py-12 space-y-10">
        <section className="space-y-4">
          <Badge
            variant="outline"
            className="border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold px-3 py-1"
          >
            <Radio className="h-3.5 w-3.5 mr-1.5" />
            Real-Time Creator Broadcasting
          </Badge>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
            Lonkind Live — Real-Time PK Battles, Co-Hosting &amp; Interactive Q&amp;A
          </h1>

          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-3xl">
            <strong className="text-foreground">Lonkind Live</strong> solves small-creator discovery and local
            monetization: go live from mobile or desktop (including zero-lag mobile gaming streams), invite a guest
            co-host on screen, run friendly PK battles, pin audience questions cleanly over the video, and withdraw{' '}
            <strong className="text-foreground">75%–80% creator gift share</strong> directly to local NGN Nigerian bank
            accounts via Paystack &amp; Flutterwave or multi-currency rails globally.
          </p>
        </section>

        {/* Active Public Live Rooms */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
              Active Public Broadcasts
            </h2>
            <Link href="/creators" className="text-xs sm:text-sm font-bold text-primary hover:underline">
              Explore all creators
            </Link>
          </div>

          {activeStreams.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="p-8 text-center space-y-3">
                <p className="font-semibold text-foreground">
                  No public livestreams are broadcasting this exact second — start the next live room on Lonkind!
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  <Link
                    href="/signup"
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-5 py-2 text-sm font-bold"
                  >
                    Go Live on Lonkind
                  </Link>
                  <Link
                    href="/creators"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-5 py-2 text-sm font-semibold hover:bg-muted/50"
                  >
                    Browse Lonkind Creators
                  </Link>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeStreams.map((stream) => (
                <Card key={stream.roomId} className="overflow-hidden border-rose-500/30 hover:border-rose-500/60 transition-colors">
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Badge className="bg-rose-600 text-white text-[10px] font-bold uppercase tracking-wider">
                        LIVE NOW
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                        <Users className="h-3.5 w-3.5" />
                        {stream.viewerCount.toLocaleString()} watching
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <img
                        src={stream.hostAvatar || '/logo.png'}
                        alt={stream.hostName}
                        width={44}
                        height={44}
                        loading="lazy"
                        className="h-11 w-11 rounded-full object-cover border border-border shrink-0"
                      />
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm truncate">{stream.streamTitle}</h3>
                        <p className="text-xs text-muted-foreground truncate">
                          {stream.hostName} {stream.hostHandle ? `(@${stream.hostHandle})` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="pt-2 flex items-center justify-between border-t border-border/60">
                      {stream.hostHandle ? (
                        <Link
                          href={`/profile/${encodeURIComponent(stream.hostHandle)}`}
                          className="text-xs font-semibold text-muted-foreground hover:text-foreground"
                        >
                          Creator Profile
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">{stream.category}</span>
                      )}
                      <Link
                        href={`/?live=${encodeURIComponent(stream.hostUid)}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-rose-500 hover:underline"
                      >
                        Join Room
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* Core Live Capabilities */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Swords className="h-4 w-4 text-amber-500" />
                Live PK Battles &amp; Co-Hosting
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Team up with a co-host or challenge another Lonkind creator in real-time split-screen PK battles with
              transparent live scoring.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <MessageSquareQuote className="h-4 w-4 text-indigo-500" />
                Pinned Live Q&amp;A &amp; Emoji Bursts
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Pin viewer questions directly onto your broadcast canvas and trigger real-time combo applause and reaction
              bursts.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Gift className="h-4 w-4 text-pink-500" />
                75% Creator Payout Share
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Keep 75% of diamond conversions from virtual gifts and withdraw smoothly in NGN, GHS, KES, ZAR, USD, GBP,
              or EUR.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-500" />
                Creator Matchmaking
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Find vetted co-hosts and collab partners in your niche before going live so every stream reaches fresh
              audiences.
            </CardContent>
          </Card>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
