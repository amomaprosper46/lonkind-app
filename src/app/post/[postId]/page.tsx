import type { Metadata } from 'next';
import SocialHomePage from '@/components/social/social-home-page';
import { fetchPublicGuestDiscoveryPayload } from '@/lib/public-feed-server';

const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com').replace(/\/+$/, '');

type PostPageProps = {
  params: Promise<{ postId: string }>;
};

export async function generateMetadata({ params }: PostPageProps): Promise<Metadata> {
  const { postId } = await params;
  const cleanPostId = decodeURIComponent(postId || '').trim();
  const payload = await fetchPublicGuestDiscoveryPayload({
    postId: cleanPostId,
    limit: 6,
  });

  const post = payload.focusedPost;
  const canonicalUrl = `${SITE_URL}/post/${encodeURIComponent(cleanPostId)}`;

  if (!post) {
    return {
      title: 'Post on Lonkind',
      description: 'Connect, share, chat, and go live on Lonkind.',
      alternates: { canonical: canonicalUrl },
      robots: { index: false, follow: true },
    };
  }

  const authorName = post.author?.name || 'Lonkind Creator';
  const authorHandle = post.author?.handle ? `@${post.author.handle}` : '';
  const title = `${authorName} ${authorHandle} on Lonkind`;
  const description = (post.content || `Check out ${authorName}'s post on Lonkind!`).slice(0, 160);
  const previewImage = post.imageUrl || post.author?.avatarUrl || `${SITE_URL}/og-banner.png`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'Lonkind',
      type: 'article',
      images: [{ url: previewImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      site: '@lonkind',
      title,
      description,
      images: [previewImage],
    },
  };
}

export default async function SharedPostPage({ params }: PostPageProps) {
  const { postId } = await params;
  const cleanPostId = decodeURIComponent(postId || '').trim();
  const initialGuestFeed = await fetchPublicGuestDiscoveryPayload({
    postId: cleanPostId,
    limit: 10,
  });

  return (
    <SocialHomePage
      initialGuestFeed={initialGuestFeed}
      initialFocusedPostId={cleanPostId}
    />
  );
}
