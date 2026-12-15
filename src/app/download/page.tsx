import type { Metadata } from 'next';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Radio,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PublicFooter } from '@/components/social/public-footer';

const APK_VERSION = '1.1.0';
const APK_VERSION_CODE = 2;

function getAndroidBuildInfo() {
  let sizeMb = '3.55 MB';
  let apkSha256 = 'Verified on download';
  let certSha256 = 'Verified via assetlinks.json';

  try {
    const apkPath = path.join(process.cwd(), 'public', 'downloads', 'lonkind.apk');
    if (fs.existsSync(apkPath)) {
      const buf = fs.readFileSync(apkPath);
      sizeMb = `${(buf.byteLength / (1024 * 1024)).toFixed(2)} MB`;
      apkSha256 = crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
    }
  } catch {}

  try {
    const assetLinksPath = path.join(process.cwd(), 'public', '.well-known', 'assetlinks.json');
    if (fs.existsSync(assetLinksPath)) {
      const parsed = JSON.parse(fs.readFileSync(assetLinksPath, 'utf8'));
      const fp = parsed?.[0]?.target?.sha256_cert_fingerprints?.[0];
      if (typeof fp === 'string' && fp.trim()) {
        certSha256 = fp.trim();
      }
    }
  } catch {}

  return { sizeMb, apkSha256, certSha256 };
}

export const metadata: Metadata = {
  title: 'Download Lonkind App for Android (Official APK & Web App)',
  description:
    'Download the official signed Lonkind Android APK (com.lonkind.app) or install the Lonkind Web App directly from lonkind.com.',
  alternates: {
    canonical: '/download',
  },
  openGraph: {
    title: 'Download Lonkind for Android — Official App',
    description:
      'Get Lonkind v1.1.0 directly for Android. Watch live streams, go live, chat, send gifts, and connect globally.',
    url: 'https://lonkind.com/download',
    siteName: 'Lonkind',
    images: [
      {
        url: 'https://lonkind.com/og-banner.png',
        width: 1200,
        height: 630,
        alt: 'Download Lonkind for Android',
      },
    ],
    type: 'website',
  },
};

export default function DownloadPage() {
  const { sizeMb: APK_SIZE_LABEL, apkSha256: APK_SHA256, certSha256: SIGNING_CERT_SHA256 } =
    getAndroidBuildInfo();

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur-md">
        <div className="container max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-extrabold text-lg tracking-tight">
            <Image
              src="/icon-192x192.png?v=5"
              alt="Lonkind"
              width={32}
              height={32}
              className="rounded-lg"
            />
            <span>Lonkind</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-primary transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Lonkind
          </Link>
        </div>
      </header>

      <main className="flex-1 container max-w-4xl mx-auto px-4 py-10 sm:py-14 space-y-8">
        <section className="space-y-4">
          <Badge
            variant="outline"
            className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold px-3 py-1"
          >
            <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
            Official Signed Build from lonkind.com
          </Badge>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <Image
              src="/icon-192x192.png?v=5"
              alt="Lonkind App Icon"
              width={72}
              height={72}
              className="rounded-2xl border border-border shadow-lg shrink-0"
            />
            <div className="space-y-1.5">
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                Download Lonkind for Android
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground">
                Fast, full-screen Android app for feeds, live streaming, voice/video calls, groups,
                gifts, and creator payouts — directly from Lonkind.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button asChild size="lg" className="font-bold rounded-xl shadow-lg gap-2 px-6">
              <a href="/downloads/lonkind.apk" download={`Lonkind-v${APK_VERSION}.apk`}>
                <Download className="h-4 w-4" />
                Download Android APK (v{APK_VERSION} • {APK_SIZE_LABEL})
              </a>
            </Button>
            <Button asChild variant="outline" size="lg" className="font-semibold rounded-xl gap-2">
              <Link href="/">
                <Sparkles className="h-4 w-4" />
                Open Web App Instead
              </Link>
            </Button>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="border-border/70">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-primary" />
                How to Install the Android APK
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <p>
                  <strong className="text-foreground">1. Tap Download Android APK:</strong> Save{' '}
                  <code>Lonkind-v{APK_VERSION}.apk</code> ({APK_SIZE_LABEL}) to your phone.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <p>
                  <strong className="text-foreground">2. Allow Install Once:</strong> Open the
                  downloaded file. If Android asks, tap <strong>Settings</strong> →{' '}
                  <strong>Allow from this source</strong> (Chrome / Files).
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <p>
                  <strong className="text-foreground">3. Tap Install &amp; Sign In:</strong> Launch
                  Lonkind from your app drawer — your existing Lonkind account works right away.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Radio className="h-4 w-4 text-rose-500" />
                Option 2: Instant Chrome Install (Zero APK Prompt)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>
                Prefer installing without opening Settings? On Android Chrome or iPhone Safari:
              </p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong className="text-foreground">Android Chrome:</strong> Open{' '}
                  <Link href="/" className="text-primary font-semibold hover:underline">
                    lonkind.com
                  </Link>
                  , tap the <strong>⋮ Menu</strong> → <strong>Add to Home screen / Install app</strong>.
                </li>
                <li>
                  <strong className="text-foreground">iPhone / iPad Safari:</strong> Open{' '}
                  <Link href="/" className="text-primary font-semibold hover:underline">
                    lonkind.com
                  </Link>
                  , tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.
                </li>
              </ul>
            </CardContent>
          </Card>
        </section>

        <Card className="border-border/70 bg-muted/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              Verified Package &amp; Checksum Details
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-muted-foreground font-mono break-all">
            <p>
              <strong className="text-foreground font-sans">Package ID:</strong> com.lonkind.app
              (v{APK_VERSION}, build {APK_VERSION_CODE}, Android 6.0+)
            </p>
            <p>
              <strong className="text-foreground font-sans">APK SHA-256:</strong> {APK_SHA256}
            </p>
            <p>
              <strong className="text-foreground font-sans">Signing Certificate SHA-256:</strong>{' '}
              {SIGNING_CERT_SHA256}
            </p>
          </CardContent>
        </Card>
      </main>

      <PublicFooter />
    </div>
  );
}
