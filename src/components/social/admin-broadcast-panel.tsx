'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Megaphone,
  Send,
  Sparkles,
  Users,
  Bell,
  MessageSquare,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { toast } from '@/hooks/use-toast';

interface BroadcastHistoryItem {
  id: string;
  title: string;
  message: string;
  presetKey: string;
  deliveryMode: string;
  senderHandle: string;
  totalTargetedUsers: number;
  notificationsWritten: number;
  dmsWritten: number;
  pushSucceeded: number;
  createdAtIso: string | null;
}

const SEASONAL_PRESETS: Array<{
  key: 'christmas' | 'new_year' | 'announcement';
  label: string;
  title: string;
  message: string;
}> = [
  {
    key: 'christmas',
    label: 'Christmas Wishes',
    title: 'Merry Christmas from Mow & Lonkind! 🎄',
    message:
      'Merry Christmas to every creator, community leader, and friend across Lonkind! Wishing you and your loved ones joy, peace, warmth, and an unforgettable festive celebration. Thank you for building with us — share your holiday moments and go live with friends today!',
  },
  {
    key: 'new_year',
    label: 'New Year Wishes',
    title: 'Happy New Year from Lonkind! 🎆',
    message:
      'Happy New Year! Thank you for being part of Lonkind this year. Wishing you fresh breakthroughs, bigger live streams, thriving communities, and endless moments together in the year ahead. Let us make this year extraordinary!',
  },
  {
    key: 'announcement',
    label: 'Founder Update',
    title: 'Message from Mow (@mow) — Lonkind Update 📢',
    message:
      'Hey Lonkind family! Thank you for sharing, streaming, and growing with us. Here is what is new on Lonkind — tap Open Messages to stay connected.',
  },
];

export default function AdminBroadcastPanel() {
  const [title, setTitle] = useState(SEASONAL_PRESETS[0].title);
  const [message, setMessage] = useState(SEASONAL_PRESETS[0].message);
  const [presetKey, setPresetKey] = useState<'christmas' | 'new_year' | 'announcement' | 'custom'>('christmas');
  const [deliveryMode, setDeliveryMode] = useState<'both' | 'notification' | 'dm'>('both');
  const [sendPush, setSendPush] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [estimatedUsers, setEstimatedUsers] = useState<number | null>(null);
  const [senderHandle, setSenderHandle] = useState('mow');
  const [history, setHistory] = useState<BroadcastHistoryItem[]>([]);
  const [lastResult, setLastResult] = useState<{
    totalTargetedUsers: number;
    dmsWritten: number;
    notificationsWritten: number;
    pushSucceeded: number;
  } | null>(null);

  const loadHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/admin/broadcast-message', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setEstimatedUsers(typeof data.estimatedUsers === 'number' ? data.estimatedUsers : null);
        if (data.senderHandle) setSenderHandle(data.senderHandle);
        setHistory(Array.isArray(data.broadcasts) ? data.broadcasts : []);
      }
    } catch {
      // silent
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const applyPreset = (preset: (typeof SEASONAL_PRESETS)[number]) => {
    setPresetKey(preset.key);
    setTitle(preset.title);
    setMessage(preset.message);
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast({
        variant: 'destructive',
        title: 'Missing Message',
        description: 'Enter both a broadcast title and message body.',
      });
      return;
    }

    setIsSending(true);
    setLastResult(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Please sign in to your Super-Admin (@mow) account.');
      }

      const res = await fetch('/api/admin/broadcast-message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          message: message.trim(),
          deliveryMode,
          sendPush,
          presetKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not deliver broadcast.');
      }

      setLastResult({
        totalTargetedUsers: Number(data.totalTargetedUsers || 0),
        dmsWritten: Number(data.dmsWritten || 0),
        notificationsWritten: Number(data.notificationsWritten || 0),
        pushSucceeded: Number(data.pushSucceeded || 0),
      });

      toast({
        title: 'All-Users Broadcast Delivered!',
        description: `Sent to ${data.totalTargetedUsers} Lonkind accounts from @${senderHandle}.`,
      });
      void loadHistory();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Broadcast Failed',
        description: err?.message || 'Unable to send broadcast.',
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="border-indigo-500/30 bg-gradient-to-br from-indigo-950/20 via-background to-background">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-xl font-extrabold flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-indigo-500" />
                Founder Broadcast to All Users (@{senderHandle})
              </CardTitle>
              <CardDescription className="mt-1">
                Drop a seasonal wish (Christmas, New Year) or platform update that reaches every active Lonkind user
                via Direct Message, Notification Bell, and Push Alert.
              </CardDescription>
            </div>
            {estimatedUsers !== null && (
              <Badge variant="secondary" className="text-xs font-bold px-3 py-1">
                <Users className="h-3.5 w-3.5 mr-1.5 text-indigo-500" />
                {estimatedUsers.toLocaleString()} Total Accounts
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Quick Presets */}
          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground font-bold">
              Quick Seasonal Templates
            </Label>
            <div className="flex flex-wrap gap-2">
              {SEASONAL_PRESETS.map((preset) => (
                <Button
                  key={preset.key}
                  type="button"
                  size="sm"
                  variant={presetKey === preset.key ? 'default' : 'outline'}
                  onClick={() => applyPreset(preset)}
                  className="rounded-full text-xs font-bold"
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSendBroadcast} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="broadcast-title">Broadcast Subject / Greeting Title</Label>
              <Input
                id="broadcast-title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setPresetKey('custom');
                }}
                maxLength={120}
                placeholder="e.g. Merry Christmas from Lonkind! 🎄"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="broadcast-message">Message to All Lonkind Users</Label>
              <Textarea
                id="broadcast-message"
                rows={5}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setPresetKey('custom');
                }}
                maxLength={1500}
                placeholder="Write your Christmas wishes, New Year greeting, or important update..."
              />
              <p className="text-[11px] text-muted-foreground text-right">{message.length} / 1500</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-border/70 p-4 bg-muted/20">
              <div className="space-y-2">
                <Label className="text-xs font-bold">Delivery Channels</Label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={deliveryMode === 'both' ? 'default' : 'outline'}
                    onClick={() => setDeliveryMode('both')}
                    className="text-xs"
                  >
                    <MessageSquare className="h-3.5 w-3.5 mr-1" /> DM + Bell (Recommended)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={deliveryMode === 'dm' ? 'default' : 'outline'}
                    onClick={() => setDeliveryMode('dm')}
                    className="text-xs"
                  >
                    DM Only
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={deliveryMode === 'notification' ? 'default' : 'outline'}
                    onClick={() => setDeliveryMode('notification')}
                    className="text-xs"
                  >
                    <Bell className="h-3.5 w-3.5 mr-1" /> Bell Only
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label htmlFor="broadcast-push-toggle" className="text-xs font-bold">
                    Include Push Alert
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Also wake subscribed devices via FCM push notifications.
                  </p>
                </div>
                <Switch
                  id="broadcast-push-toggle"
                  checked={sendPush}
                  onCheckedChange={setSendPush}
                />
              </div>
            </div>

            {lastResult && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-start gap-3 text-xs sm:text-sm">
                <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-emerald-700 dark:text-emerald-300">
                    Broadcast sent to {lastResult.totalTargetedUsers.toLocaleString()} Lonkind users!
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    DMs delivered: {lastResult.dmsWritten.toLocaleString()} • Bell notifications:{' '}
                    {lastResult.notificationsWritten.toLocaleString()} • Push delivered:{' '}
                    {lastResult.pushSucceeded.toLocaleString()}
                  </p>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button type="submit" disabled={isSending} className="font-bold px-6">
                {isSending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Sending to All Users...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4 mr-2" />
                    Drop Message to All Users
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Broadcast History */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-bold">Recent Founder Broadcasts</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoadingHistory ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading broadcast log...
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2">
              No broadcasts sent yet. Send your first Christmas or New Year greeting above!
            </p>
          ) : (
            <div className="space-y-3">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-border/60 p-3.5 space-y-1.5 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-foreground">{item.title}</span>
                    <span className="text-[11px] text-muted-foreground">
                      @{item.senderHandle} •{' '}
                      {item.createdAtIso ? item.createdAtIso.slice(0, 16).replace('T', ' ') : 'Just now'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{item.message}</p>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-medium text-muted-foreground">
                    <Badge variant="outline" className="text-[10px]">
                      Users: {item.totalTargetedUsers}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      DMs: {item.dmsWritten}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      Notifications: {item.notificationsWritten}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
