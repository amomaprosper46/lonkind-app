
import type { Metadata } from 'next';
import './globals.css';
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/theme-provider";
import { FirebaseErrorListener } from '@/components/FirebaseErrorListener';
import ConnectivityProvider from '@/components/connectivity-provider';
import PwaInstaller from '@/components/pwa-installer';
import GlobalCallListener from '@/components/social/global-call-listener';
import { LonkindPermissionDialog } from '@/components/lonkind-permission-dialog';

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
  manifest: '/manifest.json?v=5',
  icons: {
    icon: [
      { url: '/favicon.ico?v=5', sizes: 'any' },
      { url: '/icon-192x192.png?v=5', type: 'image/png', sizes: '192x192' },
      { url: '/logo.png?v=5', type: 'image/png', sizes: '512x512' },
    ],
    shortcut: '/favicon.ico?v=5',
    apple: '/icon-192x192.png?v=5',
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
        <link rel="apple-touch-icon" href="/icon-192x192.png?v=5" />
        <link rel="preconnect" href="https://firestore.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://identitytoolkit.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://firebasestorage.googleapis.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://firestore.googleapis.com" />
        <link rel="dns-prefetch" href="https://identitytoolkit.googleapis.com" />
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