import type { Metadata } from 'next';
import { adminDb } from '@/lib/firebase-admin';
import {
  sanitizePublicCreatorProfile,
  serializePublicPost,
  type PublicCreatorProfileData,
  type SerializedPublicPost,
} from '@/lib/public-profile';
import ProfilePageClient from './profile-page-client';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com';

async function resolveCreatorProfileData(
  rawHandle: string,
  includePosts: boolean
): Promise<{
  profile: PublicCreatorProfileData;
  posts: SerializedPublicPost[];
  isPrivate: boolean;
}> {
  const decoded = decodeURIComponent(rawHandle || '').trim();
  const cleanHandle = decoded.replace(/^@/, '');

  let profile = sanitizePublicCreatorProfile('', null, cleanHandle);
  let posts: SerializedPublicPost[] = [];

  try {
    if (cleanHandle) {
      let snap = await adminDb
        .collection('users')
        .where('handle', '==', cleanHandle)
        .limit(1)
        .get();

      if (snap.empty && cleanHandle !== cleanHandle.toLowerCase()) {
        snap = await adminDb
          .collection('users')
          .where('handle', '==', cleanHandle.toLowerCase())
          .limit(1)
          .get();
      }

      let resolvedDoc: FirebaseFirestore.DocumentSnapshot | null = !snap.empty ? snap.docs[0]! : null;
      if (!resolvedDoc) {
        const uidSnap = await adminDb.collection('users').doc(cleanHandle).get().catch(() => null);
        if (uidSnap?.exists) resolvedDoc = uidSnap;
      }

      if (resolvedDoc && resolvedDoc.exists) {
        const userDoc = resolvedDoc;
        profile = sanitizePublicCreatorProfile(userDoc.id, userDoc.data() || {}, cleanHandle);

        if (includePosts && profile.followerPrivacy !== 'private') {
          try {
            const postsSnap = await adminDb
              .collection('posts')
              .where('author.uid', '==', userDoc.id)
              .limit(20)
              .get();

            posts = postsSnap.docs
              .map((docSnap) => serializePublicPost(docSnap.id, docSnap.data()))
              .filter((p): p is SerializedPublicPost => p !== null)
              .sort((a, b) => (b.timestamp?.seconds || 0) - (a.timestamp?.seconds || 0));
          } catch (postsErr) {
            console.warn('[Profile SSR] Public posts lookup fallback:', postsErr);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[Profile generateMetadata] Firestore lookup fallback:', err);
  }

  return {
    profile,
    posts,
    isPrivate: profile.followerPrivacy === 'private',
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const { handle } = await params;
  const { profile, isPrivate } = await resolveCreatorProfileData(handle, false);
  const canonicalUrl = `${SITE_URL}/profile/${encodeURIComponent(profile.handle)}`;
  const pageTitle = profile.found
    ? `${profile.name} (@${profile.handle})`
    : `@${profile.handle} on Lonkind`;
  const description = profile.bio
    ? `${profile.bio.slice(0, 155)}${profile.bio.length > 155 ? '…' : ''}`
    : `Follow ${profile.name} (@${profile.handle}) on Lonkind to watch live streams, clips, and community updates.`;

  const previewImage = profile.coverUrl || profile.avatarUrl || `${SITE_URL}/og-banner.png`;

  return {
    title: pageTitle,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: isPrivate
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      title: `${profile.name} (@${profile.handle}) | Lonkind`,
      description,
      url: canonicalUrl,
      siteName: 'Lonkind',
      type: 'profile',
      username: profile.handle,
      images: [
        {
          url: previewImage,
          width: 1200,
          height: 630,
          alt: `${profile.name} (@${profile.handle}) on Lonkind`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      site: '@lonkind',
      title: `${profile.name} (@${profile.handle}) | Lonkind`,
      description,
      images: [previewImage],
    },
  };
}

export default async function CreatorProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const { profile, posts } = await resolveCreatorProfileData(handle, true);
  const canonicalUrl = `${SITE_URL}/profile/${encodeURIComponent(profile.handle)}`;

  const jsonLd = profile.found
    ? {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        mainEntity: {
          '@type': 'Person',
          name: profile.name,
          alternateName: `@${profile.handle}`,
          description: profile.bio || undefined,
          image: profile.avatarUrl || profile.coverUrl || undefined,
          url: canonicalUrl,
        },
      }
    : null;

  return (
    <>
      {jsonLd && <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>}
      <ProfilePageClient
        initialPublicProfile={profile}
        initialPublicPosts={posts}
      />
    </>
  );
}
