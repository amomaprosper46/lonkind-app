import type { MetadataRoute } from 'next';
import {
  fetchPopularPublicPosts,
  fetchPublicCommunitiesDirectory,
  fetchPublicCreatorsDirectory,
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
    { url: `${SITE_URL}/ai`, lastModified: now, changeFrequency: 'weekly', priority: 0.85 },
    { url: `${SITE_URL}/posts`, lastModified: now, changeFrequency: 'daily', priority: 0.85 },
    { url: `${SITE_URL}/about`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/download`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${SITE_URL}/marketplace`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${SITE_URL}/contact`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${SITE_URL}/help`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${SITE_URL}/support`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${SITE_URL}/rules`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/privacy`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE_URL}/terms`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE_URL}/refund-policy`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
  ];

  const [creators, communities, popularPosts] = await Promise.all([
    fetchPublicCreatorsDirectory(undefined, 80),
    fetchPublicCommunitiesDirectory(50),
    fetchPopularPublicPosts(50),
  ]);

  const creatorEntries: MetadataRoute.Sitemap = creators.map((creator) => ({
    url: `${SITE_URL}/profile/${encodeURIComponent(creator.handle)}`,
    lastModified: now,
    changeFrequency: 'daily',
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

  return [...staticRoutes, ...creatorEntries, ...communityEntries, ...postEntries];
}
