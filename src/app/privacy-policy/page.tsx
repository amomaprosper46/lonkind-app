import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import {
  Shield,
  ArrowLeft,
  RefreshCw,
  Database,
  Lock,
  CreditCard,
  Globe,
  Cookie,
  Trash2,
  Mail,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicFooter } from '@/components/social/public-footer';

export const metadata: Metadata = {
  title: 'Privacy Policy — Lonkind Technologies',
  description:
    'Official Privacy Policy for Lonkind (lonkind.com), owned and operated globally by Lonkind Technologies (CAC, Nigeria): data collection, security practices, payment privacy, and global user rights (GDPR / CCPA).',
  alternates: { canonical: '/privacy' },
  openGraph: {
    title: 'Privacy Policy — Lonkind Technologies',
    description:
      'Official global Privacy Policy for Lonkind (lonkind.com), owned and operated by Lonkind Technologies.',
    url: 'https://lonkind.com/privacy',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind Privacy Policy' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Privacy Policy — Lonkind Technologies',
    description: 'Official global Privacy Policy for Lonkind (lonkind.com).',
    images: ['https://lonkind.com/og-banner.png'],
  },
};

const POLICY_VERSION = 'v3.6';
const LAST_UPDATED = 'December 7, 2026';

export default function PrivacyPolicyContent() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-40 w-full border-b bg-background/90 backdrop-blur-md">
        <div className="container max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-extrabold text-lg tracking-tight">
            <Image src="/logo.png" alt="Lonkind" width={32} height={32} className="rounded-lg" />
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
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-primary/40 bg-primary/10 text-primary font-semibold px-3 py-1"
            >
              <Shield className="h-3.5 w-3.5 mr-1.5" />
              Policy {POLICY_VERSION}
            </Badge>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground bg-muted/40 px-3 py-1 rounded-full border border-border/60">
              <RefreshCw className="h-3.5 w-3.5" />
              Last Updated: {LAST_UPDATED}
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">Privacy Policy</h1>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-3xl">
            <strong className="text-foreground">Lonkind</strong> (
            <strong className="text-foreground">lonkind.com</strong>) is owned and operated
            globally by <strong className="text-foreground">Lonkind Technologies</strong>, a
            company duly registered under the{' '}
            <strong className="text-foreground">Corporate Affairs Commission (CAC) of Nigeria</strong>.
            This Privacy Policy explains what personal data we collect, why we collect it, how we
            protect it, and what privacy rights you have worldwide.
          </p>
        </section>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Database className="h-5 w-5 text-sky-500" />
              1. Information We Collect
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong className="text-foreground">Account &amp; Verification Information:</strong>{' '}
                Your full name, a verified <code className="text-xs bg-muted px-1 rounded">@gmail.com</code>{' '}
                email address, a verified phone number (where applicable), Date of Birth (to confirm
                18+ eligibility), username, profile photo, and optional bio.
              </li>
              <li>
                <strong className="text-foreground">Content &amp; Activity:</strong> Posts,
                comments, uploaded media, live broadcasts, live chat messages, virtual gifts, and
                sponsored promotion submissions.
              </li>
              <li>
                <strong className="text-foreground">Transaction &amp; Payout Records:</strong>{' '}
                Non-sensitive purchase references, currency, Virtual Coin and creator earning
                balances, and payout destination details you submit to receive creator earnings.
              </li>
              <li>
                <strong className="text-foreground">Safety &amp; Anti-Fraud Data:</strong> Basic
                technical and network signals used to keep accounts secure, prevent spam, and verify
                genuine ad engagement.
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Lock className="h-5 w-5 text-emerald-500" />
              2. How We Protect &amp; Store Your Data
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              Lonkind Technologies hosts platform services on trusted cloud infrastructure
              (including <strong className="text-foreground">Google Firebase</strong> and Google
              Cloud) using encryption in transit and at rest, strict access controls, automated
              disaster-recovery safeguards, and ongoing anti-abuse protections designed to keep user
              accounts and transaction records safe.
            </p>
            <p>
              We do <strong className="text-foreground">not</strong> sell your personal data to
              third-party data brokers. We share data only with essential service providers (such as
              cloud hosting, SMS verification, and payment processing) under strict confidentiality
              obligations, or when required by applicable law.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-emerald-500/35 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-emerald-500" />
              3. Payment Processing Privacy
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              Payments and creator payout disbursements are processed by our authorized third-party
              payment gateway, <strong className="text-foreground">Flutterwave</strong>.
            </p>
            <p>
              <strong className="text-foreground">Zero Card Storage Guarantee:</strong> Lonkind
              Technologies never collects, views, or stores raw card numbers, CVVs, or bank login
              credentials. Payment credentials are encrypted and handled directly by Flutterwave
              under <strong className="text-foreground">PCI-DSS Level 1</strong> standards. For
              purchase, creator payout, ad budget, and chargeback terms, please review our{' '}
              <Link href="/refund-policy" className="text-primary underline font-semibold">
                Virtual Coins, Gifts, Ads &amp; Refund Policy
              </Link>
              .
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Cookie className="h-5 w-5 text-amber-500" />
              4. Cookies &amp; Preferences
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              We use essential cookies and local device storage (such as session and localStorage
              caches) to keep you signed in, accelerate page loading with lazy media and bounded
              caching, remember your theme and Data Saver settings, save Marketplace bookmarks, and
              support fair ad delivery.
            </p>
            <p>
              <strong className="text-foreground">Opt-In Push Notifications:</strong> Lonkind never
              triggers browser push-notification prompts on the public landing page before sign-in.
              Push alerts are strictly opt-in after you sign in (for example via the Notifications
              menu or Live Stream reminders) and can be disabled anytime in your browser or app
              settings.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Globe className="h-5 w-5 text-primary" />
              5. 18+ Policy, Nigeria Data Protection Act (NDPA) &amp; Global Privacy Rights
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              Lonkind is strictly an <strong className="text-foreground">18+ global platform</strong>.
              We do not knowingly collect data from anyone under 18. If you believe an underage
              account exists, please email{' '}
              <a href="mailto:privacy@lonkind.com" className="text-primary underline font-semibold">
                privacy@lonkind.com
              </a>{' '}
              for prompt removal.
            </p>
            <p>
              Lonkind Technologies operates in compliance with the{' '}
              <strong className="text-foreground">Nigeria Data Protection Act (NDPA 2023)</strong>{' '}
              and also honors applicable international privacy frameworks (including{' '}
              <strong className="text-foreground">GDPR</strong> and{' '}
              <strong className="text-foreground">CCPA/CPRA</strong>) for global users. You have
              the right to request access, correction, export, or permanent deletion of your
              personal data via Settings or by emailing{' '}
              <a href="mailto:privacy@lonkind.com" className="text-primary underline font-semibold">
                privacy@lonkind.com
              </a>
              .
            </p>
            <p className="text-xs flex items-center gap-1.5">
              <Trash2 className="h-3.5 w-3.5 text-rose-500 shrink-0" />
              Account deletion requests are completed within 30 days, subject only to financial and
              legal record-keeping obligations required by law.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Mail className="h-5 w-5 text-primary" />
              6. Data Controller &amp; Contact
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-1">
            <p className="font-bold text-foreground">
              Lonkind Technologies (Registered with CAC, Nigeria)
            </p>
            <p>
              Privacy:{' '}
              <a href="mailto:privacy@lonkind.com" className="text-primary underline font-semibold">
                privacy@lonkind.com
              </a>{' '}
              • Support:{' '}
              <a href="mailto:support@lonkind.com" className="text-primary underline font-semibold">
                support@lonkind.com
              </a>
            </p>
          </CardContent>
        </Card>
      </main>

      <PublicFooter />
    </div>
  );
}
