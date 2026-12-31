import type { Metadata } from 'next';
import Link from 'next/link';
import { Flame, Heart, MessageCircle, ArrowUpRight, BadgeCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicNavHeader } from '@/components/social/public-nav-header';
import { PublicFooter } from '@/components/social/public-footer';
import { fetchPopularPublicPosts } from '@/lib/public-discovery-seo';
import { safeJsonLd } from '@/lib/safe-json-ld';

export const revalidate = 120;

export const metadata: Metadata = {
  title: 'Lonkind Popular Posts — Trending Creator Moments & Community Stories',
  description:
    'Read popular public posts, trending creator stories, and community discussions on Lonkind (lonkind.com). Only public non-gated general posts are featured here.',
  alternates: {
    canonical: '/posts',
  },
  openGraph: {
    title: 'Lonkind Popular Posts — Trending Public Stories',
    description:
      'Discover popular public creator posts and everyday discussions from across Lonkind (lonkind.com).',
    url: 'https://lonkind.com/posts',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind Popular Posts' }],
    type: 'website',
  },
};

export default async function PopularPostsIndexPage() {
  const entries = await fetchPopularPublicPosts(30);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Lonkind Popular Public Posts',
    url: 'https://lonkind.com/posts',
    isPartOf: { '@id': 'https://lonkind.com/#website' },
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: entries.slice(0, 20).map((entry, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `https://lonkind.com/posts/${encodeURIComponent(entry.post.id)}`,
        name: (entry.post.content || `${entry.post.author.name} on Lonkind`).slice(0, 100),
      })),
    },
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PublicNavHeader active="posts" />

      <main className="flex-1 container max-w-4xl mx-auto px-4 py-10 sm:py-12 space-y-8">
        <section className="space-y-4">
          <Badge
            variant="outline"
            className="border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold px-3 py-1"
          >
            <Flame className="h-3.5 w-3.5 mr-1.5" />
            Curated Public Creator Moments
          </Badge>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
            Lonkind Popular Posts — Trending Stories from Everyday Creators
          </h1>

          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
            Explore trending public discussions and creator highlights on <strong className="text-foreground">Lonkind</strong>.
            Private accounts, VIP supporter-only drops, and mature-rated posts are strictly excluded from public indexing.
          </p>
        </section>

        {entries.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-8 text-center space-y-3">
              <p className="font-semibold text-foreground">
                Popular public creator stories on Lonkind will appear here as posts gain traction.
              </p>
              <Link
                href="/creators"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline"
              >
                Explore Public Lonkind Creators
              </Link>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {entries.map(({ post }) => (
              <Card key={post.id} className="hover:border-primary/40 transition-colors">
                <CardContent className="p-5 sm:p-6 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <Link
                      href={`/profile/${encodeURIComponent(post.author.handle)}`}
                      className="flex items-center gap-3 group"
                    >
                      <img
                        src={post.author.avatarUrl || '/logo.png'}
                        alt={post.author.name}
                        width={40}
                        height={40}
                        loading="lazy"
                        className="h-10 w-10 rounded-full object-cover border border-border shrink-0"
                      />
                      <div>
                        <div className="flex items-center gap-1 text-sm font-bold group-hover:underline">
                          <span>{post.author.name}</span>
                          {post.author.isProfessional && <BadgeCheck className="h-3.5 w-3.5 text-sky-500" />}
                        </div>
                        <div className="text-xs text-muted-foreground">@{post.author.handle}</div>
                      </div>
                    </Link>

                    <Link
                      href={`/posts/${encodeURIComponent(post.id)}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline shrink-0"
                    >
                      Open Post
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  {post.content && (
                    <p className="text-sm sm:text-base leading-relaxed text-foreground/95 whitespace-pre-line line-clamp-5">
                      {post.content}
                    </p>
                  )}

                  {post.imageUrl && (
                    <Link href={`/posts/${encodeURIComponent(post.id)}`} className="block overflow-hidden rounded-xl border border-border/60">
                      <img
                        src={post.imageUrl}
                        alt={`Post media by ${post.author.name} on Lonkind`}
                        width={760}
                        height={420}
                        loading="lazy"
                        className="max-h-80 w-full object-cover"
                      />
                    </Link>
                  )}

                  <div className="pt-2 flex items-center justify-between text-xs text-muted-foreground border-t border-border/50">
                    <div className="flex items-center gap-4">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3.5 w-3.5" />
                        {(post.likesCount || 0).toLocaleString()}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="h-3.5 w-3.5" />
                        {(post.commentsCount || 0).toLocaleString()}
                      </span>
                    </div>
                    <Link
                      href={`/posts/${encodeURIComponent(post.id)}`}
                      className="font-semibold text-foreground hover:text-primary"
                    >
                      View Permalink
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
