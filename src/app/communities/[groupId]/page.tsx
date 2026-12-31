import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Users, ArrowUpRight, Heart, MessageCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicNavHeader } from '@/components/social/public-nav-header';
import { PublicFooter } from '@/components/social/public-footer';
import { fetchPublicCommunityById } from '@/lib/public-discovery-seo';
import { safeJsonLd } from '@/lib/safe-json-ld';

export const revalidate = 120;

type CommunityDetailProps = {
  params: Promise<{ groupId: string }>;
};

export async function generateMetadata({ params }: CommunityDetailProps): Promise<Metadata> {
  const { groupId } = await params;
  const data = await fetchPublicCommunityById(groupId);
  if (!data) {
    return {
      title: 'Community Not Found — Lonkind',
      robots: { index: false, follow: false },
    };
  }

  const { community } = data;
  const title = `${community.name} — Lonkind Community`;
  const description = community.description || `Join ${community.name} on Lonkind (lonkind.com).`;

  return {
    title,
    description,
    alternates: {
      canonical: `/communities/${encodeURIComponent(community.id)}`,
    },
    openGraph: {
      title,
      description,
      url: `https://lonkind.com/communities/${encodeURIComponent(community.id)}`,
      siteName: 'Lonkind',
      images: [
        {
          url: community.coverUrl && !community.coverUrl.includes('placehold.co')
            ? community.coverUrl
            : 'https://lonkind.com/og-banner.png',
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      type: 'website',
    },
  };
}

export default async function PublicCommunityDetailPage({ params }: CommunityDetailProps) {
  const { groupId } = await params;
  const data = await fetchPublicCommunityById(groupId);
  if (!data) {
    notFound();
  }

  const { community, posts } = data;

  const forumText =
    (community.description && community.description.trim()) ||
    (posts[0]?.post?.content && posts[0].post.content.trim()) ||
    `Join ${community.name} (${community.category}) on Lonkind with ${community.memberCount.toLocaleString()} members.`;

  const forumImage =
    community.coverUrl && !community.coverUrl.includes('placehold.co')
      ? community.coverUrl
      : 'https://lonkind.com/og-banner.png';

  const publishedIso = community.createdAtIso || '2026-12-01T00:00:00.000Z';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'DiscussionForumPosting',
    headline: `${community.name} on Lonkind`,
    text: forumText,
    description: forumText,
    image: forumImage,
    datePublished: publishedIso,
    url: `https://lonkind.com/communities/${encodeURIComponent(community.id)}`,
    author: {
      '@type': 'Organization',
      name: 'Lonkind',
      url: 'https://lonkind.com',
    },
    interactionStatistic: {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/JoinAction',
      userInteractionCount: community.memberCount,
    },
    ...(posts.length > 0
      ? {
          comment: posts.slice(0, 5).map(({ post, createdAtIso }) => ({
            '@type': 'Comment',
            text:
              (post.content && post.content.trim()) ||
              `Shared a ${post.imageUrl ? 'photo' : 'post'} in ${community.name}`,
            ...(post.imageUrl ? { image: post.imageUrl } : {}),
            datePublished: createdAtIso || publishedIso,
            author: {
              '@type': 'Person',
              name: post.author.name,
              url: `https://lonkind.com/profile/${encodeURIComponent(post.author.handle)}`,
            },
            url: `https://lonkind.com/posts/${encodeURIComponent(post.id)}`,
          })),
        }
      : {}),
    isPartOf: { '@id': 'https://lonkind.com/#website' },
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PublicNavHeader active="communities" />

      <main className="flex-1 container max-w-4xl mx-auto px-4 py-10 space-y-8">
        <Link
          href="/communities"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          All Lonkind Communities
        </Link>

        <Card className="overflow-hidden">
          {community.coverUrl && !community.coverUrl.includes('placehold.co') && (
            <img
              src={community.coverUrl}
              alt={`${community.name} cover`}
              width={960}
              height={320}
              className="h-44 sm:h-56 w-full object-cover border-b border-border/60"
            />
          )}
          <CardContent className="p-6 sm:p-8 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{community.category}</Badge>
              <Badge variant="outline" className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                {community.memberCount.toLocaleString()} members
              </Badge>
            </div>

            <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
              {community.name} — Lonkind Community
            </h1>

            <p className="text-base text-muted-foreground leading-relaxed">
              {community.description}
            </p>

            <div className="pt-2 flex flex-wrap gap-3">
              <Link
                href={`/?view=group-details&groupId=${encodeURIComponent(community.id)}`}
                className="inline-flex items-center gap-2 rounded-full bg-primary text-primary-foreground px-5 py-2.5 text-sm font-bold hover:opacity-90"
              >
                Join {community.name} on Lonkind
                <ArrowUpRight className="h-4 w-4" />
              </Link>
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-full border border-border px-5 py-2.5 text-sm font-semibold hover:bg-muted/50"
              >
                Create Account
              </Link>
            </div>
          </CardContent>
        </Card>

        <section className="space-y-4">
          <h2 className="text-xl font-extrabold">Public Highlights in {community.name}</h2>
          {posts.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="p-6 text-sm text-muted-foreground">
                Sign in on Lonkind to post updates, reply with voice notes, and join live discussions inside{' '}
                <strong className="text-foreground">{community.name}</strong>.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {posts.map(({ post }) => (
                <Card key={post.id}>
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <Link
                        href={`/profile/${encodeURIComponent(post.author.handle)}`}
                        className="flex items-center gap-2.5 hover:underline"
                      >
                        <img
                          src={post.author.avatarUrl || '/logo.png'}
                          alt={post.author.name}
                          width={36}
                          height={36}
                          loading="lazy"
                          className="h-9 w-9 rounded-full object-cover border border-border"
                        />
                        <div>
                          <div className="text-sm font-bold">{post.author.name}</div>
                          <div className="text-xs text-muted-foreground">@{post.author.handle}</div>
                        </div>
                      </Link>
                      <Link
                        href={`/posts/${encodeURIComponent(post.id)}`}
                        className="text-xs font-bold text-primary hover:underline"
                      >
                        Read Post
                      </Link>
                    </div>
                    {post.content && (
                      <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-line line-clamp-4">
                        {post.content}
                      </p>
                    )}
                    <div className="flex items-center gap-4 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3.5 w-3.5" />
                        {(post.likesCount || 0).toLocaleString()}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="h-3.5 w-3.5" />
                        {(post.commentsCount || 0).toLocaleString()}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
