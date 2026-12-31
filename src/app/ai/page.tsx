import type { Metadata } from 'next';
import Link from 'next/link';
import { Sparkles, Bot, Mic, Wand2, ShieldCheck, ArrowUpRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PublicNavHeader } from '@/components/social/public-nav-header';
import { PublicFooter } from '@/components/social/public-footer';
import { safeJsonLd } from '@/lib/safe-json-ld';

export const metadata: Metadata = {
  title: 'Lonkind AI — Built-In Creator Studio, Caption Assistant & Smart Social Discovery',
  description:
    'Explore Lonkind AI on lonkind.com: creator brainstorming, real-time feed curation, voice note workflows, community safety filtering, and 3D gift animation tools.',
  alternates: {
    canonical: '/ai',
  },
  openGraph: {
    title: 'Lonkind AI — Smart Creator & Community Assistant',
    description:
      'Discover how Lonkind AI powers everyday creators, safer age-tiered feeds, and live room engagement on lonkind.com.',
    url: 'https://lonkind.com/ai',
    siteName: 'Lonkind',
    images: [{ url: 'https://lonkind.com/og-banner.png', width: 1200, height: 630, alt: 'Lonkind AI' }],
    type: 'website',
  },
};

export default function LonkindAiLandingPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Lonkind AI Creator Studio',
    applicationCategory: 'SocialNetworkingApplication',
    operatingSystem: 'Web, Android',
    url: 'https://lonkind.com/ai',
    publisher: { '@id': 'https://lonkind.com/#organization' },
    description:
      'Built-in Lonkind AI assistant helping creators draft posts, curate vibe-first feeds, and keep communities safe across age tiers.',
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PublicNavHeader active="ai" />

      <main className="flex-1 container max-w-5xl mx-auto px-4 py-10 sm:py-12 space-y-10">
        <section className="space-y-4">
          <Badge
            variant="outline"
            className="border-purple-500/40 bg-purple-500/10 text-purple-600 dark:text-purple-400 font-semibold px-3 py-1"
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            Built Into Your Social Workflow
          </Badge>

          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
            Lonkind AI — Everyday Creator Studio, Voice Replies &amp; Smart Feed Protection
          </h1>

          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-3xl">
            <strong className="text-foreground">Lonkind AI</strong> eliminates creator writer’s block and cluttered
            timelines inside one app. Instead of juggling separate chatbots, get help writing relatable posts, tuning
            short-form videos, moderating community rooms, and personalizing your feed without losing your authentic voice.
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 rounded-full bg-primary text-primary-foreground px-6 py-2.5 text-sm font-bold hover:opacity-90"
            >
              Try Lonkind AI Free
              <ArrowUpRight className="h-4 w-4" />
            </Link>
            <Link
              href="/creators"
              className="inline-flex items-center gap-2 rounded-full border border-border px-6 py-2.5 text-sm font-semibold hover:bg-muted/50"
            >
              Meet Lonkind Creators
            </Link>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Bot className="h-4 w-4 text-indigo-500" />
                Personal Creator Co-Pilot
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground leading-relaxed">
              Brainstorm hooks, captions, livestream talking points, and community prompts directly inside Lonkind so you
              publish consistently without creative burnout.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Mic className="h-4 w-4 text-cyan-500" />
                Voice-First Social &amp; Vibe Feeds
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground leading-relaxed">
              Built for natural voice notes, vibe-first creator stories, and topic ranking that prioritizes real human
              conversation over spam links.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Wand2 className="h-4 w-4 text-pink-500" />
                Interactive 3D Gifts &amp; Visual Studio
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground leading-relaxed">
              Creators and live hosts showcase celebratory animated 3D gifts and themed community events that drive real
              support during broadcasts.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                Age-Tiered Safe Feed Separation
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground leading-relaxed">
              Automated audience-tier classification separates 18+ mature posts from Safe-Mode / Family feeds and public
              search pages so everyone browses comfortably.
            </CardContent>
          </Card>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
