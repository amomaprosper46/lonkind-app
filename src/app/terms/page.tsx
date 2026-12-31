import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import {
  Scale,
  ArrowLeft,
  RefreshCw,
  UserCheck,
  Coins,
  Megaphone,
  ShieldCheck,
  Gavel,
  Mail,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicFooter } from '@/components/social/public-footer';

export const metadata: Metadata = {
  title: 'Terms of Service — Lonkind Technologies',
  description:
    'Official Terms of Service for Lonkind (lonkind.com), owned and operated globally by Lonkind Technologies (CAC, Nigeria): 18+ eligibility, account integrity, Virtual Coins, Sponsored Ads, and payment terms.',
  alternates: { canonical: '/terms' },
  openGraph: {
    title: 'Terms of Service — Lonkind Technologies',
    description:
      'Official Terms of Service for Lonkind (lonkind.com), owned and operated globally by Lonkind Technologies.',
    url: 'https://lonkind.com/terms',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind Terms of Service' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Terms of Service — Lonkind Technologies',
    description: 'Official global Terms of Service for Lonkind (lonkind.com).',
    images: ['https://lonkind.com/og-banner.png'],
  },
};

const POLICY_VERSION = 'v3.7';
const LAST_UPDATED = 'December 18, 2026';

export default function TermsPage() {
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
              <Scale className="h-3.5 w-3.5 mr-1.5" />
              Policy {POLICY_VERSION}
            </Badge>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground bg-muted/40 px-3 py-1 rounded-full border border-border/60">
              <RefreshCw className="h-3.5 w-3.5" />
              Last Updated: {LAST_UPDATED}
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">Terms of Service</h1>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-3xl">
            <strong className="text-foreground">Lonkind</strong> (
            <strong className="text-foreground">lonkind.com</strong>) is a global social media
            and creator platform (featuring feeds, communities, messaging, calls, Hybrid
            Marketplace, AI tools, and live streaming) owned and operated worldwide by{' '}
            <strong className="text-foreground">Lonkind Technologies</strong>, a company duly
            registered under the{' '}
            <strong className="text-foreground">Corporate Affairs Commission (CAC) of Nigeria</strong>.
            By creating an account, posting content, joining live broadcasts, purchasing Virtual
            Coins, running Sponsored Ads, or requesting creator payouts, you agree to these Terms of
            Service.
          </p>
        </section>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-emerald-500" />
              1. Eligibility (18+) &amp; Account Integrity
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              <strong className="text-foreground">18+ Age Requirement:</strong> You must be at
              least 18 years old with a verified Date of Birth to register an account, purchase
              Virtual Coins, send or receive virtual gifts, run Sponsored Ads, or withdraw creator
              earnings. Accounts belonging to individuals under 18 are not permitted.
            </p>
            <p>
              <strong className="text-foreground">Authentic Identity &amp; Verification:</strong>{' '}
              New accounts require a verified legitimate personal or work email address (such as Gmail, Yahoo, Outlook, iCloud, or another permanent non-disposable provider), realistic first and last names, and a unique verified mobile phone number
              (where applicable). Disposable email services, duplicate-account abuse, and
              impersonation of other individuals or brands are strictly prohibited.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Coins className="h-5 w-5 text-amber-500" />
              2. Virtual Coins, Promotional Bonuses &amp; Creator Earnings
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              <strong className="text-foreground">Virtual Coins:</strong> Virtual Coins are digital
              entertainment items used within Lonkind to send virtual gifts to creators and pay for
              eligible content promotions. Coins have no cash value outside Lonkind and cannot be
              redeemed for cash by buyers.
            </p>
            <p>
              <strong className="text-foreground">20% First-Time Purchase Bonus:</strong> Eligible
              first-time Coin buyers receive a one-time +20% promotional Coin bonus. Promotional
              credits are strictly <strong className="text-foreground">non-cashable</strong>. Any
              attempt to abuse promotional offers, cycle gifts, or manipulate balances will result
              in credit forfeiture and account suspension.
            </p>
            <p>
              <strong className="text-foreground">Platform Revenue Share &amp; Creator Cuts:</strong>{' '}
              Viewers send Virtual Gifts and Post Tips using Coins, and creators receive{' '}
              <strong className="text-foreground">100% of sent Coins as Diamonds</strong>{' '}
              (<code className="text-xs bg-muted px-1 py-0.5 rounded">1 Coin = 1 Diamond</code>). When
              creators withdraw Diamonds to cash, Lonkind applies the following transparent platform
              service fee:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong className="text-foreground">Standard Creator Cashout Cut (Free Plan):</strong>{' '}
                <strong className="text-foreground">25% platform cut</strong> — creators keep{' '}
                <strong className="text-foreground">75%</strong> of the gross Diamond payout value
                (1 Diamond = $0.015 USD / ₦15 NGN gross; net $0.01125 USD / ₦11.25 NGN).
              </li>
              <li>
                <strong className="text-foreground">Lonkind Pro Cashout Cut (Reduced Rate):</strong>{' '}
                Creators with an active{' '}
                <Link href="/settings/pro" className="text-primary underline font-semibold">
                  Lonkind Pro
                </Link>{' '}
                membership receive a reduced <strong className="text-foreground">20% platform cut</strong>{' '}
                on Diamond withdrawals — keeping <strong className="text-foreground">80%</strong> of
                gross payout value ($0.012 USD / ₦12.00 NGN net per Diamond).
              </li>
              <li>
                <strong className="text-foreground">Creator VIP Club Subscriptions:</strong>{' '}
                <strong className="text-foreground">20% platform cut / 80% creator Diamonds</strong>{' '}
                on fan subscription Coin payments (standard 25% or Lonkind Pro 20% withdrawal cut
                applies upon Diamond cashout).
              </li>
              <li>
                <strong className="text-foreground">Creator Digital Marketplace &amp; Local Listings:</strong>{' '}
                <strong className="text-foreground">10% platform cut / 90% creator Diamonds</strong>{' '}
                on Digital Shop Coin purchases (plus applicable Standard 25% or Lonkind Pro 20%
                withdrawal cut upon cashout). Community Local &amp; Physical listings connected via DM
                carry a <strong className="text-foreground">0% Lonkind transaction fee</strong>.
              </li>
            </ul>
            <p>
              For full purchase, withdrawal, and refund terms, please review our{' '}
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
              <Megaphone className="h-5 w-5 text-sky-500" />
              3. Sponsored Ads, Interest-Based Reach &amp; Content Standards
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              Lonkind displays clearly labeled sponsored announcements from{' '}
              <code className="text-xs bg-muted px-1.5 py-0.5 rounded">@lonkind</code> as well as
              creator and business promotions. Official Lonkind Promotions boost reach to real,
              interested users (including via optional topic categories such as Music, Gaming,
              Comedy, Lifestyle, Tech, Business, and Education) for genuine{' '}
              <strong className="text-foreground">
                Photo &amp; Video Views, Likes, and External Link Clicks
              </strong>
              —{' '}
              <strong className="text-foreground">
                never guaranteed or paid followers
              </strong>
              .
            </p>
            <p>
              All user-submitted promotions are reviewed by Lonkind Technologies prior to
              publication and must comply with our age-appropriate targeting standards (18+ / 21+),
              safe destination link rules, and community guidelines. Promotions that advertise
              follower-selling, scams, adult content, misleading financial claims, or unverified
              medical claims are strictly prohibited.
            </p>
            <p>
              <strong className="text-foreground">Sponsored Disclosure &amp; Nigeria ARCON Compliance:</strong>{' '}
              Creators publishing paid brand partnerships or sponsored promotions must enable
              Lonkind&apos;s{' '}
              <strong className="text-foreground">Paid Partnership / Sponsored</strong> label. Paid
              advertisements directed at audiences in Nigeria must comply with{' '}
              <strong className="text-foreground">
                ARCON (Advertising Regulatory Council of Nigeria) / Advertising Standards Panel (ASP)
              </strong>{' '}
              pre-exposure vetting and clear advertising disclosure laws.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-rose-500/35 bg-rose-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-500" />
              4. Anti-Manipulation &amp; Third-Party Prohibition
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              <strong className="text-foreground">Zero Follower-Selling Policy:</strong> Lonkind
              Technologies <strong className="text-foreground">NEVER</strong> sells followers,
              likes, views, or artificial engagement of any kind. Genuine audience growth on Lonkind
              comes strictly from authentic content, live broadcasts, and interest-based discovery.
            </p>
            <p>
              <strong className="text-foreground">Prohibition on Third-Party Sites &amp; Automation:</strong>{' '}
              Any third-party website, external SMM panel, bot network, scraper, or unauthorized
              application not built by Lonkind Technologies is strictly prohibited from accessing
              Lonkind services or selling, automating, or inflating followers, likes, comments, or
              views on Lonkind.
            </p>
            <p>
              <strong className="text-foreground">Live Streaming &amp; Self-Gifting Integrity:</strong>{' '}
              Broadcast hosts and active co-hosts are strictly prohibited from sending virtual gifts
              to themselves or artificially inflating live viewer counts or leaderboard rankings.
              Hosts may remove co-hosts or end broadcasts at any time to maintain room safety.
            </p>
            <p>
              <strong className="text-foreground">Hybrid Marketplace (Community Local &amp; Creator Digital Shop):</strong>{' '}
              Creator Digital Shop purchases use Lonkind Virtual Coins with instant digital unlock
              and transparent platform fees (creators keep 90%, platform retains 10%). Community
              Local &amp; Physical listings connect buyers and sellers directly via Lonkind Direct
              Messages; Lonkind Technologies does not inspect, ship, or escrow physical items, so
              users are solely responsible for verifying items in person, meeting in safe public
              locations, and complying with local laws. Listing illegal, counterfeit, or prohibited
              goods results in immediate removal and account suspension.
            </p>
            <p>
              <strong className="text-foreground">Enforcement &amp; Permanent Suspension:</strong>{' '}
              Accounts exhibiting abnormal automated follow/unfollow spikes or caught purchasing
              followers from third-party sites or using unauthorized automation tools are subject to
              immediate throttling, forfeiture of promotional credits, and{' '}
              <strong className="text-foreground">permanent account suspension</strong>.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-emerald-500/35 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Lock className="h-5 w-5 text-emerald-500" />
              5. Payment Processing &amp; Security
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              <strong className="text-foreground">Authorized Payment Processor:</strong>{' '}
              <strong className="text-foreground">Flutterwave</strong> serves as our licensed
              third-party payment gateway for global card payments (Visa, Mastercard, Verve), bank
              transfers, USSD, mobile money, and creator payout disbursements on behalf of{' '}
              <strong className="text-foreground">Lonkind Technologies</strong>.
            </p>
            <p>
              <strong className="text-foreground">Zero Card Storage Guarantee:</strong> Lonkind
              Technologies never collects, views, or stores raw credit/debit card numbers, CVVs, or
              bank login credentials. All payment processing is encrypted under{' '}
              <strong className="text-foreground">PCI-DSS Level 1</strong> standards via
              Flutterwave, and corporate settlement banking details remain confidential.
            </p>
            <p>
              <strong className="text-foreground">Supported Currencies &amp; Timelines:</strong> We
              support <strong className="text-foreground">USD, NGN, GBP, EUR, GHS, KES, and ZAR</strong>.
              Creator withdrawals require account verification (18+, a verified non-disposable email
              address, and verified phone number where applicable) and meeting the minimum payout
              threshold. Approved refunds via Flutterwave settle within{' '}
              <strong className="text-foreground">5–10 business days</strong>.
            </p>
            <p>
              <strong className="text-foreground">Chargebacks &amp; Payment Disputes:</strong>{' '}
              Before initiating any bank or card chargeback through Flutterwave or your card issuer,
              you agree to contact Lonkind Support first under our 30-day informal resolution window.
              Unwarranted, abusive, or fraudulent chargebacks may result in immediate account
              suspension, reversal or deduction of associated Virtual Coins, Diamonds, or ad credits,
              and permanent purchase restrictions, as detailed in our{' '}
              <Link
                href="/refund-policy#chargebacks"
                className="text-primary underline font-semibold"
              >
                Virtual Coins, Gifts, Ads &amp; Refund Policy
              </Link>
              .
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-violet-500" />
              6. Platform Security, Acceptable Use &amp; Intellectual Property
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              Lonkind Technologies operates on trusted cloud infrastructure with industry-standard
              encryption, access controls, and automated safety protections to safeguard user
              accounts and transaction records globally.
            </p>
            <p>
              You retain ownership of original content you publish on Lonkind and grant Lonkind
              Technologies a non-exclusive, worldwide, royalty-free license to host, stream, and
              display your content as required to operate the platform. Harassment, hate speech,
              copyright infringement, explicit adult content, or unauthorized automated access to
              platform services is strictly prohibited.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Gavel className="h-5 w-5 text-primary" />
              7. Governing Law (Nigeria), Dispute Resolution &amp; Corporate Contact
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              <strong className="text-foreground">Governing Law &amp; Jurisdiction:</strong> These
              Terms of Service and any dispute or claim arising out of or relating to Lonkind are
              governed by and construed in accordance with the{' '}
              <strong className="text-foreground">laws of the Federal Republic of Nigeria</strong>,
              without regard to conflict-of-law principles. Subject to mandatory consumer protection
              rights in your country of residence, the courts of competent jurisdiction in the{' '}
              <strong className="text-foreground">Federal Republic of Nigeria</strong> shall have
              jurisdiction over formal disputes.
            </p>
            <p>
              <strong className="text-foreground">Informal Resolution First:</strong> Before
              initiating any formal claim, you agree to contact Lonkind Technologies so we can work
              to resolve your concern within 30 days.
            </p>
            <div className="rounded-xl border border-border/70 bg-muted/20 p-4 space-y-1 text-xs sm:text-sm">
              <p className="font-bold text-foreground flex items-center gap-1.5">
                <Mail className="h-4 w-4 text-primary" />
                Lonkind Technologies (Registered with CAC, Federal Republic of Nigeria)
              </p>
              <p>
                Legal:{' '}
                <a href="mailto:legal@lonkind.com" className="text-primary underline font-semibold">
                  legal@lonkind.com
                </a>{' '}
                • Support:{' '}
                <a href="mailto:support@lonkind.com" className="text-primary underline font-semibold">
                  support@lonkind.com
                </a>
              </p>
            </div>
          </CardContent>
        </Card>
      </main>

      <PublicFooter />
    </div>
  );
}
