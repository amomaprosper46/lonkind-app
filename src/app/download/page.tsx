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
  ExternalLink,
  Radio,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PublicFooter } from '@/components/social/public-footer';
import { safeJsonLd } from '@/lib/safe-json-ld';

const APK_VERSION = '1.3.9';
const APK_VERSION_CODE = 14;
const APKPURE_URL = 'https://apkpure.com/lonkind/com.lonkind.app';

const RELEASE_NOTES: Record<string, string> = {
  '1.3.9': 'Invite-only Groups with creator-protected role & admin controls, group calls, admin-created group messaging boxes, Open CODM native game launcher + fallback UI, and dockable Top/Bottom Square & Rectangle Live mini-player + Android Picture-in-Picture.',
  '1.3.8': 'Ultra-compressed standalone Android APK: replaced heavy splash & icon PNGs with XML drawables, stripped unused locale tables and duplicate assets while preserving 100% offline-resilient UI & features.',
  '1.3.7': 'Standalone offline-resilient Android app (bundled local UI independent of live site URL), compressed R8 build, Gaming screen-record auto-arm & frame-1 loopback capture fix, synced 1v1 PK Battles, upgraded photo/video Gallery downloader, and security hardening.',
  '1.3.6': 'Zero-Lag Gaming Live Engine: per-game profiles (CODM, PUBG, Free Fire, eFootball, MLBB, Roblox), reusable native capture buffers with backpressure frame dropping, 1-tap Open Game launcher, landscape game auto-resize, and zero-drop Camera <-> Game track switching.',
  '1.3.5': 'Background Gaming Live fix: keeps Android WebView, mic & MediaProjection WebRTC frames streaming cleanly when minimized behind CODM or any game + 1-tap Minimize & Play button.',
  '1.3.4': 'Direct Video Gallery saver (Movies/Lonkind), public post view counts & Author Views Dashboard, Follow social actions, phone-primary sign-up, welcome emails, and top clickable notifications with loud chime & exact-comment jump.',
  '1.3.3': 'Native MediaStore photo/video downloader, instant feed video frame previews, opaque full-screen video & Live playback, instant host-end exit, silent refresh, and support redirect routing.',
  '1.3.2': 'Native Android Gaming Live (MediaProjection phone screen + game audio capture) and real physical front/back camera switching.',
  '1.3.1': 'Rotating HomeFeed refresh, in-app & phone Back navigation, clean Live Controls + Tools drawer, Reels safe-area lift, 3-dot media Download (Lonkind badge) & Share, DM tap fix, and self-likes.',
  '1.3.0': 'Verified tick badge, Lonkind loader, readable DMs with photo/video messaging, profile & search improvements, and Pull-to-Refresh.',
};

interface ReleaseArchiveEntry {
  version: string;
  filename: string;
  href: string;
  sizeMb: string;
  sha256: string;
  notes: string;
  isLatest: boolean;
}

function compareSemverDesc(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function getAndroidBuildInfo() {
  let sizeMb = '3.94 MB';
  let apkSha256 = 'Verified on download';
  let certSha256 = 'Verified via assetlinks.json';
  const releases: ReleaseArchiveEntry[] = [];

  try {
    const apkPath = path.join(process.cwd(), 'public', 'downloads', 'lonkind.apk');
    if (fs.existsSync(apkPath)) {
      const buf = fs.readFileSync(apkPath);
      sizeMb = `${(buf.byteLength / (1024 * 1024)).toFixed(2)} MB`;
      apkSha256 = crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
    }
  } catch {}

  try {
    const releasesDir = path.join(process.cwd(), 'public', 'downloads', 'releases');
    if (fs.existsSync(releasesDir)) {
      const files = fs
        .readdirSync(releasesDir)
        .filter((f) => /^Lonkind-v[\d.]+\.apk$/i.test(f));

      const parsed = files
        .map((filename) => {
          const match = filename.match(/^Lonkind-v([\d.]+)\.apk$/i);
          const version = match ? match[1] : '0.0.0';
          const fullPath = path.join(releasesDir, filename);
          const buf = fs.readFileSync(fullPath);
          return {
            version,
            filename,
            href: `/downloads/releases/${filename}`,
            sizeMb: `${(buf.byteLength / (1024 * 1024)).toFixed(2)} MB`,
            sha256: crypto.createHash('sha256').update(buf).digest('hex').toUpperCase(),
            notes:
              RELEASE_NOTES[version] ||
              'Official signed Lonkind Android APK build.',
            isLatest: version === APK_VERSION,
          };
        })
        .sort((a, b) => compareSemverDesc(a.version, b.version));

      releases.push(...parsed);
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

  return { sizeMb, apkSha256, certSha256, releases };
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
      `Get Lonkind v${APK_VERSION} directly for Android. Watch live streams, go live, stream games, chat, and connect globally.`,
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
  const {
    sizeMb: APK_SIZE_LABEL,
    apkSha256: APK_SHA256,
    certSha256: SIGNING_CERT_SHA256,
    releases: APK_RELEASES,
  } = getAndroidBuildInfo();

  const softwareAppSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Lonkind',
    operatingSystem: 'Android',
    applicationCategory: 'SocialNetworkingApplication',
    softwareVersion: APK_VERSION,
    fileSize: APK_SIZE_LABEL,
    downloadUrl: 'https://lonkind.com/downloads/lonkind.apk',
    installUrl: APKPURE_URL,
    url: 'https://lonkind.com/download',
    identifier: 'com.lonkind.app',
    sameAs: [APKPURE_URL],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(softwareAppSchema) }}
      />
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur-md">
        <div className="container max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-extrabold text-lg tracking-tight">
            <Image
              src="/icon-192x192.png?v=7"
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
              src="/icon-192x192.png?v=7"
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
            <Button asChild variant="secondary" size="lg" className="font-semibold rounded-xl gap-2">
              <a href={APKPURE_URL} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
                Get It on APKPure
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

        {APK_RELEASES.length > 0 && (
          <Card className="border-border/70">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Download className="h-4 w-4 text-primary" />
                All Releases (Current &amp; Older Versions)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {APK_RELEASES.map((rel) => (
                <div
                  key={rel.version}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/20 p-3.5"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-foreground">
                        Lonkind v{rel.version}
                      </span>
                      <Badge
                        variant={rel.isLatest ? 'default' : 'secondary'}
                        className="text-[10px] font-bold"
                      >
                        {rel.isLatest ? 'Latest' : 'Previous'}
                      </Badge>
                      <span className="text-xs text-muted-foreground font-medium">
                        {rel.sizeMb}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {rel.notes}
                    </p>
                    <p className="text-[10px] text-muted-foreground/80 font-mono truncate">
                      SHA-256: {rel.sha256}
                    </p>
                  </div>
                  <Button
                    asChild
                    size="sm"
                    variant={rel.isLatest ? 'default' : 'outline'}
                    className="rounded-lg font-semibold shrink-0 gap-1.5"
                  >
                    <a href={rel.href} download={rel.filename}>
                      <Download className="h-3.5 w-3.5" />
                      Download v{rel.version}
                    </a>
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </main>

      <PublicFooter />
    </div>
  );
}
