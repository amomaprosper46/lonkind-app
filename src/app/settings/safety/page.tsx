import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft, ShieldAlert, ShieldCheck, AlertTriangle, Clock, PhoneCall } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicFooter } from '@/components/social/public-footer';
import { SAFETY_AND_COMMUNITY_RULES } from '@/lib/safety-policy';

export const metadata: Metadata = {
  title: 'Safety & Community Rules | Lonkind',
  description:
    'Lonkind Safety & Community Rules: 13+ minimum age policy, zero tolerance for child sexual content or exploitation, 24-hour safety review, and reporting rules.',
  alternates: {
    canonical: '/settings/safety',
  },
};

export default function SafetyAndCommunityRulesPage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur-md">
        <div className="container max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-extrabold text-lg tracking-tight">
            <Image src="/icon-192x192.png?v=5" alt="Lonkind" width={32} height={32} className="rounded-lg" />
            <span>Lonkind</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-primary transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Settings
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 container max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-6">
        <section className="space-y-3">
          <Badge
            variant="outline"
            className="border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold px-3 py-1"
          >
            <ShieldAlert className="h-3.5 w-3.5 mr-1.5" />
            Child Safety &amp; Community Standards
          </Badge>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            Safety &amp; Community Rules
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground max-w-2xl">
            Every person on Lonkind deserves a safe space. Please read and follow these mandatory safety rules across posts, videos, comments, chat, profiles, and live streams.
          </p>
        </section>

        <Card className="border-rose-500/30 bg-rose-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base sm:text-lg flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
              Zero Tolerance for Child Harm
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Child Safety reports (&ldquo;Child Safety / Minor in danger&rdquo;) are automatically hidden from public feeds, flagged Priority HIGH, and routed to Lonkind Safety Admins first.
            </CardDescription>
          </CardHeader>
        </Card>

        <div className="grid grid-cols-1 gap-4">
          {SAFETY_AND_COMMUNITY_RULES.map((rule, idx) => (
            <Card key={idx} className="border-border/70">
              <CardContent className="p-5 flex items-start gap-3.5">
                <div className="h-8 w-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-extrabold text-sm shrink-0">
                  {idx + 1}
                </div>
                <div className="space-y-1">
                  <h2 className="font-bold text-sm sm:text-base text-foreground">{rule.title}</h2>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{rule.detail}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="border-border/70 bg-muted/20">
          <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs sm:text-sm">
            <div className="flex items-start gap-2.5 text-muted-foreground">
              <Clock className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong className="text-foreground">How to report anywhere:</strong> Tap the <strong>3-dot menu (&hellip;) &gt; Report</strong> on any post, video, comment, profile, live stream, or chat message.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <PhoneCall className="h-4 w-4 text-rose-500" />
              <span className="font-semibold text-foreground">Safety contact: support@lonkind.com</span>
            </div>
          </CardContent>
        </Card>
      </main>

      <PublicFooter />
    </div>
  );
}
