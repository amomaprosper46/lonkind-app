'use client';

import type { GiftPhysicsArchetype } from './gift-animation-manifest';

/**
 * Lonkind Real-Life Recorded Studio Gift Audio Engine
 * ====================================================
 * Uses genuine real-world recorded MP3 audio clips stored locally in `/gifts/audio/*.mp3`
 * (real supercar engine rev & drive-by, real ship foghorn + ocean waves + cheering crowd +
 * fireworks, real rocket ignition & turbine, real African lion roar, real fire & eagle cry,
 * real orchestral brass royal fanfare, real crystal glass clinks, real perfume spray spritz,
 * real human heartbeat, and real acoustic harp).
 *
 * ZERO synthetic oscillator beeps or toy sounds.
 */

export interface RealAudioCue {
  src: string;
  delayMs: number;
  volume: number;
  maxDurationMs?: number;
  playbackRate?: number;
}

export const REAL_GIFT_AUDIO_SOUNDBANK: Record<GiftPhysicsArchetype, RealAudioCue[]> = {
  // Neon Supercar: Real sports car ignition -> high-RPM engine acceleration -> blistering drive-by
  hyper_velocity: [
    { src: '/gifts/audio/supercar-start.mp3', delayMs: 0, volume: 0.9, maxDurationMs: 2200 },
    { src: '/gifts/audio/supercar-rev.mp3', delayMs: 950, volume: 0.92, maxDurationMs: 2800 },
    { src: '/gifts/audio/supercar-driveby.mp3', delayMs: 2700, volume: 0.96, maxDurationMs: 2900 },
  ],
  // Luxury Yacht: Real ocean waves + deep ship horn on arrival -> real party crowd shouting & cheering during slow-play -> fireworks
  bioluminescent_voyage: [
    { src: '/gifts/audio/yacht-ocean.mp3', delayMs: 0, volume: 0.48, maxDurationMs: 6200 },
    { src: '/gifts/audio/yacht-horn.mp3', delayMs: 60, volume: 0.88, maxDurationMs: 2400 },
    { src: '/gifts/audio/yacht-crowd.mp3', delayMs: 1150, volume: 0.92, maxDurationMs: 4200 },
    { src: '/gifts/audio/yacht-fireworks.mp3', delayMs: 2150, volume: 0.72, maxDurationMs: 3600 },
  ],
  // Space Rocket: Real thunderous engine ignition rumble -> full-power space rocket turbine liftoff
  orbital_launch: [
    { src: '/gifts/audio/rocket-ignition.mp3', delayMs: 0, volume: 0.92, maxDurationMs: 2800 },
    { src: '/gifts/audio/rocket-turbine.mp3', delayMs: 1100, volume: 0.96, maxDurationMs: 4300 },
  ],
  // Golden Lion: Real low African lion growl -> fierce full wild lion roar
  golden_lion: [
    { src: '/gifts/audio/lion-growl.mp3', delayMs: 60, volume: 0.86, maxDurationMs: 2200 },
    { src: '/gifts/audio/lion-roar.mp3', delayMs: 1050, volume: 0.98, maxDurationMs: 4200 },
  ],
  // Fire Phoenix: Real roaring fire flames + real wild eagle cry -> climax flame burst & soaring cry
  solar_phoenix: [
    { src: '/gifts/audio/phoenix-fire.mp3', delayMs: 0, volume: 0.86, maxDurationMs: 3400 },
    { src: '/gifts/audio/phoenix-eagle.mp3', delayMs: 320, volume: 0.92, maxDurationMs: 2400 },
    { src: '/gifts/audio/phoenix-fire.mp3', delayMs: 3400, volume: 0.9, maxDurationMs: 3600 },
    { src: '/gifts/audio/phoenix-eagle.mp3', delayMs: 3700, volume: 0.95, maxDurationMs: 2600 },
  ],
  // Royal Crown: Real orchestral grand brass trumpet fanfare + real crystal sparkle
  sovereign_crown: [
    { src: '/gifts/audio/crown-fanfare.mp3', delayMs: 0, volume: 0.92, maxDurationMs: 4600 },
    { src: '/gifts/audio/diamond-crystal.mp3', delayMs: 1350, volume: 0.62, maxDurationMs: 2800 },
  ],
  // Universe: Real cinematic deep space bass impact + epic orchestral swell + supernova impact
  cosmic_singularity: [
    { src: '/gifts/audio/universe-impact.mp3', delayMs: 0, volume: 0.92, maxDurationMs: 3400 },
    { src: '/gifts/audio/universe-orchestra.mp3', delayMs: 1100, volume: 0.88, maxDurationMs: 4500 },
    { src: '/gifts/audio/universe-impact.mp3', delayMs: 4200, volume: 0.95, maxDurationMs: 3400 },
  ],
  // Diamond Radiance: Real crisp crystal glass clink + real crystal chime resonance
  prism_diamond: [
    { src: '/gifts/audio/glass-clink.mp3', delayMs: 0, volume: 0.9, maxDurationMs: 2000 },
    { src: '/gifts/audio/diamond-crystal.mp3', delayMs: 180, volume: 0.86, maxDurationMs: 3600 },
  ],
  // Fallback luxury bloom: Real acoustic harp sweep
  lumina_bloom: [
    { src: '/gifts/audio/rose-harp.mp3', delayMs: 0, volume: 0.82, maxDurationMs: 3400 },
  ],
};

export const MICRO_GIFT_REAL_AUDIO: Record<string, { src: string; volume: number; maxDurationMs: number }> = {
  perfume: { src: '/gifts/audio/perfume-spray.mp3', volume: 0.86, maxDurationMs: 1400 },
  heart: { src: '/gifts/audio/heart-beat.mp3', volume: 0.9, maxDurationMs: 1200 },
  rose: { src: '/gifts/audio/rose-harp.mp3', volume: 0.72, maxDurationMs: 1600 },
  ring: { src: '/gifts/audio/glass-clink.mp3', volume: 0.88, maxDurationMs: 1300 },
  diamond: { src: '/gifts/audio/diamond-crystal.mp3', volume: 0.84, maxDurationMs: 1700 },
};

const activeMicroClips: HTMLAudioElement[] = [];

function fadeOutAndStopAudio(audio: HTMLAudioElement, fadeMs = 420) {
  try {
    const startVol = audio.volume;
    if (audio.paused || startVol <= 0.01) {
      audio.pause();
      audio.src = '';
      return;
    }
    const steps = 8;
    const stepMs = Math.max(20, Math.floor(fadeMs / steps));
    let step = 0;
    const iv = window.setInterval(() => {
      step += 1;
      const ratio = Math.max(0, 1 - step / steps);
      try {
        audio.volume = Math.max(0, startVol * ratio);
      } catch {}
      if (step >= steps) {
        window.clearInterval(iv);
        try {
          audio.pause();
          audio.src = '';
        } catch {}
      }
    }, stepMs);
  } catch {
    try {
      audio.pause();
      audio.src = '';
    } catch {}
  }
}

/**
 * Plays authentic, real-life recorded multi-track audio cues synchronized to the gift's
 * Entrance -> Showcase -> Exit choreography, with deterministic cleanup on stop/unmount.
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

  let stopped = false;
  const activeClips: HTMLAudioElement[] = [];
  const timers: number[] = [];

  const volumeScale = options.reducedMotion ? 0.55 : 1.0;
  const rawCues = REAL_GIFT_AUDIO_SOUNDBANK[options.archetype] || REAL_GIFT_AUDIO_SOUNDBANK.lumina_bloom;
  // In reduced-motion mode, play only the single primary iconic real sound for the gift
  const cues = options.reducedMotion ? rawCues.slice(0, 1) : rawCues;

  const launchCue = (cue: RealAudioCue) => {
    if (stopped) return;
    try {
      const audio = new Audio(cue.src);
      audio.preload = 'auto';
      audio.volume = Math.max(0, Math.min(1, cue.volume * volumeScale));
      if (cue.playbackRate) {
        audio.playbackRate = cue.playbackRate;
      }
      activeClips.push(audio);
      audio.play().catch(() => {
        // Browser autoplay policy blocked before user gesture — fail silently
      });

      const clipEndMs = Math.min(
        cue.maxDurationMs ?? options.durationMs,
        Math.max(600, options.durationMs - cue.delayMs)
      );
      const fadeTimer = window.setTimeout(() => {
        if (!stopped) fadeOutAndStopAudio(audio, 480);
      }, Math.max(250, clipEndMs - 480));
      timers.push(fadeTimer);
    } catch {
      // Ignore unsupported audio errors
    }
  };

  for (const cue of cues) {
    if (cue.delayMs <= 0) {
      launchCue(cue);
    } else if (cue.delayMs < options.durationMs - 300) {
      const t = window.setTimeout(() => launchCue(cue), cue.delayMs);
      timers.push(t);
    }
  }

  const endTimer = window.setTimeout(() => {
    if (stopped) return;
    activeClips.forEach((clip) => fadeOutAndStopAudio(clip, 380));
  }, Math.max(800, options.durationMs - 380));
  timers.push(endTimer);

  return () => {
    if (stopped) return;
    stopped = true;
    timers.forEach((id) => window.clearTimeout(id));
    activeClips.forEach((clip) => {
      try {
        clip.pause();
        clip.src = '';
      } catch {}
    });
    activeClips.length = 0;
  };
}

/**
 * Plays authentic real-life foley sound for combo micro gifts
 * (real perfume spray spritz, real human heartbeat, real acoustic harp for rose, real crystal/gold clink for ring).
 */
export function playMicroGiftChime(options: {
  giftId: string;
  combo?: number;
  enabled?: boolean;
}): void {
  if (options.enabled === false || typeof window === 'undefined') return;
  try {
    const key = String(options.giftId || '').trim().toLowerCase();
    const spec = MICRO_GIFT_REAL_AUDIO[key] || {
      src: '/gifts/audio/glass-clink.mp3',
      volume: 0.82,
      maxDurationMs: 1300,
    };

    // Cap simultaneous micro clips at 3 so rapid x50 combos stay crisp & undistorted
    while (activeMicroClips.length >= 3) {
      const oldest = activeMicroClips.shift();
      if (oldest) {
        try {
          oldest.pause();
          oldest.src = '';
        } catch {}
      }
    }

    const audio = new Audio(spec.src);
    audio.preload = 'auto';
    audio.volume = spec.volume;
    activeMicroClips.push(audio);

    audio.play().catch(() => {});

    window.setTimeout(() => {
      fadeOutAndStopAudio(audio, 280);
      const idx = activeMicroClips.indexOf(audio);
      if (idx !== -1) activeMicroClips.splice(idx, 1);
    }, spec.maxDurationMs);
  } catch {
    // Ignore autoplay blocks
  }
}
