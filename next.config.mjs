/** @type {import('next').NextConfig} */
const isCapacitorBuild = process.env.CAPACITOR_BUILD === '1';

const nextConfig = {
  ...(isCapacitorBuild
    ? {
        output: 'export',
        trailingSlash: true,
      }
    : {}),

  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'placehold.co',
        pathname: '/**',
      },
    ],
  },

  typescript: {
    // Strict `tsc --noEmit` runs in `npm run ci` before deploy; skipping duplicate build-time check keeps Firebase Hosting deploys fast
    ignoreBuildErrors: true,
  },

  productionBrowserSourceMaps: false,

  serverExternalPackages: [
    '@genkit-ai/core',
    '@genkit-ai/google-genai',
    'genkit',
    '@opentelemetry/instrumentation',
    'require-in-the-middle',
  ],

  experimental: {
    cpus: 1,
    workerThreads: false,
    serverActions: {
      bodySizeLimit: '4.5mb',
    },
  },

  ...(isCapacitorBuild
    ? {}
    : {
        async headers() {
          return [
            {
              source: '/manifest.json',
              headers: [
                { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
              ],
            },
            {
              source: '/sw.js',
              headers: [
                { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
              ],
            },
            {
              source: '/gifts/:path*',
              headers: [
                { key: 'Access-Control-Allow-Origin', value: '*' },
                { key: 'Access-Control-Allow-Methods', value: 'GET, HEAD, OPTIONS' },
              ],
            },
            {
              source: '/(.*)',
              headers: [
                { key: 'X-Content-Type-Options', value: 'nosniff' },
                { key: 'X-Frame-Options', value: 'DENY' },
                { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                {
                  key: 'Strict-Transport-Security',
                  value: 'max-age=63072000; includeSubDomains; preload',
                },
                {
                  key: 'Permissions-Policy',
                  value: 'camera=(self), microphone=(self), geolocation=(self)',
                },
              ],
            },
          ];
        },
      }),
};

export default nextConfig;
