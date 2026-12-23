'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Mic } from 'lucide-react';
import { cn } from '@/lib/utils';

const SPEED_STEPS = [1, 1.5, 2] as const;
const WAVEFORM_BARS = [35, 65, 90, 50, 80, 45, 95, 70, 55, 85, 40, 75, 60, 88, 50, 68, 42, 78];

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function VoiceNotePlayer({
  src,
  durationSec,
  inverted = false,
  compact = false,
}: {
  src: string;
  durationSec?: number;
  inverted?: boolean;
  compact?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [resolvedDuration, setResolvedDuration] = useState<number>(durationSec || 0);
  const [speedIndex, setSpeedIndex] = useState(0);

  const speed = SPEED_STEPS[speedIndex]!;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (typeof durationSec === 'number' && durationSec > 0) {
      setResolvedDuration(durationSec);
    }
  }, [durationSec]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeedIndex((prev) => (prev + 1) % SPEED_STEPS.length);
  };

  const handleSeekBarClick = (idx: number) => {
    const audio = audioRef.current;
    const total = resolvedDuration || audio?.duration || 0;
    if (!audio || !Number.isFinite(total) || total <= 0) return;
    const ratio = (idx + 0.5) / WAVEFORM_BARS.length;
    audio.currentTime = total * ratio;
    setCurrentTime(audio.currentTime);
  };

  const totalSec = resolvedDuration > 0 ? resolvedDuration : 0;
  const progressRatio = totalSec > 0 ? Math.min(1, currentTime / totalSec) : 0;

  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-xl select-none',
        compact ? 'min-w-[180px] py-1' : 'min-w-[215px] sm:min-w-[250px] py-1 px-0.5'
      )}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={() => {
          const d = audioRef.current?.duration;
          if (d && Number.isFinite(d) && d > 0) {
            setResolvedDuration(d);
          }
        }}
        onTimeUpdate={() => {
          if (audioRef.current) setCurrentTime(audioRef.current.currentTime);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onPause={() => setIsPlaying(false)}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95',
          inverted
            ? 'bg-primary-foreground text-primary hover:bg-primary-foreground/90'
            : 'bg-primary text-primary-foreground hover:bg-primary/90'
        )}
      >
        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-end gap-[2px] h-5 cursor-pointer" aria-label="Voice waveform">
          {WAVEFORM_BARS.map((heightPct, idx) => {
            const barRatio = (idx + 1) / WAVEFORM_BARS.length;
            const active = progressRatio >= barRatio;
            return (
              <span
                key={idx}
                onClick={() => handleSeekBarClick(idx)}
                style={{ height: `${heightPct}%` }}
                className={cn(
                  'flex-1 rounded-full transition-colors min-w-[2px]',
                  active
                    ? inverted
                      ? 'bg-primary-foreground'
                      : 'bg-primary'
                    : inverted
                    ? 'bg-primary-foreground/35'
                    : 'bg-muted-foreground/35'
                )}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] font-semibold opacity-80 leading-none">
          <span className="inline-flex items-center gap-1">
            <Mic className="h-2.5 w-2.5" />
            {formatDuration(isPlaying || currentTime > 0 ? currentTime : totalSec)}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={cycleSpeed}
        title="Playback speed"
        className={cn(
          'px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 transition-colors',
          inverted
            ? 'bg-primary-foreground/20 text-primary-foreground hover:bg-primary-foreground/30'
            : 'bg-muted text-foreground hover:bg-muted/80'
        )}
      >
        {speed}x
      </button>
    </div>
  );
}
