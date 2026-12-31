'use client';

import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { toast } from '@/hooks/use-toast';
import { Loader2, Send, Newspaper, MessageSquare, Bot, Sparkles, RefreshCw, PhoneCall, ShieldCheck, CheckCircle2, History, Flame } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { auth } from '@/lib/firebase';
import { postAuthedJson } from '@/lib/authed-fetch';
import { VIBES_CATEGORIES, type VibesCategory, type VibesFormat } from '@/lib/vibes-bot-policy';

export default function AutoNewsBotView() {
  const [isGeneratingNews, setIsGeneratingNews] = useState(false);
  const [isGeneratingVibes, setIsGeneratingVibes] = useState(false);
  const [vibesCategory, setVibesCategory] = useState<VibesCategory>('auto');
  const [vibesFormat, setVibesFormat] = useState<VibesFormat>('auto');
  const [vibesQuota, setVibesQuota] = useState<{
    postsToday: number;
    maxDailyPosts: number;
    cooldownMinutes: number;
    allowed: boolean;
    reason?: string;
  } | null>(null);
  const [vibesLogs, setVibesLogs] = useState<any[]>([]);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  // Systematic Messenger State
  const [recipientPhone, setRecipientPhone] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [channel, setChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [isBroadcast, setIsBroadcast] = useState(false);

  // Bot Logs
  const [botLogs, setBotLogs] = useState<any[]>([]);

  const fetchBotLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const res = await fetch('/api/twilio/auto-messenger');
      const data = await res.json();
      if (data.success && data.recentLogs) {
        setBotLogs(data.recentLogs);
      }
    } catch (err) {
      console.error('Error loading bot logs:', err);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const fetchVibesStatus = async () => {
    try {
      const user = auth?.currentUser;
      if (!user) return;
      const token = await user.getIdToken();
      const res = await fetch('/api/vibes-bot', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setVibesQuota(data.quota || null);
        if (Array.isArray(data.logs)) setVibesLogs(data.logs);
      }
    } catch {
      // Ignore Vibes status read error
    }
  };

  useEffect(() => {
    fetchBotLogs();
    fetchVibesStatus();
  }, []);

  const handleRunVibesBot = async (
    forceRun: boolean = false,
    formatOverride?: VibesFormat
  ) => {
    setIsGeneratingVibes(true);
    try {
      const targetFormat = formatOverride || vibesFormat;
      const { ok, data } = await postAuthedJson('/api/vibes-bot', {
        category: vibesCategory,
        format: targetFormat,
        force: forceRun,
      });

      if (!ok || !data?.success) {
        throw new Error(data?.error || 'Could not publish Vibes Bot post.');
      }

      toast({
        title: '🔥 Lonkind Vibes (@lonkindvibes) Published!',
        description: `Posted a ${data.category.replace('_', ' ')} ${data.format} post to the feed.`,
      });

      fetchVibesStatus();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Lonkind Vibes Bot Notice',
        description: err?.message || 'Could not run Vibes Bot.',
      });
    } finally {
      setIsGeneratingVibes(false);
    }
  };

  const handleRunAutoNewsBot = async () => {
    setIsGeneratingNews(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/news-reporter', {
        method: 'POST',
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      const data = await res.json();

      if (!res.ok || data.error) {
        throw new Error(data.error || 'Auto news reporter failed.');
      }

      toast({
        title: '📰 Auto News Bot Published!',
        description: 'Latest tech news generated & posted to feed, with Twilio alerts dispatched.',
      });

      fetchBotLogs();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Auto News Bot Error',
        description: err.message || 'Could not execute auto news bot.',
      });
    } finally {
      setIsGeneratingNews(false);
    }
  };

  const handleSendSystematicMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customMessage.trim() && !isBroadcast) {
      toast({ variant: 'destructive', title: 'Message Required', description: 'Please type a message to send.' });
      return;
    }

    setIsSendingMessage(true);
    try {
      const res = await fetch('/api/twilio/auto-messenger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientPhone,
          message: customMessage,
          channel,
          isBroadcast,
        }),
      });

      const data = await res.json();

      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to dispatch systematic bot message.');
      }

      toast({
        title: '📱 Message Dispatched via Twilio!',
        description: data.message,
      });

      setCustomMessage('');
      fetchBotLogs();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Twilio Bot Error',
        description: err.message || 'Message dispatch failed.',
      });
    } finally {
      setIsSendingMessage(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-indigo-600 flex items-center justify-center shadow-md text-white">
                <Bot className="h-5 w-5 animate-pulse" />
              </div>
              <div>
                <CardTitle className="text-xl font-bold">Lonkind Bots Hub (@lonkindvibes, News AI &amp; Twilio)</CardTitle>
                <CardDescription>Manage the Lonkind Vibes Picture/Content Bot, Auto News Bot &amp; Twilio Alerts</CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30 gap-1.5 py-1 px-3">
              <ShieldCheck className="h-3.5 w-3.5" /> Twilio Integrated
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Action Hub Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Box 0: Lonkind Vibes Content Bot (@lonkindvibes) */}
            <div className="p-4 rounded-xl bg-gradient-to-br from-fuchsia-500/10 via-rose-500/5 to-amber-500/10 border border-fuchsia-500/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <Flame className="h-4 w-4 text-fuchsia-500" />
                  <span>Lonkind Vibes (@lonkindvibes)</span>
                </div>
                {vibesQuota && (
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {vibesQuota.postsToday}/{vibesQuota.maxDailyPosts} today
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Posts pictures, pop culture, music, sports banter &amp; interactive polls so the feed stays lively — runs on schedule or manually here.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={vibesCategory}
                  onChange={(e) => setVibesCategory(e.target.value as VibesCategory)}
                  aria-label="Vibes Bot category"
                  className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="auto">Auto Mix</option>
                  {VIBES_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select
                  value={vibesFormat}
                  onChange={(e) => setVibesFormat(e.target.value as VibesFormat)}
                  aria-label="Vibes Bot format"
                  className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="auto">Auto Format</option>
                  <option value="poll">Interactive Poll</option>
                  <option value="visual">Visual Post</option>
                  <option value="hot_take">Hot Take</option>
                </select>
              </div>
              {vibesQuota && !vibesQuota.allowed && vibesQuota.reason && (
                <p className="text-[11px] text-amber-500 font-medium">{vibesQuota.reason}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => handleRunVibesBot(false)}
                  disabled={isGeneratingVibes}
                  className="flex-1 bg-gradient-to-r from-fuchsia-600 to-rose-600 hover:from-fuchsia-700 hover:to-rose-700 text-white font-medium gap-1.5 shadow-sm text-xs"
                >
                  {isGeneratingVibes ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Posting...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" /> Publish Vibes
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isGeneratingVibes}
                  onClick={() => handleRunVibesBot(true, 'visual')}
                  title="Publish a @lonkindvibes picture post right now"
                  className="text-[11px] px-2.5 border-fuchsia-500/40 text-fuchsia-400 hover:bg-fuchsia-500/10"
                >
                  Post Picture
                </Button>
                {vibesQuota && !vibesQuota.allowed && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isGeneratingVibes}
                    onClick={() => handleRunVibesBot(true)}
                    title="Admin manual override bypasses cooldown/daily cap"
                    className="text-[11px] px-2.5"
                  >
                    Force
                  </Button>
                )}
              </div>
            </div>

            {/* Box 1: Auto News Reporter Bot */}
            <div className="p-4 rounded-xl bg-secondary/50 border border-border/60 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Newspaper className="h-4 w-4 text-emerald-500" />
                <span>Autonomous News Reporter Bot</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Fetches live tech & startup news via Serper API, compiles Gemini AI summaries, posts directly to the timeline feed, and dispatches Twilio SMS alerts.
              </p>
              <Button
                onClick={handleRunAutoNewsBot}
                disabled={isGeneratingNews}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium gap-2 shadow-sm"
              >
                {isGeneratingNews ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Aggregating & Broadcasting News...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" /> Trigger Auto News Bot Now
                  </>
                )}
              </Button>
            </div>

            {/* Box 2: Systematic Messaging Bot Quick Stat */}
            <div className="p-4 rounded-xl bg-secondary/50 border border-border/60 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <MessageSquare className="h-4 w-4 text-indigo-500" />
                <span>Twilio Systematic Bot Status</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Send automatic SMS & WhatsApp alerts to individual users or broadcast news digests systematically.
              </p>
              <div className="flex items-center gap-3 pt-1">
                <div className="flex-1 p-2 rounded-lg bg-background border text-center">
                  <span className="text-xs text-muted-foreground block">Webhook URL</span>
                  <span className="text-[11px] font-mono text-emerald-400 font-semibold truncate block">/api/twilio/webhook</span>
                </div>
                <div className="flex-1 p-2 rounded-lg bg-background border text-center">
                  <span className="text-xs text-muted-foreground block">Channel</span>
                  <span className="text-[11px] font-mono text-indigo-400 font-semibold truncate block">SMS + WhatsApp</span>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Form Tabs */}
          <Tabs defaultValue="send-message" className="w-full">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="send-message" className="gap-2 text-xs sm:text-sm">
                <Send className="h-3.5 w-3.5" /> Messaging
              </TabsTrigger>
              <TabsTrigger value="vibes-logs" className="gap-2 text-xs sm:text-sm">
                <Flame className="h-3.5 w-3.5" /> Vibes Bot ({vibesLogs.length})
              </TabsTrigger>
              <TabsTrigger value="bot-logs" className="gap-2 text-xs sm:text-sm">
                <History className="h-3.5 w-3.5" /> Twilio Logs
              </TabsTrigger>
            </TabsList>

            <TabsContent value="send-message" className="pt-4">
              <form onSubmit={handleSendSystematicMessage} className="space-y-4">
                <div className="flex items-center gap-4">
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="broadcast-check"
                      checked={isBroadcast}
                      onChange={(e) => setIsBroadcast(e.target.checked)}
                      className="rounded border-border text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                    />
                    <Label htmlFor="broadcast-check" className="text-xs font-medium cursor-pointer">
                      Broadcast to all news subscribers
                    </Label>
                  </div>
                </div>

                {!isBroadcast && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Recipient Phone Number (with Country Code)</Label>
                    <Input
                      placeholder="+2348012345678 or +12025550123"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                      className="bg-secondary/40 border-border text-sm"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Channel Type</Label>
                  <RadioGroup value={channel} onValueChange={(val: any) => setChannel(val)} className="flex gap-4">
                    <div className="flex items-center space-x-2">
                      <RadioGroupItem value="sms" id="r-sms" />
                      <Label htmlFor="r-sms" className="text-xs cursor-pointer">Twilio SMS</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <RadioGroupItem value="whatsapp" id="r-wa" />
                      <Label htmlFor="r-wa" className="text-xs cursor-pointer">Twilio WhatsApp</Label>
                    </div>
                  </RadioGroup>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Automated Message Content</Label>
                  <Textarea
                    placeholder="Enter systematic message to dispatch..."
                    value={customMessage}
                    onChange={(e) => setCustomMessage(e.target.value)}
                    className="bg-secondary/40 border-border text-sm min-h-[100px]"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isSendingMessage}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium gap-2 shadow-sm"
                >
                  {isSendingMessage ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Dispatching via Twilio...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" /> Dispatch Systematic Bot Message
                    </>
                  )}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="vibes-logs" className="pt-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Recent @lonkindvibes Posts</span>
                <Button variant="ghost" size="sm" onClick={fetchVibesStatus} className="h-7 text-xs gap-1">
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </Button>
              </div>
              <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                {vibesLogs.length === 0 ? (
                  <div className="text-center py-8 text-xs text-muted-foreground">No Vibes Bot posts recorded yet.</div>
                ) : (
                  vibesLogs.map((log) => (
                    <div key={log.id} className="p-3 rounded-lg bg-secondary/40 border border-border/50 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          <Flame className="h-3.5 w-3.5 text-fuchsia-500" /> @lonkindvibes · {String(log.category || '').replace('_', ' ')}
                        </span>
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {log.format || 'post'} · {log.trigger || 'admin'}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground line-clamp-2">{log.content}</p>
                      {log.mediaUrl && (
                        <img
                          src={log.mediaUrl}
                          alt="Vibes Bot post preview"
                          className="h-16 w-24 rounded-md object-cover border border-border/60"
                        />
                      )}
                      <div className="text-[10px] text-muted-foreground">
                        {log.timestampMs ? formatDistanceToNow(new Date(log.timestampMs), { addSuffix: true }) : 'Just now'}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </TabsContent>

            <TabsContent value="bot-logs" className="pt-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Recent Bot Events</span>
                <Button variant="ghost" size="sm" onClick={fetchBotLogs} disabled={isLoadingLogs} className="h-7 text-xs gap-1">
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`} /> Refresh
                </Button>
              </div>

              <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                {botLogs.length === 0 ? (
                  <div className="text-center py-8 text-xs text-muted-foreground">No Twilio bot logs recorded yet.</div>
                ) : (
                  botLogs.map((log) => (
                    <div key={log.id} className="p-3 rounded-lg bg-secondary/40 border border-border/50 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          <Bot className="h-3.5 w-3.5 text-emerald-500" /> {log.botName || 'Twilio Bot'}
                        </span>
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {log.channel || log.type || 'bot_action'}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground line-clamp-2">{log.content || log.message || log.incomingMessage}</p>
                      <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1">
                        <span>Status: {log.simulated ? 'Simulated' : log.success ? 'Success' : 'Queued'}</span>
                        <span>{log.timestamp ? formatDistanceToNow(log.timestamp.toDate ? log.timestamp.toDate() : new Date(), { addSuffix: true }) : 'Just now'}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
