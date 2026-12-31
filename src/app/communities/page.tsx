import type { Metadata } from 'next';
import Link from 'next/link';
import { Users, MessagesSquare, ArrowUpRight, Globe } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicNavHeader } from '@/components/social/public-nav-header';
import { PublicFooter } from '@/components/social/public-footer';
import { fetchPublicCommunitiesDirectory } from '@/lib/public-discovery-seo';
import { safeJsonLd } from '@/lib/safe-json-ld';

export const revalidate = 120;

export const metadata: Metadata = {
  title: 'Lonkind Communities — Public Groups, Topic Rooms & Everyday Interest Hubs',
  description:
    'Browse public communities on Lonkind (lonkind.com). Join interest groups, share ideas, participate in live hangouts, and connect with everyday people worldwide.',
  alternates: {
    canonical: '/communities',
  },
  openGraph: {
    title: 'Lonkind Communities — Public Interest Groups & Hangouts',
    description:
      'Discover public interest groups and real-time community discussions on Lonkind (lonkind.com).',
    url: 'https://lonkind.com/communities',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind Communities' }],
    type: 'website',
  },
};

export default async function CommunitiesDirectoryPage() {
  const communities = await fetchPublicCommunitiesDirectory(48);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Lonkind Public Communities',
    url: 'https://lonkind.com/communities',
    description: 'Directory of public interest communities and discussion hubs on Lonkind.',
    isPartOf: { '@id': 'https://lonkind.com/#website' },
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: communities.slice(0, 24).map((group, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `https://lonkind.com/communities/${encodeURIComponent(group.id)}`,
        name: group.name,
      })),
    },
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PublicNavHeader active="communities" />

      <main className="flex-1 container max-w-5xl mx-auto px-4 py-10 sm:py-12 space-y-8">
        <section className="space-y-4">
          <Badge
            variant="outline"
            className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold px-3 py-1"
          >
            <Globe className="h-3.5 w-3.5 mr-1.5" />
            Interest-Driven Topic Communities
          </Badge>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
            Lonkind Communities — Open Topic Groups &amp; Creator Circles
          </h1>

          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-3xl">
            Find your people on <strong className="text-foreground">Lonkind</strong>. Public Lonkind communities bring
            creators, music fans, football supporters, local builders, and everyday voices together without noisy corporate
            algorithms.
          </p>
        </section>

        {communities.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-8 text-center space-y-3">
              <p className="font-semibold text-foreground">
                Public communities created on Lonkind appear here for everyone to discover.
              </p>
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-full bg-primary text-primary-foreground px-5 py-2 text-sm font-bold"
              >
                Start a Community on Lonkind
              </Link>
            </CardContent>
          </Card>
        ) : (
          <section aria-label="Public Communities" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {communities.map((group) => (
              <Card key={group.id} className="overflow-hidden flex flex-col hover:border-primary/40 transition-colors">
                {group.coverUrl && !group.coverUrl.includes('placehold.co') ? (
                  <img
                    src={group.coverUrl}
                    alt={`${group.name} community cover on Lonkind`}
                    width={400}
                    height={160}
                    loading="lazy"
                    className="h-32 w-full object-cover border-b border-border/60"
                  />
                ) : (
                  <div className="h-24 w-full bg-gradient-to-br from-indigo-600/20 via-sky-500/15 to-emerald-500/15 border-b border-border/60 flex items-center px-5">
                    <MessagesSquare className="h-7 w-7 text-primary/70" />
                  </div>
                )}
                <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary" className="text-[10px]">
                        {group.category}
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground font-medium">
                        <Users className="h-3.5 w-3.5" />
                        {group.memberCount.toLocaleString()}
                      </span>
                    </div>
                    <h2 className="text-lg font-extrabold leading-snug">{group.name}</h2>
                    <p className="text-sm text-muted-foreground line-clamp-3">
                      {group.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-border/60 flex items-center justify-between">
                    <Link
                      href={`/communities/${encodeURIComponent(group.id)}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                    >
                      Explore Community
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={`/?view=group-details&groupId=${encodeURIComponent(group.id)}`}
                      className="text-xs font-semibold text-muted-foreground hover:text-foreground"
                    >
                      Open in App
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </section>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
