import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  Coins,
  Gift,
  Wallet,
  Megaphone,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  Lock,
  Scale,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicFooter } from '@/components/social/public-footer';

export const metadata: Metadata = {
  title: 'Virtual Coins, Gifts, Ads & Refund Policy — Lonkind Technologies',
  description:
    'Official Virtual Coins, 20% First-Time Purchase Bonus, Creator Payouts, Flutterwave Payment Security, and Ad Refund Policy for Lonkind (lonkind.com), owned and operated globally by Lonkind Technologies (CAC, Nigeria).',
  alternates: { canonical: '/refund-policy' },
  openGraph: {
    title: 'Virtual Coins, Gifts, Ads & Refund Policy — Lonkind Technologies',
    description:
      'Transparent global policy for Virtual Coins, 20% first-time bonus, creator payouts, Flutterwave PCI-DSS Level 1 security, and ad refunds on lonkind.com.',
    url: 'https://lonkind.com/refund-policy',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind Virtual Coins, Gifts, Ads & Refund Policy' }],
    type: 'website',
  },
};

const POLICY_VERSION = 'v3.5';
const LAST_UPDATED = 'December 18, 2026';

export default function RefundPolicyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur-md">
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
              className="border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold px-3 py-1"
            >
              Policy {POLICY_VERSION}
            </Badge>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground bg-muted/40 px-3 py-1 rounded-full border border-border/60">
              <RefreshCw className="h-3.5 w-3.5" />
              Last Updated: {LAST_UPDATED}
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
            Virtual Coins, Gifts, Ads &amp; Refund Policy
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-3xl">
            This policy governs Virtual Coin purchases, promotional bonuses, virtual gifts, creator
            payouts, and Sponsored Ad payments on{' '}
            <strong className="text-foreground">lonkind.com</strong>, owned and operated globally
            by <strong className="text-foreground">Lonkind Technologies</strong> (registered under
            the Corporate Affairs Commission — CAC, Nigeria). All financial features strictly
            require a verified <strong className="text-foreground">18+</strong> account.
          </p>
        </section>

        <Card className="rounded-2xl border-emerald-500/35 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Lock className="h-5 w-5 text-emerald-500" />
              Payment Processing &amp; Security
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3 leading-relaxed">
            <p>
              <strong className="text-foreground">Authorized Payment Processor:</strong>{' '}
              <strong className="text-foreground">Flutterwave</strong> is our licensed third-party
              payment gateway handling global card payments (Visa, Mastercard, Verve), bank
              transfers, USSD, mobile money, and creator payout disbursements on behalf of{' '}
              <strong className="text-foreground">Lonkind Technologies</strong>.
            </p>
            <p>
              <strong className="text-foreground">Zero Bank &amp; Card Detail Exposure:</strong>{' '}
              Lonkind Technologies never collects, views, or stores raw card numbers, CVVs, or bank
              login credentials—all payment processing is encrypted under{' '}
              <strong className="text-foreground">PCI-DSS Level 1</strong> standards via
              Flutterwave, and corporate settlement banking details remain confidential.
            </p>
            <p>
              <strong className="text-foreground">Supported Currencies &amp; Settlement Rules:</strong>{' '}
              We support <strong className="text-foreground">USD, NGN, GBP, EUR, GHS, KES, and ZAR</strong>.
              Creator payouts require full account verification (18+ Date of Birth, a verified permanent
              email address, and a verified mobile phone number where applicable) and meeting the minimum
              payout threshold (1,000 Diamonds / $15 USD equivalent). Approved refunds processed via
              Flutterwave settle within{' '}
              <strong className="text-foreground">5–10 business days</strong>.
            </p>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="rounded-2xl border-border/70">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-extrabold flex items-center gap-2">
                <Coins className="h-5 w-5 text-amber-500" />
                1. Virtual Coin Purchases
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground leading-relaxed">
              <p>
                Virtual Coins are digital entertainment items delivered immediately upon payment
                confirmation. Completed Coin purchases are non-refundable except for verified
                duplicate charges, unauthorized billing, or confirmed non-delivery.
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-border/70">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-extrabold flex items-center gap-2">
                <Gift className="h-5 w-5 text-pink-500" />
                2. 20% First-Time Purchase Bonus
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground leading-relaxed">
              <p>
                Eligible first-time buyers receive a one-time +20% promotional Coin bonus. Bonus
                Coins are strictly <strong className="text-foreground">non-cashable</strong>;
                duplicate-account abuse results in forfeiture and account suspension.
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-border/70">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-extrabold flex items-center gap-2">
                <Wallet className="h-5 w-5 text-emerald-500" />
                3. Creator Earnings &amp; Payouts
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground space-y-2.5 leading-relaxed">
              <p>
                <strong className="text-foreground">Virtual Gifts to Diamonds Conversion:</strong>{' '}
                When viewers send virtual gifts purchased with Virtual Coins during live streams or
                on posts, the recipient creator&apos;s earnings balance is credited in{' '}
                <strong className="text-foreground">Diamonds</strong> based on Lonkind&apos;s
                active gift-to-Diamond conversion schedule.
              </p>
              <p>
                <strong className="text-foreground">Transparent Platform Cuts (Standard vs. Lonkind Pro):</strong>{' '}
                Every gifted Coin converts 1:1 into creator Diamonds. Upon Diamond withdrawal,
                Lonkind applies a{' '}
                <strong className="text-foreground">25% Standard platform cut</strong> (creators keep{' '}
                <strong className="text-foreground">75%</strong>), automatically reduced to{' '}
                <strong className="text-foreground">20% with Lonkind Pro</strong> (creators keep{' '}
                <strong className="text-foreground">80%</strong>). Separately, Creator VIP Club
                Subscriptions carry a <strong className="text-foreground">20% platform cut</strong>{' '}
                (80% to creator Diamonds) and Creator Digital Shop unlocks carry a{' '}
                <strong className="text-foreground">10% platform cut</strong> (90% to creator
                Diamonds) at purchase, with Standard (25%) or Pro (20%) cashout fees applied on
                withdrawal. Exact gross value, commission %, and net payout amounts are shown in
                your Creator Wallet before confirming any withdrawal.
              </p>
              <p>
                Verified 18+ creators (with a verified permanent email address and
                verified phone number where applicable) may withdraw genuine Diamond earnings once
                reaching the minimum payout threshold of{' '}
                <strong className="text-foreground">1,000 Diamonds ($15 USD equivalent)</strong>.
                Promotional bonus coins and ad spend are kept strictly separate from withdrawable
                creator balances.
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-border/70">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-extrabold flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-sky-500" />
                4. Sponsored Ads &amp; Ad Refunds
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground space-y-2.5 leading-relaxed">
              <p>
                Official Lonkind promotions boost genuine interest-based reach for{' '}
                <strong className="text-foreground">
                  Photo &amp; Video Views, Likes, and External Link Clicks
                </strong>{' '}
                — never guaranteed or paid followers. All user-submitted promotions are reviewed
                before publication:
              </p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong className="text-foreground">Pre-Publication Rejections:</strong> If a
                  promotion is not approved prior to going live, Coin-paid promotions receive 100%
                  of spent Coins back to the promotional Coin balance, and direct Flutterwave
                  payments receive a full refund back to the original payment method within{' '}
                  <strong className="text-foreground">5–10 business days</strong>.
                </li>
                <li>
                  <strong className="text-foreground">
                    Paused or Completed Campaigns with Unspent Funds:
                  </strong>{' '}
                  If an advertiser voluntarily pauses a campaign or a campaign ends with unused
                  budget, any unspent portion remains available as{' '}
                  <strong className="text-foreground">non-withdrawable promotional ad credit</strong>{' '}
                  for future approved campaigns (or, for direct Flutterwave payments where eligible
                  upon support review or required by law, a pro-rata refund of the strictly unspent
                  balance, excluding delivered impressions and non-refundable gateway processing
                  fees).
                </li>
                <li>
                  <strong className="text-foreground">
                    Mid-Campaign Rejection for Policy Violations:
                  </strong>{' '}
                  If an approved promotion is halted or removed mid-campaign due to a violation of
                  our Terms of Service, Acceptable Use, or Anti-Manipulation rules (such as altered
                  destination links, prohibited claims, or follower-selling), the already-spent
                  portion is strictly <strong className="text-foreground">non-refundable</strong>{' '}
                  and any remaining unspent campaign balance may be{' '}
                  <strong className="text-foreground">forfeited</strong>.
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>

        <Card className="rounded-2xl border-rose-500/35 bg-rose-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-500" />
              5. Anti-Manipulation &amp; Third-Party Prohibition
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2.5 leading-relaxed">
            <p>
              <strong className="text-foreground">Zero Follower-Selling Guarantee:</strong> Lonkind
              Technologies <strong className="text-foreground">never</strong> sells followers,
              likes, or artificial engagement. Any third-party website, SMM panel, bot service, or
              unauthorized app claiming to sell Lonkind followers or automate engagement is strictly
              prohibited and unaffiliated with Lonkind Technologies.
            </p>
            <p>
              <strong className="text-foreground">Permanent Suspension &amp; No Refunds for Abuse:</strong>{' '}
              Accounts caught buying followers from third-party sites, using unauthorized
              automation, or generating abnormal follow-spike behavior face{' '}
              <strong className="text-foreground">permanent account suspension</strong>. Lonkind
              Technologies is not responsible for payments made to unauthorized third-party sites,
              and promotional credits or balances forfeited due to manipulation or policy violations
              are strictly non-refundable.
            </p>
          </CardContent>
        </Card>

        <Card id="chargebacks" className="rounded-2xl border-amber-500/35 bg-amber-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Scale className="h-5 w-5 text-amber-500" />
              6. Chargebacks &amp; Payment Disputes
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2.5 leading-relaxed">
            <p>
              <strong className="text-foreground">Contact Support First (30-Day Informal Resolution):</strong>{' '}
              If you believe a charge was made in error, duplicated, or unauthorized, you agree to
              contact Lonkind Support at{' '}
              <a href="mailto:support@lonkind.com" className="text-primary underline font-semibold">
                support@lonkind.com
              </a>{' '}
              (or via our Help &amp; Support Center) first under our{' '}
              <strong className="text-foreground">30-day informal resolution window</strong> before
              initiating a bank or card chargeback through Flutterwave or your card issuer.
            </p>
            <p>
              <strong className="text-foreground">Abusive or Fraudulent Chargebacks:</strong>{' '}
              Initiating an unwarranted, abusive, or fraudulent chargeback for delivered Virtual
              Coins, sent virtual gifts, or delivered ad impressions may result in{' '}
              <strong className="text-foreground">immediate account suspension</strong>,{' '}
              <strong className="text-foreground">
                reversal or deduction of associated Virtual Coins, Diamonds, or ad credits
              </strong>
              , and{' '}
              <strong className="text-foreground">
                permanent restriction from future purchases or creator payouts
              </strong>
              . Statutory consumer rights under applicable law remain unaffected.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-primary/25 bg-primary/5">
          <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <div className="space-y-1 text-sm">
                <p className="font-bold text-foreground">Need help with a payment or refund?</p>
                <p className="text-xs text-muted-foreground">
                  Email <strong className="text-foreground">support@lonkind.com</strong> with your
                  transaction reference or open a ticket in our Help &amp; Support Center.
                </p>
              </div>
            </div>
            <Link
              href="/contact"
              className="inline-flex items-center justify-center rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-bold shrink-0 hover:opacity-90 transition-opacity"
            >
              Contact Support
            </Link>
          </CardContent>
        </Card>
      </main>

      <PublicFooter />
    </div>
  );
}
