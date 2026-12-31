import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const stageDir = path.join(repoRoot, '.capacitor-stage');
const assetsPublicDir = path.join(repoRoot, 'android', 'app', 'src', 'main', 'assets', 'public');

const PUBLIC_EXCLUDES = new Set([
  'downloads',
  'gifts',
  'og-banner.png',
  'logo (2).png',
  'sw.js',
  'sw.js.map',
]);

function copyFilteredDir(srcDir, destDir, isPublicRoot = false) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (isPublicRoot) {
      if (
        PUBLIC_EXCLUDES.has(entry.name) ||
        entry.name.startsWith('workbox-') ||
        entry.name.startsWith('swe-worker-')
      ) {
        continue;
      }
    }
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyFilteredDir(srcPath, destPath, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function writeClientRedirectPage(relPath, targetHref, label) {
  const fullPath = path.join(stageDir, 'src', 'app', relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(
    fullPath,
    `'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { LonkindLoader } from '@/components/ui/lonkind-loader';

export default function CapacitorRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace(${JSON.stringify(targetHref)});
  }, [router]);
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground p-6 text-center">
      <LonkindLoader variant="inline" label="Opening ${label}..." />
      <Link href=${JSON.stringify(targetHref)} className="text-sm font-semibold text-primary underline">
        Continue to ${label}
      </Link>
    </div>
  );
}
`,
    'utf8'
  );
}

function writeStaticDownloadPage() {
  const fullPath = path.join(stageDir, 'src', 'app', 'download', 'page.tsx');
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(
    fullPath,
    `'use client';
import Link from 'next/link';
import { ArrowLeft, ExternalLink, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function StandaloneApkDownloadPage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Smartphone className="h-5 w-5 text-primary" />
            Lonkind for Android
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          <p>
            You are running the standalone Lonkind Android app with bundled local interface assets.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/">
                <ArrowLeft className="h-4 w-4 mr-1.5" />
                Back to App
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href="https://lonkind.com/download" target="_blank" rel="noopener noreferrer">
                Check Latest Release
                <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
`,
    'utf8'
  );
}

function main() {
  console.log('[CapacitorBundle] Preparing isolated static export workspace...');
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    const rootFiles = [
      'package.json',
      'tsconfig.json',
      'next.config.mjs',
      'postcss.config.mjs',
      'tailwind.config.ts',
      'components.json',
      '.env',
      '.env.local',
      'next-env.d.ts',
    ];
    for (const file of rootFiles) {
      const src = path.join(repoRoot, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(stageDir, file));
      }
    }

    const nodeModulesTarget = path.join(repoRoot, 'node_modules');
    const nodeModulesLink = path.join(stageDir, 'node_modules');
    fs.symlinkSync(
      nodeModulesTarget,
      nodeModulesLink,
      process.platform === 'win32' ? 'junction' : 'dir'
    );

    copyFilteredDir(path.join(repoRoot, 'src'), path.join(stageDir, 'src'), false);
    copyFilteredDir(path.join(repoRoot, 'public'), path.join(stageDir, 'public'), true);

    // Strip server-only routes, API handlers, and dynamic SEO endpoints not needed in offline shell
    const stripPaths = [
      'src/middleware.ts',
      'src/proxy.ts',
      'src/app/api',
      'src/app/sitemap.ts',
      'src/app/robots.ts',
      'src/app/firebase-messaging-sw.js',
      'src/app/posts/[postId]',
      'src/app/communities/[groupId]',
      'src/app/live/[streamId]',
      'src/app/profile/[handle]',
      'src/app/dev',
    ];
    for (const rel of stripPaths) {
      fs.rmSync(path.join(stageDir, rel), { recursive: true, force: true });
    }

    // Replace root SSR HomePage metadata wrapper with static client entry for offline bundle
    fs.writeFileSync(
      path.join(stageDir, 'src', 'app', 'page.tsx'),
      `import type { Metadata } from 'next';
import SocialHomePage from '@/components/social/social-home-page';

export const metadata: Metadata = {
  title: 'Lonkind — Live Creators, Voice Chat & Communities',
  description: 'Lonkind standalone Android experience.',
};

export default function HomePage() {
  return <SocialHomePage />;
}
`,
      'utf8'
    );

    writeClientRedirectPage('privacy-policy/page.tsx', '/privacy/', 'Privacy Policy');
    writeClientRedirectPage('creators/page.tsx', '/?view=explore', 'Creators');
    writeClientRedirectPage('communities/page.tsx', '/?view=communities', 'Communities');
    writeClientRedirectPage('live/page.tsx', '/?view=live', 'Lonkind Live');
    writeClientRedirectPage('posts/page.tsx', '/?view=home', 'Popular Posts');
    writeStaticDownloadPage();

    console.log('[CapacitorBundle] Running static Next.js export (CAPACITOR_BUILD=1)...');
    execSync('npx next build --webpack', {
      cwd: stageDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        CAPACITOR_BUILD: '1',
      },
    });

    const exportedOutDir = path.join(stageDir, 'out');
    if (!fs.existsSync(path.join(exportedOutDir, 'index.html'))) {
      throw new Error('Static export failed: out/index.html was not generated.');
    }

    console.log('[CapacitorBundle] Syncing compiled bundle to android/app/src/main/assets/public...');
    fs.rmSync(assetsPublicDir, { recursive: true, force: true });
    copyFilteredDir(exportedOutDir, assetsPublicDir, true);

    // Preserve empty Capacitor/Cordova compatibility shims inside assets/public
    fs.writeFileSync(path.join(assetsPublicDir, 'cordova.js'), '', 'utf8');
    fs.writeFileSync(path.join(assetsPublicDir, 'cordova_plugins.js'), '', 'utf8');

    // Strip redundant oversized PNG icons & unused crawler/static bloat; alias logo.png -> compact icon-192x192.png (47 KB vs 282 KB)
    const icon192 = path.join(assetsPublicDir, 'icon-192x192.png');
    const logoPng = path.join(assetsPublicDir, 'logo.png');
    if (fs.existsSync(icon192)) {
      fs.copyFileSync(icon192, logoPng);
    }
    for (const extra of [
      '404',
      'downloads',
      'gifts',
      'og-banner.png',
      'logo (2).png',
      'icon-512x512.png',
      'icon.png',
      'apple-icon.png',
    ]) {
      const target = path.join(assetsPublicDir, extra);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }

    // Measure uncompressed asset footprint
    let totalBytes = 0;
    let fileCount = 0;
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p);
        else {
          fileCount += 1;
          totalBytes += fs.statSync(p).size;
        }
      }
    };
    walk(assetsPublicDir);
    console.log(
      `[CapacitorBundle] Done! Synced ${fileCount} files (${(totalBytes / (1024 * 1024)).toFixed(2)} MB uncompressed before APK zip).`
    );
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

main();
