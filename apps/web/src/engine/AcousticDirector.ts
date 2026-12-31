/**
 * Acoustic Engine v2 (`AcousticDirector.ts`) — Zero-Asset Web Audio API Foley & Ambience.
 * Features 4 independent mixer buses (Ambience, Foley, Alerts, Arena), per-district
 * smooth ambient beds, crystal hover chimes, Red Stuff outage alarm + GF(256) swell,
 * DeepBook laser ticks, Wellspring water drop/pump pulse, 4 elemental Arena SFX,
 * AND 5 distinct YETI SQUAD specialist chimes + hand-off swoosh + SENTINEL VETO horn!
 */
import type { CitadelDistrictId, SquadAgentId, YetiStance } from '@lofi-citadel/shared-types';

export interface AudioMixerState {
  masterMuted: boolean;
  ambience: number;
  foley: number;
  alerts: number;
  arena: number;
}

const DISTRICT_AMBIENT_FREQ: Record<CitadelDistrictId, { freq: number; q: number; droneHz: number }> = {
  sanctuary: { freq: 340, q: 1.5, droneHz: 65.41 },
  squad: { freq: 520, q: 2.2, droneHz: 98.0 },
  walrus: { freq: 440, q: 3.1, droneHz: 110.0 },
  vault: { freq: 310, q: 2.0, droneHz: 82.41 },
  deepbook: { freq: 240, q: 2.8, droneHz: 73.42 },
  shield: { freq: 620, q: 2.4, droneHz: 92.5 },
  wellspring: { freq: 880, q: 0.9, droneHz: 130.81 },
  flurry: { freq: 400, q: 1.2, droneHz: 55.0 },
  trials: { freq: 220, q: 2.5, droneHz: 58.27 },
  sdk: { freq: 380, q: 1.6, droneHz: 87.31 },
  ops: { freq: 460, q: 2.0, droneHz: 77.78 },
  info: { freq: 360, q: 1.4, droneHz: 65.41 },
};

const SQUAD_AGENT_NOTES: Record<SquadAgentId, number> = {
  glacier: 523.25, // C5 crisp cobalt
  sentinel: 311.13, // Eb4 alert tension
  router: 659.25, // E5 brass/gold tick
  archivist: 783.99, // G5 crystalline proof
  ripple: 587.33, // D5 aqua sonar
};

function readSavedMute(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem('glacier-audio-muted');
    if (raw === '0') return false;
    return true; // Strictly muted by default until user opts in!
  } catch {
    return true;
  }
}

export class AcousticDirector {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private foleyGain: GainNode | null = null;
  private alertsGain: GainNode | null = null;
  private arenaGain: GainNode | null = null;

  private windFilter: BiquadFilterNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private startedAmbience = false;
  private lastHoverAt = 0;

  private mixer: AudioMixerState = {
    masterMuted: readSavedMute(),
    ambience: 0.14,
    foley: 0.52,
    alerts: 0.62,
    arena: 0.68,
  };

  /** Unlocks Web Audio cleanly on the user's first pointer/key gesture (Chrome autoplay policy). */
  unlockOnGesture(): void {
    if (this.mixer.masterMuted) return;
    this.ensureContext();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.mixer.masterMuted ? 0 : 0.36;
      this.masterGain.connect(this.ctx.destination);

      this.ambienceGain = this.ctx.createGain();
      this.foleyGain = this.ctx.createGain();
      this.alertsGain = this.ctx.createGain();
      this.arenaGain = this.ctx.createGain();
      this.ambienceGain.gain.value = this.mixer.ambience;
      this.foleyGain.gain.value = this.mixer.foley;
      this.alertsGain.gain.value = this.mixer.alerts;
      this.arenaGain.gain.value = this.mixer.arena;

      this.ambienceGain.connect(this.masterGain);
      this.foleyGain.connect(this.masterGain);
      this.alertsGain.connect(this.masterGain);
      this.arenaGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private ensureAmbience(): void {
    if (this.startedAmbience) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.ambienceGain) return;
    this.startedAmbience = true;

    // Pinkish filtered Arctic wind bed
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      ch[i] = last * 2.0;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 340;
    this.windFilter.Q.value = 1.5;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.25;
    noise.connect(this.windFilter);
    this.windFilter.connect(windGain);
    windGain.connect(this.ambienceGain);
    noise.start();

    // Subtle crystalline harmonic sub-drone
    this.droneOsc = ctx.createOscillator();
    this.droneOsc.type = 'sine';
    this.droneOsc.frequency.value = 65.41;
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.055;
    this.droneOsc.connect(this.droneGain);
    this.droneGain.connect(this.ambienceGain);
    this.droneOsc.start();
  }

  getMixer(): AudioMixerState {
    return { ...this.mixer };
  }

  setMuted(muted: boolean): void {
    this.mixer.masterMuted = muted;
    try {
      window.localStorage.setItem('glacier-audio-muted', muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (!muted) {
      this.ensureContext();
      this.ensureAmbience();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, this.ctx.currentTime, 0.08);
    }
  }

  /** Ultra-soft felt tick on row/card/bubble hover (rate-limited to 60ms so it never spams). */
  playHoverTick(): void {
    if (this.mixer.masterMuted || !this.ctx || this.ctx.state !== 'running' || !this.foleyGain) return;
    const now = performance.now();
    if (now - this.lastHoverAt < 60) return;
    this.lastHoverAt = now;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.018);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.028, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.026);
    osc.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.03);
  }

  playTabSlide(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.035);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    osc.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  playScanPulse(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, t);
    osc.frequency.exponentialRampToValueAtTime(990, t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.075, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  playCopyChime(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    [880, 1174.66].forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t + i * 0.045);
      g.gain.setValueAtTime(0.0001, t + i * 0.045);
      g.gain.exponentialRampToValueAtTime(0.055, t + i * 0.045 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.045 + 0.14);
      osc.connect(g);
      g.connect(this.foleyGain!);
      osc.start(t + i * 0.045);
      osc.stop(t + i * 0.045 + 0.16);
    });
  }

  setChannel(channel: 'ambience' | 'foley' | 'alerts' | 'arena', value: number): void {
    const v = Math.max(0, Math.min(1, value));
    this.mixer[channel] = v;
    const node =
      channel === 'ambience'
        ? this.ambienceGain
        : channel === 'foley'
          ? this.foleyGain
          : channel === 'alerts'
            ? this.alertsGain
            : this.arenaGain;
    if (node && this.ctx) {
      node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.06);
    }
  }

  transitionToDistrict(district: CitadelDistrictId): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.ensureAmbience();
    const spec = DISTRICT_AMBIENT_FREQ[district];
    const t = ctx.currentTime;
    this.windFilter?.frequency.setTargetAtTime(spec.freq, t, 0.35);
    this.windFilter?.Q.setTargetAtTime(spec.q, t, 0.35);
    this.droneOsc?.frequency.setTargetAtTime(spec.droneHz, t, 0.45);
    this.playUiClick('soft');
  }

  playUiClick(kind: 'soft' | 'confirm' | 'warn' = 'soft'): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'warn' ? 'triangle' : 'sine';
    const startHz = kind === 'confirm' ? 740 : kind === 'warn' ? 280 : 620;
    const endHz = kind === 'confirm' ? 1046 : kind === 'warn' ? 190 : 480;
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(endHz, t + 0.045);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(kind === 'soft' ? 0.07 : 0.12, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    osc.connect(gain);
    gain.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  playCrystalChime(pitchNorm = 0.5): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const base = 523.25 * Math.pow(2, Math.max(0, Math.min(1, pitchNorm)) * 0.75);
    [1, 1.5, 2.756].forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * ratio, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12 / (idx + 1), t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85 - idx * 0.15);
      osc.connect(g);
      g.connect(this.foleyGain!);
      osc.start(t);
      osc.stop(t + 0.95);
    });
  }

  playNodeOutage(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.alertsGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(82, t + 0.22);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 680;
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.alertsGain);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  playReconstructionChord(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    // Ascending Arctic Major-9th arpeggio
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33];
    notes.forEach((hz, i) => {
      const t = ctx.currentTime + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      osc.connect(g);
      g.connect(this.foleyGain!);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  }

  playLaserTick(heightNorm: number, isWhale = false): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isWhale ? 'triangle' : 'sine';
    const hz = (isWhale ? 180 : 420) + Math.max(0, Math.min(1, heightNorm)) * (isWhale ? 140 : 620);
    osc.frequency.setValueAtTime(hz, t);
    g.gain.setValueAtTime(isWhale ? 0.14 : 0.04, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (isWhale ? 0.14 : 0.04));
    osc.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + (isWhale ? 0.16 : 0.05));
  }

  playWaterDrop(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(460, t);
    osc.frequency.exponentialRampToValueAtTime(1240, t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    osc.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  playElementalCast(stance: YetiStance, heavy = false): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.arenaGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    if (stance === 'Cryo') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1400, t);
      osc.frequency.exponentialRampToValueAtTime(320, t + 0.2);
      filter.type = 'highpass';
      filter.frequency.value = 500;
    } else if (stance === 'Gale') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, t);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.22);
      filter.type = 'bandpass';
      filter.frequency.value = 720;
    } else if (stance === 'Tectonic') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(120, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.34);
      filter.type = 'lowpass';
      filter.frequency.value = 340;
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, t);
      osc.frequency.exponentialRampToValueAtTime(1320, t + 0.28);
      filter.type = 'lowpass';
      filter.frequency.value = 2400;
    }

    g.gain.setValueAtTime(heavy ? 0.24 : 0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (heavy ? 0.36 : 0.24));
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.arenaGain);
    osc.start(t);
    osc.stop(t + 0.4);
  }

  playSquadPing(agent: SquadAgentId): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const hz = SQUAD_AGENT_NOTES[agent] ?? 523.25;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = agent === 'sentinel' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(hz, t);
    osc.frequency.exponentialRampToValueAtTime(hz * 1.12, t + 0.08);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.11, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  playSentinelVetoHorn(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.alertsGain) return;
    const t = ctx.currentTime;
    [146.83, 155.56].forEach((hz) => {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(640, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.alertsGain!);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  playLatticeLockChime(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((hz, i) => {
      const t = ctx.currentTime + i * 0.04;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      osc.connect(g);
      g.connect(this.foleyGain!);
      osc.start(t);
      osc.stop(t + 0.45);
    });
  }

  playTamperAlarm(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.alertsGain) return;
    for (let i = 0; i < 2; i += 1) {
      const t = ctx.currentTime + i * 0.16;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 0 ? 520 : 390, t);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.alertsGain);
      osc.start(t);
      osc.stop(t + 0.14);
    }
  }

  playThawCrack(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    // Sharp ice fracture sweep + crystalline chord
    const t = ctx.currentTime;
    const sweep = ctx.createOscillator();
    const sg = ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(2400, t);
    sweep.frequency.exponentialRampToValueAtTime(260, t + 0.16);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    sg.gain.setValueAtTime(0.09, t);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    sweep.connect(hp);
    hp.connect(sg);
    sg.connect(this.foleyGain);
    sweep.start(t);
    sweep.stop(t + 0.2);
    this.playCrystalChime(0.85);
  }

  playCardSnap(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.055);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
    osc.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  playArchetypeShift(kind: 'water' | 'inferno' | 'glitch' | 'gold' | 'ice' = 'ice'): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    if (kind === 'glitch') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(180, t);
      osc.frequency.setValueAtTime(720, t + 0.04);
      osc.frequency.setValueAtTime(360, t + 0.08);
    } else if (kind === 'inferno') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(440, t + 0.22);
    } else if (kind === 'gold') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(1318.5, t + 0.28);
    } else if (kind === 'water') {
      this.playWaterDrop();
      return;
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, t);
      osc.frequency.exponentialRampToValueAtTime(783.99, t + 0.18);
    }
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = kind === 'glitch' ? 1800 : 1400;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.foleyGain);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  playGrillzTwinkle(): void {
    if (this.mixer.masterMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.foleyGain) return;
    [1318.5, 1760.0, 2093.0].forEach((hz, i) => {
      const t = ctx.currentTime + i * 0.045;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(g);
      g.connect(this.foleyGain!);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  dispose(): void {
    try {
      this.droneOsc?.stop();
    } catch {
      // ignore
    }
    this.startedAmbience = false;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const acousticDirector = new AcousticDirector();
