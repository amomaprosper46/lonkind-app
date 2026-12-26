import type { MetadataRoute } from 'next';

const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com').replace(/\/$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/about',
          '/ai',
          '/communities',
          '/communities/',
          '/creators',
          '/download',
          '/contact',
          '/help',
          '/live',
          '/posts',
          '/posts/',
          '/support',
          '/marketplace',
          '/rules',
          '/privacy',
          '/privacy-policy',
          '/terms',
          '/refund-policy',
          '/profile/',
        ],
        disallow: [
          '/admin',
          '/admin/',
          '/settings',
          '/settings/',
          '/api/',
          '/verify-email',
          '/auth/',
          '/dev/',
          '/signup',
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
