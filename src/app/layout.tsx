
import type { Metadata } from 'next';
import './globals.css';
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/theme-provider";
import { FirebaseErrorListener } from '@/components/FirebaseErrorListener';
import ConnectivityProvider from '@/components/connectivity-provider';
import CapacitorRuntimeBridge from '@/components/capacitor-runtime-bridge';
import PwaInstaller from '@/components/pwa-installer';
import GlobalCallListener from '@/components/social/global-call-listener';
import { LonkindPermissionDialog } from '@/components/lonkind-permission-dialog';
import { safeJsonLd } from '@/lib/safe-json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://lonkind.com';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Lonkind — Connect, Share, Chat & Go Live',
    template: '%s | Lonkind',
  },
  description:
    'Lonkind is a global social media platform packed with features — share posts and videos, join communities, chat and call in real time, explore AI tools, earn as a creator, and go live.',
  keywords: [
    'Lonkind',
    'social media',
    'social network',
    'creator community',
    'messaging',
    'groups',
    'videos',
    'live streaming',
    'virtual gifts',
  ],
  authors: [{ name: 'Prosper Amoma', url: SITE_URL }],
  creator: 'Prosper Amoma',
  publisher: 'Lonkind',
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  manifest: '/manifest.json?v=7',
  icons: {
    icon: [
      { url: '/favicon.ico?v=7', sizes: 'any' },
      { url: '/icon-192x192.png?v=7', type: 'image/png', sizes: '192x192' },
      { url: '/logo.png?v=7', type: 'image/png', sizes: '512x512' },
    ],
    shortcut: '/favicon.ico?v=7',
    apple: '/icon-192x192.png?v=7',
  },
  openGraph: {
    title: 'Lonkind — Connect, Share, Chat & Go Live',
    description:
      'A global social media platform packed with feeds, videos, communities, real-time messaging & calls, AI tools, creator monetization, and live streaming.',
    url: SITE_URL,
    siteName: 'Lonkind',
    images: [
      {
        url: '/og-banner.png',
        width: 1200,
        height: 630,
        alt: 'Lonkind — Global Social Media & Creator Platform',
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    site: '@lonkind',
    creator: '@lonkind',
    title: 'Lonkind — Connect, Share, Chat & Go Live',
    description:
      'A global social media platform packed with feeds, videos, communities, real-time messaging & calls, AI tools, creator monetization, and live streaming.',
    images: ['/og-banner.png'],
  },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="application-name" content="Lonkind" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Lonkind" />
        <meta name="theme-color" content="#000000" />
        <link rel="apple-touch-icon" href="/icon-192x192.png?v=7" />
        <link rel="preconnect" href="https://firestore.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://identitytoolkit.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://firebasestorage.googleapis.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://firestore.googleapis.com" />
        <link rel="dns-prefetch" href="https://identitytoolkit.googleapis.com" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: safeJsonLd({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Organization',
                  '@id': `${SITE_URL}/#organization`,
                  name: 'Lonkind',
                  alternateName: ['Lonkind Social', 'Lonkind Live', 'Lonkind Technologies'],
                  legalName: 'Lonkind Technologies',
                  url: SITE_URL,
                  logo: `${SITE_URL}/logo.png`,
                  email: 'support@lonkind.com',
                  description:
                    'Lonkind (lonkind.com) is an independent creator-first live social network for interactive live streams, voice communities, creator monetization, and AI tools.',
                },
                {
                  '@type': 'WebSite',
                  '@id': `${SITE_URL}/#website`,
                  name: 'Lonkind',
                  alternateName: 'Lonkind — Live Creators, Voice Social & Communities',
                  url: SITE_URL,
                  publisher: { '@id': `${SITE_URL}/#organization` },
                  potentialAction: {
                    '@type': 'SearchAction',
                    target: `${SITE_URL}/creators?q={search_term_string}`,
                    'query-input': 'required name=search_term_string',
                  },
                },
                {
                  '@type': 'MobileApplication',
                  name: 'Lonkind',
                  operatingSystem: 'Android',
                  applicationCategory: 'SocialNetworkingApplication',
                  softwareVersion: '1.3.8',
                  downloadUrl: `${SITE_URL}/download`,
                  url: `${SITE_URL}/download`,
                  identifier: 'com.lonkind.app',
                  sameAs: ['https://apkpure.com/lonkind/com.lonkind.app'],
                  offers: {
                    '@type': 'Offer',
                    price: '0',
                    priceCurrency: 'USD',
                  },
                },
              ],
            }),
          }}
        />
      </head>

      <body className="font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          <FirebaseErrorListener />
          <LonkindPermissionDialog />

          <ConnectivityProvider>
            <div className="min-h-screen flex flex-col bg-background text-foreground">
              <CapacitorRuntimeBridge />
              <PwaInstaller />
              <GlobalCallListener />
              {children}
            </div>
          </ConnectivityProvider>

          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}