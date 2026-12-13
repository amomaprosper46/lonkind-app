'use client';

import React from 'react';
import {
  Sliders,
  Sun,
  FlipHorizontal2,
  Radio,
  Video,
  Sparkles,
  Clock,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { SLOW_MODE_OPTIONS, type SlowModeSeconds } from '@/lib/live-upgrades';

export type ArFilterId = 'normal' | 'sparkles' | 'warm' | 'neon' | 'vintage' | 'golden';

const AR_FILTERS: Array<{ id: ArFilterId; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'sparkles', label: 'Sparkles' },
  { id: 'warm', label: 'Warm' },
  { id: 'neon', label: 'Neon' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'golden', label: 'Golden' },
];

const RING_LIGHT_OPTIONS: Array<{ value: 0 | 1 | 2 | 3; label: string }> = [
  { value: 0, label: 'Off' },
  { value: 1, label: 'Soft' },
  { value: 2, label: 'Bright' },
  { value: 3, label: 'Max Glow' },
];

interface LiveStudioControlsModalProps {
  isOpen: boolean;
  onClose: () => void;
  ringLightLevel: 0 | 1 | 2 | 3;
  onChangeRingLight: (level: 0 | 1 | 2 | 3) => void;
  mirrorCamera: boolean;
  onToggleMirrorCamera: (mirrored: boolean) => void;
  streamMode: 'video' | 'audio';
  onChangeStreamMode: (mode: 'video' | 'audio') => void;
  activeFilter: ArFilterId;
  onChangeFilter: (filter: ArFilterId) => void;
  slowModeSeconds: SlowModeSeconds;
  onChangeSlowMode: (seconds: SlowModeSeconds) => void;
  followersOnlyChat: boolean;
  onToggleFollowersOnlyChat: (enabled: boolean) => void;
}

export function LiveStudioControlsModal({
  isOpen,
  onClose,
  ringLightLevel,
  onChangeRingLight,
  mirrorCamera,
  onToggleMirrorCamera,
  streamMode,
  onChangeStreamMode,
  activeFilter,
  onChangeFilter,
  slowModeSeconds,
  onChangeSlowMode,
  followersOnlyChat,
  onToggleFollowersOnlyChat,
}: LiveStudioControlsModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-slate-950 border border-white/15 p-5 shadow-2xl max-h-[85vh] flex flex-col space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center">
              <Sliders className="h-4 w-4 text-indigo-400" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-white">Live Studio &amp; Chat Controls</h3>
              <p className="text-[11px] text-slate-400">
                Lighting, filters, audio mode &amp; anti-spam chat rules
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8 rounded-full text-slate-400"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="overflow-y-auto space-y-4 pr-1 text-xs">
          {/* Ring-Light Soft Glow Booster */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-amber-300">
              <Sun className="h-4 w-4" />
              <span>Ring-Light Brightness &amp; Glow</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {RING_LIGHT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeRingLight(opt.value)}
                  className={`py-2 px-2 rounded-xl font-bold border transition-all ${
                    ringLightLevel === opt.value
                      ? 'bg-amber-500 text-black border-amber-400'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* AR Visual Filter */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-pink-300">
              <Sparkles className="h-4 w-4" />
              <span>Visual Stage Filter</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {AR_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onChangeFilter(f.id)}
                  className={`py-2 px-2 rounded-xl font-bold border transition-all ${
                    activeFilter === f.id
                      ? 'bg-pink-600 text-white border-pink-400'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Mirror Front Camera + Audio-Only Mode */}
          <div className="rounded-2xl border border-white/10 bg-white/5 divide-y divide-white/10">
            <div className="p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FlipHorizontal2 className="h-4 w-4 text-cyan-400 shrink-0" />
                <div>
                  <p className="font-bold text-white">Mirror Front Camera</p>
                  <p className="text-[11px] text-slate-400">Turn off when showing signs or text</p>
                </div>
              </div>
              <Switch
                checked={mirrorCamera}
                onCheckedChange={onToggleMirrorCamera}
                aria-label="Toggle Mirror Front Camera"
              />
            </div>

            <div className="p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {streamMode === 'audio' ? (
                  <Radio className="h-4 w-4 text-indigo-400 shrink-0" />
                ) : (
                  <Video className="h-4 w-4 text-emerald-400 shrink-0" />
                )}
                <div>
                  <p className="font-bold text-white">Audio-Only Low-Data Mode</p>
                  <p className="text-[11px] text-slate-400">
                    {streamMode === 'audio'
                      ? 'Camera paused — broadcasting audio radio stage'
                      : 'Switch between Video and Audio-Only live'}
                  </p>
                </div>
              </div>
              <Switch
                checked={streamMode === 'audio'}
                onCheckedChange={(checked) => onChangeStreamMode(checked ? 'audio' : 'video')}
                aria-label="Toggle Audio-Only Live Mode"
              />
            </div>
          </div>

          {/* Host Chat Anti-Spam Controls */}
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-3.5 space-y-3">
            <div className="flex items-center gap-1.5 font-extrabold text-emerald-300 uppercase tracking-wider text-[11px]">
              <Clock className="h-3.5 w-3.5" />
              <span>Chat Slow Mode &amp; Anti-Spam</span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {SLOW_MODE_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChangeSlowMode(sec)}
                  className={`py-2 rounded-xl font-bold border transition-all ${
                    slowModeSeconds === sec
                      ? 'bg-emerald-600 text-white border-emerald-400'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  {sec === 0 ? 'Off' : `${sec}s`}
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-emerald-400 shrink-0" />
                <div>
                  <p className="font-bold text-white">Followers-Only Chat</p>
                  <p className="text-[11px] text-slate-400">
                    Only your followers can send messages
                  </p>
                </div>
              </div>
              <Switch
                checked={followersOnlyChat}
                onCheckedChange={onToggleFollowersOnlyChat}
                aria-label="Toggle Followers-Only Chat"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
