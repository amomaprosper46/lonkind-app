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
      // Luxury Signature Yacht: Deep maritime horn -> Crowd shouting & cheering party deck -> Speed-out turbo wake
      // 1. Deep twin-tone luxury yacht horn on entrance (0.1s - 1.5s)
      [73.42, 110.0, 146.83].forEach((f) => scheduleTone(f, f * 0.99, 0.08, 1.45, 'sawtooth', 0.14));
      [146.83, 220.0].forEach((f) => scheduleTone(f, f * 0.995, 0.12, 1.35, 'triangle', 0.16));

      // 2. Ocean wave rush across full voyage
      scheduleNoise(0.05, Math.min(5.6, totalSec - 0.3), 340, 0.14, 'lowpass');

      // 3. Crowd shouting & cheering on deck during slow-play center showcase (1.1s - 4.8s)
      const cheerDur = Math.max(1.8, Math.min(3.8, totalSec - 1.7));
      scheduleNoise(1.05, cheerDur, 520, 0.22, 'bandpass');   // Warm crowd roar body
      scheduleNoise(1.15, cheerDur, 1180, 0.20, 'bandpass');  // Cheering voices formant
      scheduleNoise(1.25, cheerDur, 2250, 0.14, 'bandpass');  // Excited shouts & claps
      // Rhythmic party crowd shouts ("Hey! Hey! Woo!") & upbeat celebration pulse
      [1.35, 1.85, 2.35, 2.85, 3.35, 3.85].forEach((t, idx) => {
        if (t < totalSec - 0.9) {
          scheduleNoise(t, 0.28, 1450 + (idx % 2) * 380, 0.22, 'bandpass');
          scheduleTone(idx % 2 === 0 ? 92.5 : 110.0, 58, t, 0.22, 'sine', 0.24); // Party bass kick
        }
      });
      // Celebratory yacht party horn + sparkle chimes during slow-play
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((n, idx) =>
        scheduleTone(n, n * 1.01, 1.45 + idx * 0.13, 0.95, 'sine', 0.15)
      );

      // 4. Speed-out engine surge & water spray rush at exit (last ~1.2s)
      const exitStart = Math.max(2.0, totalSec - 1.35);
      scheduleTone(82, 235, exitStart, 1.15, 'sawtooth', 0.16);
      scheduleNoise(exitStart, 1.1, 1650, 0.20, 'highpass');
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

/**
 * Crisp, pitch-climbing Web Audio chime for tactile small combo gifts (Rose, Heart, Perfume, Ring).
 * Each tap climbs a celebratory pentatonic scale and sparks a shimmer chord at x10 / x25 / x50 milestones.
 */
export function playMicroGiftChime(options: {
  giftId: string;
  combo?: number;
  enabled?: boolean;
}): void {
  if (options.enabled === false || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const combo = Math.max(1, options.combo || 1);
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const baseFreq = pentatonic[(combo - 1) % pentatonic.length];

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.22, now + 0.02);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    master.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = options.giftId === 'ring' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.12, now + 0.16);
    osc.connect(master);
    osc.start(now);
    osc.stop(now + 0.44);

    // Extra celebratory sparkle chord on milestone combos (x5, x10, x25, x50)
    if (combo === 5 || combo === 10 || combo === 25 || combo >= 50) {
      [baseFreq * 1.25, baseFreq * 1.5].forEach((f, idx) => {
        const o2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        o2.type = 'sine';
        o2.frequency.setValueAtTime(f, now + 0.05 + idx * 0.05);
        g2.gain.setValueAtTime(0.0001, now + 0.05 + idx * 0.05);
        g2.gain.linearRampToValueAtTime(0.16, now + 0.08 + idx * 0.05);
        g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        o2.connect(g2);
        g2.connect(master);
        o2.start(now + 0.05 + idx * 0.05);
        o2.stop(now + 0.48);
      });
    }

    window.setTimeout(() => {
      if (ctx.state !== 'closed') ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore autoplay blocks
  }
}
