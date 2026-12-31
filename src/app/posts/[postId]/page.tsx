import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowUpRight, Heart, MessageCircle, Share2, BadgeCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { PublicNavHeader } from '@/components/social/public-nav-header';
import { PublicFooter } from '@/components/social/public-footer';
import { fetchPopularPublicPostById } from '@/lib/public-discovery-seo';
import { safeJsonLd } from '@/lib/safe-json-ld';

export const revalidate = 120;

type PublicPostPageProps = {
  params: Promise<{ postId: string }>;
};

export async function generateMetadata({ params }: PublicPostPageProps): Promise<Metadata> {
  const { postId } = await params;
  const entry = await fetchPopularPublicPostById(postId);
  if (!entry) {
    return {
      title: 'Post Not Available — Lonkind',
      robots: { index: false, follow: false },
    };
  }

  const { post } = entry;
  const snippet = (post.content || `${post.author.name} (@${post.author.handle}) posted on Lonkind`).slice(0, 155);
  const title = `${post.author.name} (@${post.author.handle}) on Lonkind — Public Creator Post`;
  const previewImage = post.imageUrl || post.author.avatarUrl || 'https://lonkind.com/og-banner.png';

  return {
    title,
    description: snippet,
    alternates: {
      canonical: `/posts/${encodeURIComponent(post.id)}`,
    },
    openGraph: {
      title,
      description: snippet,
      url: `https://lonkind.com/posts/${encodeURIComponent(post.id)}`,
      siteName: 'Lonkind',
      images: [{ url: previewImage, width: 1200, height: 630, alt: title }],
      type: 'article',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: snippet,
      images: [previewImage],
    },
  };
}

export default async function PublicPopularPostDetailPage({ params }: PublicPostPageProps) {
  const { postId } = await params;
  const entry = await fetchPopularPublicPostById(postId);
  if (!entry) {
    notFound();
  }

  const { post, createdAtIso } = entry;

  const postText =
    (post.content && post.content.trim()) ||
    `Public post by ${post.author.name} on Lonkind`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SocialMediaPosting',
    headline: postText.slice(0, 110),
    text: postText,
    articleBody: postText,
    datePublished: createdAtIso || '2026-12-01T00:00:00.000Z',
    url: `https://lonkind.com/posts/${encodeURIComponent(post.id)}`,
    image: post.imageUrl ? [post.imageUrl] : undefined,
    author: {
      '@type': 'Person',
      name: post.author.name,
      url: `https://lonkind.com/profile/${encodeURIComponent(post.author.handle)}`,
    },
    publisher: { '@id': 'https://lonkind.com/#organization' },
    interactionStatistic: [
      {
        '@type': 'InteractionCounter',
        interactionType: 'https://schema.org/LikeAction',
        userInteractionCount: post.likesCount || 0,
      },
      {
        '@type': 'InteractionCounter',
        interactionType: 'https://schema.org/CommentAction',
        userInteractionCount: post.commentsCount || 0,
      },
    ],
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PublicNavHeader active="posts" />

      <main className="flex-1 container max-w-3xl mx-auto px-4 py-10 space-y-6">
        <Link
          href="/posts"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Popular Posts on Lonkind
        </Link>

        <Card>
          <CardContent className="p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <Link
                href={`/profile/${encodeURIComponent(post.author.handle)}`}
                className="flex items-center gap-3 group"
              >
                <img
                  src={post.author.avatarUrl || '/logo.png'}
                  alt={post.author.name}
                  width={48}
                  height={48}
                  className="h-12 w-12 rounded-full object-cover border border-border"
                />
                <div>
                  <div className="flex items-center gap-1.5 font-extrabold text-base group-hover:underline">
                    <span>{post.author.name}</span>
                    {post.author.isProfessional && <BadgeCheck className="h-4 w-4 text-sky-500" />}
                  </div>
                  <div className="text-xs text-muted-foreground">@{post.author.handle} • Lonkind Creator</div>
                </div>
              </Link>

              {createdAtIso && (
                <time dateTime={createdAtIso} className="text-xs text-muted-foreground">
                  {createdAtIso.slice(0, 10)}
                </time>
              )}
            </div>

            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              {post.author.name} on Lonkind
            </h1>

            {post.content && (
              <p className="text-base leading-relaxed whitespace-pre-line text-foreground">
                {post.content}
              </p>
            )}

            {post.imageUrl && (
              <img
                src={post.imageUrl}
                alt={`Shared photo by ${post.author.name} on Lonkind`}
                width={900}
                height={560}
                className="w-full max-h-[520px] object-cover rounded-xl border border-border/60"
              />
            )}

            {post.videoUrl && (
              <video
                src={post.videoUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[480px] rounded-xl bg-black border border-border/60"
              />
            )}

            <div className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-5 text-sm text-muted-foreground font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <Heart className="h-4 w-4" />
                  {(post.likesCount || 0).toLocaleString()} reactions
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MessageCircle className="h-4 w-4" />
                  {(post.commentsCount || 0).toLocaleString()} comments
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Share2 className="h-4 w-4" />
                  {(post.sharesCount || 0).toLocaleString()} shares
                </span>
              </div>

              <Link
                href={`/?post=${encodeURIComponent(post.id)}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-5 py-2 text-xs sm:text-sm font-bold hover:opacity-90"
              >
                Join Conversation on Lonkind
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>

      <PublicFooter />
    </div>
  );
}
