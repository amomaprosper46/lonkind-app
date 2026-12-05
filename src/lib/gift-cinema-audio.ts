'use client';

import type { GiftPhysicsArchetype } from './gift-animation-manifest';

/**
 * Self-Contained Lonkind Lumina Cinema Web Audio Engine
 * =====================================================
 * Eliminates all missing `/gifts/audio/*.mp3` 404 requests by synthesizing
 * warm, studio-enveloped Entrance -> Showcase -> Exit acoustic layers directly
 * via Web Audio API, with strict AudioContext cleanup on stop/unmount.
 */
export function startGiftCinemaAudio(options: {
  archetype: GiftPhysicsArchetype;
  durationMs: number;
  enabled: boolean;
  reducedMotion?: boolean;
}): () => void {
  if (!options.enabled || typeof window === 'undefined') {
    return () => {};
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let closed = false;
  let ctx: AudioContext | null = null;

  try {
    ctx = new AudioCtx();
    const audioCtx = ctx;
    const now = audioCtx.currentTime;
    const totalSec = Math.max(1.2, options.durationMs / 1000);

    const master = audioCtx.createGain();
    const peakMaster = options.reducedMotion ? 0.16 : 0.34;
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(peakMaster, now + 0.14);
    master.gain.setValueAtTime(peakMaster, Math.max(now + 0.25, now + totalSec - 0.75));
    master.gain.exponentialRampToValueAtTime(0.0001, now + totalSec);
    master.connect(audioCtx.destination);

    const scheduleTone = (
      freqStart: number,
      freqEnd: number,
      startOffset: number,
      dur: number,
      wave: OscillatorType,
      gainPeak: number
    ) => {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + startOffset + dur);
      }
      g.gain.setValueAtTime(0.0001, now + startOffset);
      g.gain.linearRampToValueAtTime(gainPeak, now + startOffset + Math.min(0.08, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(g);
      g.connect(master);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.04);
    };

    const scheduleNoise = (
      startOffset: number,
      dur: number,
      filterHz: number,
      peak: number,
      filterType: BiquadFilterType = 'bandpass'
    ) => {
      const frames = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
      const buffer = audioCtx.createBuffer(1, frames, audioCtx.sampleRate);
      const ch = buffer.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, 0.75);
      }
      const src = audioCtx.createBufferSource();
      const flt = audioCtx.createBiquadFilter();
      const g = audioCtx.createGain();
      src.buffer = buffer;
      flt.type = filterType;
      flt.frequency.setValueAtTime(filterHz, now + startOffset);
      g.gain.setValueAtTime(0.0001, now + startOffset);
      g.gain.linearRampToValueAtTime(peak, now + startOffset + Math.min(0.08, dur * 0.2));
      g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(master);
      src.start(now + startOffset);
      src.stop(now + startOffset + dur + 0.04);
    };

    // Reduced-motion mode: soft single crystalline chime only
    if (options.reducedMotion) {
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        scheduleTone(freq, freq, idx * 0.08, 0.9, 'sine', 0.25);
      });
    } else if (options.archetype === 'hyper_velocity') {
      // Smooth kinetic turbo sweep + shift chimes
      scheduleTone(68, 220, 0.05, 1.1, 'sawtooth', 0.24);
      scheduleTone(140, 320, 1.2, 1.5, 'sawtooth', 0.22);
      scheduleTone(44, 110, 0.05, 2.8, 'triangle', 0.30);
      scheduleNoise(1.15, 0.45, 1900, 0.18, 'highpass');
      scheduleNoise(2.65, 0.45, 2200, 0.18, 'highpass');
    } else if (options.archetype === 'bioluminescent_voyage') {
      // Warm maritime brass chord + subtle wave shimmer + celebratory chimes
      [65.41, 98.0, 130.81].forEach((f) => scheduleTone(f, f * 0.98, 0.15, 1.8, 'triangle', 0.22));
      scheduleNoise(0.1, Math.min(4.2, totalSec - 0.5), 320, 0.14, 'lowpass');
      [523.25, 659.25, 783.99, 1046.5].forEach((n, idx) =>
        scheduleTone(n, n, 1.35 + idx * 0.12, 1.1, 'sine', 0.18)
      );
    } else if (options.archetype === 'orbital_launch') {
      // Sub-bass ignition rumble + ascending harmonic glide
      scheduleNoise(0.05, 2.6, 520, 0.28, 'lowpass');
      scheduleTone(55, 185, 0.1, 2.4, 'sawtooth', 0.22);
      [392.0, 523.25, 783.99].forEach((n, idx) =>
        scheduleTone(n, n * 1.02, 1.6 + idx * 0.15, 1.4, 'triangle', 0.16)
      );
    } else if (options.archetype === 'solar_phoenix' || options.archetype === 'golden_lion') {
      // Majestic sub-bass swell + harmonic shimmer chord
      scheduleTone(65.41, 48, 0.1, 2.4, 'sawtooth', 0.24);
      scheduleNoise(0.08, 1.8, 920, 0.22, 'bandpass');
      [261.63, 329.63, 392.0, 523.25, 659.25].forEach((n, idx) =>
        scheduleTone(n, n, 0.45 + idx * 0.09, 2.2, 'triangle', 0.14)
      );
    } else if (options.archetype === 'cosmic_singularity') {
      // Deep space resonant pad + celestial bloom
      scheduleTone(55, 110, 0.05, 2.2, 'sine', 0.28);
      scheduleTone(110, 220, 1.4, 2.8, 'triangle', 0.18);
      [440, 554.37, 659.25, 880].forEach((n, idx) =>
        scheduleTone(n, n * 1.01, 2.0 + idx * 0.14, 2.2, 'sine', 0.13)
      );
    } else {
      // Sovereign Crown / Prism Diamond / Lumina Bloom crystalline fanfare
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((n, idx) =>
        scheduleTone(n, n, 0.08 + idx * 0.09, 1.3, 'triangle', 0.18)
      );
    }
  } catch {
    // Browser autoplay or AudioContext restriction — fail silently
  }

  return () => {
    if (closed) return;
    closed = true;
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
    }
    ctx = null;
  };
}
