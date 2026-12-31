import type { MetadataRoute } from 'next';
import {
  fetchPopularPublicPosts,
  fetchPublicCommunitiesDirectory,
  fetchPublicCreatorsDirectory,
  fetchPublicLiveStreams,
} from '@/lib/public-discovery-seo';

const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com').replace(/\/$/, '');

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: 'daily', priority: 1.0 },
    { url: `${SITE_URL}/creators`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/live`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${SITE_URL}/communities`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/download`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${SITE_URL}/ai`, lastModified: now, changeFrequency: 'weekly', priority: 0.85 },
    { url: `${SITE_URL}/posts`, lastModified: now, changeFrequency: 'daily', priority: 0.85 },
    { url: `${SITE_URL}/marketplace`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${SITE_URL}/about`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/contact`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE_URL}/help`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE_URL}/support`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE_URL}/rules`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${SITE_URL}/privacy`, lastModified: now, changeFrequency: 'monthly', priority: 0.3 },
    { url: `${SITE_URL}/terms`, lastModified: now, changeFrequency: 'monthly', priority: 0.3 },
    { url: `${SITE_URL}/refund-policy`, lastModified: now, changeFrequency: 'monthly', priority: 0.3 },
  ];

  const [creators, communities, popularPosts, liveStreams] = await Promise.all([
    fetchPublicCreatorsDirectory(undefined, 100),
    fetchPublicCommunitiesDirectory(80),
    fetchPopularPublicPosts(100),
    fetchPublicLiveStreams(24),
  ]);

  const creatorEntries: MetadataRoute.Sitemap = creators.map((creator) => ({
    url: `${SITE_URL}/profile/${encodeURIComponent(creator.handle)}`,
    lastModified: now,
    changeFrequency: 'daily',
    priority: 0.75,
  }));

  const liveEntries: MetadataRoute.Sitemap = liveStreams.map((stream) => ({
    url: `${SITE_URL}/live/${encodeURIComponent(stream.roomId)}`,
    lastModified: now,
    changeFrequency: 'hourly',
    priority: 0.75,
  }));

  const communityEntries: MetadataRoute.Sitemap = communities.map((community) => ({
    url: `${SITE_URL}/communities/${encodeURIComponent(community.id)}`,
    lastModified: community.createdAtIso ? new Date(community.createdAtIso) : now,
    changeFrequency: 'daily',
    priority: 0.7,
  }));

  const postEntries: MetadataRoute.Sitemap = popularPosts.map((entry) => ({
    url: `${SITE_URL}/posts/${encodeURIComponent(entry.post.id)}`,
    lastModified: entry.createdAtIso ? new Date(entry.createdAtIso) : now,
    changeFrequency: 'weekly',
    priority: 0.65,
  }));

  // Deduplicate by canonical URL so search engines (Google, Bing) never receive duplicate <loc> entries
  const uniqueByUrl = new Map<string, MetadataRoute.Sitemap[number]>();
  for (const entry of [
    ...staticRoutes,
    ...creatorEntries,
    ...liveEntries,
    ...communityEntries,
    ...postEntries,
  ]) {
    if (!uniqueByUrl.has(entry.url)) {
      uniqueByUrl.set(entry.url, entry);
    }
  }

  return Array.from(uniqueByUrl.values());
}
