import { VehicleSpecs } from './types';

export type EngineProfileId =
  | 'inline3'
  | 'inline4'
  | 'i6_boxer6'
  | 'v8'
  | 'v10'
  | 'w16'
  | 'bike_single'
  | 'bike_i4';

export interface EngineRecipe {
  id: EngineProfileId;
  baseHz: number;
  rangeHz: number;
  ratios: [number, number, number];
  waveforms: [OscillatorType, OscillatorType, OscillatorType];
  gains: [number, number, number];
  formantHz: number;
  formantQ: number;
  drive: number; // waveshaper harmonic grit
  idleLfoHz: number;
}

export function getEngineRecipe(spec: VehicleSpecs): EngineRecipe {
  if (spec.category === 'motorcycle') {
    if (spec.cylinders >= 4) {
      return {
        id: 'bike_i4',
        baseHz: 112,
        rangeHz: 295,
        ratios: [1.0, 2.0, 3.01],
        waveforms: ['sawtooth', 'triangle', 'sawtooth'],
        gains: [0.46, 0.28, 0.22],
        formantHz: 1150,
        formantQ: 2.0,
        drive: 16,
        idleLfoHz: 18,
      };
    }
    return {
      id: 'bike_single',
      baseHz: 54,
      rangeHz: 138,
      ratios: [1.0, 1.5, 2.02],
      waveforms: ['sawtooth', 'square', 'triangle'],
      gains: [0.48, 0.2, 0.26],
      formantHz: 620,
      formantQ: 1.4,
      drive: 22,
      idleLfoHz: 9,
    };
  }

  if (spec.cylinders >= 16) {
    return {
      id: 'w16',
      baseHz: 72,
      rangeHz: 235,
      ratios: [1.0, 1.5, 2.005],
      waveforms: ['sawtooth', 'sawtooth', 'triangle'],
      gains: [0.44, 0.3, 0.24],
      formantHz: 920,
      formantQ: 1.8,
      drive: 14,
      idleLfoHz: 22,
    };
  }
  if (spec.cylinders >= 10) {
    return {
      id: 'v10',
      baseHz: 80,
      rangeHz: 265,
      ratios: [1.0, 1.25, 2.5],
      waveforms: ['sawtooth', 'sawtooth', 'triangle'],
      gains: [0.45, 0.28, 0.26],
      formantHz: 1080,
      formantQ: 2.1,
      drive: 18,
      idleLfoHz: 16,
    };
  }
  if (spec.cylinders >= 8) {
    return {
      id: 'v8',
      baseHz: 46,
      rangeHz: 158,
      ratios: [1.0, 1.333, 2.0],
      waveforms: ['sawtooth', 'square', 'triangle'],
      gains: [0.5, 0.24, 0.26],
      formantHz: 540,
      formantQ: 1.6,
      drive: 24,
      idleLfoHz: 11,
    };
  }
  if (spec.cylinders >= 6) {
    return {
      id: 'i6_boxer6',
      baseHz: 60,
      rangeHz: 198,
      ratios: [1.0, 1.5, 3.0],
      waveforms: ['sawtooth', 'triangle', 'sawtooth'],
      gains: [0.44, 0.32, 0.18],
      formantHz: 820,
      formantQ: 1.7,
      drive: 15,
      idleLfoHz: 13,
    };
  }
  if (spec.cylinders === 3) {
    return {
      id: 'inline3',
      baseHz: 42,
      rangeHz: 122,
      ratios: [1.0, 1.5, 2.02],
      waveforms: ['triangle', 'sawtooth', 'sine'],
      gains: [0.48, 0.28, 0.2],
      formantHz: 480,
      formantQ: 1.3,
      drive: 11,
      idleLfoHz: 8.5,
    };
  }
  return {
    id: 'inline4',
    baseHz: 50,
    rangeHz: 154,
    ratios: [1.0, 2.0, 2.99],
    waveforms: ['sawtooth', 'triangle', 'sine'],
    gains: [0.42, 0.3, 0.22],
    formantHz: 640,
    formantQ: 1.4,
    drive: 12,
    idleLfoHz: 10.5,
  };
}

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const k = Math.max(1, amount);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  // Multi-harmonic engine voices
  private engOscs: OscillatorNode[] = [];
  private engOscGains: GainNode[] = [];
  private engShaper: WaveShaperNode | null = null;
  private engLowpass: BiquadFilterNode | null = null;
  private engFormant: BiquadFilterNode | null = null;
  private engGain: GainNode | null = null;
  private idleLfo: OscillatorNode | null = null;
  private idleLfoGain: GainNode | null = null;
  private currentRecipeId: EngineProfileId | null = null;
  private shiftDipUntil = 0;

  // Tire skid / drift screech
  private skidSource: AudioBufferSourceNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;

  // Continuous tire-to-road rolling contact noise
  private roadSource: AudioBufferSourceNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;
  private roadGain: GainNode | null = null;

  // Brake friction hiss / squeal
  private brakeSource: AudioBufferSourceNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;

  // Speed-scaled wind rush
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Sustained Nitro turbine / afterburner roar
  private nitroSource: AudioBufferSourceNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;

  // Background synth bass
  private musicTimer: number | null = null;
  private musicGain: GainNode | null = null;
  private musicStep = 0;

  private masterVolume = 1.0;
  private sfxEnabled = true;
  private sfxVolume = 0.7;
  private musicEnabled = true;
  private musicVolume = 0.35;
  private isPlaying = false;
  private initialized = false;
  private lastBumpTime = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.82 * this.masterVolume;
      this.masterGain.connect(this.ctx.destination);

      // Shared white-ish noise buffer (2s seamless loop)
      const bufferSize = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const out = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) out[i] = Math.random() * 2 - 1;

      // Engine harmonic stack: 3 oscillators -> waveshaper -> formant bandpass + lowpass -> gain
      this.engShaper = this.ctx.createWaveShaper();
      this.engShaper.curve = makeDistortionCurve(14);
      this.engFormant = this.ctx.createBiquadFilter();
      this.engFormant.type = 'peaking';
      this.engFormant.frequency.value = 640;
      this.engFormant.Q.value = 1.5;
      this.engFormant.gain.value = 6;
      this.engLowpass = this.ctx.createBiquadFilter();
      this.engLowpass.type = 'lowpass';
      this.engLowpass.frequency.value = 480;
      this.engGain = this.ctx.createGain();
      this.engGain.gain.value = 0.0;

      this.engOscs = [];
      this.engOscGains = [];
      for (let i = 0; i < 3; i++) {
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = i === 2 ? 'triangle' : 'sawtooth';
        og.gain.value = i === 0 ? 0.45 : i === 1 ? 0.28 : 0.2;
        osc.connect(og);
        og.connect(this.engShaper);
        osc.start();
        this.engOscs.push(osc);
        this.engOscGains.push(og);
      }

      // Subtle idle lope LFO modulating engine amplitude
      this.idleLfo = this.ctx.createOscillator();
      this.idleLfo.type = 'sine';
      this.idleLfo.frequency.value = 10;
      this.idleLfoGain = this.ctx.createGain();
      this.idleLfoGain.gain.value = 0.008;
      this.idleLfo.connect(this.idleLfoGain);
      this.idleLfoGain.connect(this.engGain.gain);
      this.idleLfo.start();

      this.engShaper.connect(this.engFormant);
      this.engFormant.connect(this.engLowpass);
      this.engLowpass.connect(this.engGain);
      this.engGain.connect(this.masterGain);

      // Tire skid / drift screech
      this.skidSource = this.ctx.createBufferSource();
      this.skidSource.buffer = this.noiseBuf;
      this.skidSource.loop = true;
      this.skidFilter = this.ctx.createBiquadFilter();
      this.skidFilter.type = 'bandpass';
      this.skidFilter.frequency.value = 1320;
      this.skidFilter.Q.value = 3.2;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0.0;
      this.skidSource.connect(this.skidFilter);
      this.skidFilter.connect(this.skidGain);
      this.skidGain.connect(this.masterGain);
      this.skidSource.start();

      // Continuous tire-to-road rolling contact rumble
      this.roadSource = this.ctx.createBufferSource();
      this.roadSource.buffer = this.noiseBuf;
      this.roadSource.loop = true;
      this.roadFilter = this.ctx.createBiquadFilter();
      this.roadFilter.type = 'bandpass';
      this.roadFilter.frequency.value = 260;
      this.roadFilter.Q.value = 0.85;
      this.roadGain = this.ctx.createGain();
      this.roadGain.gain.value = 0.0;
      this.roadSource.connect(this.roadFilter);
      this.roadFilter.connect(this.roadGain);
      this.roadGain.connect(this.masterGain);
      this.roadSource.start();

      // Brake friction hiss / squeal
      this.brakeSource = this.ctx.createBufferSource();
      this.brakeSource.buffer = this.noiseBuf;
      this.brakeSource.loop = true;
      this.brakeFilter = this.ctx.createBiquadFilter();
      this.brakeFilter.type = 'bandpass';
      this.brakeFilter.frequency.value = 2150;
      this.brakeFilter.Q.value = 4.5;
      this.brakeGain = this.ctx.createGain();
      this.brakeGain.gain.value = 0.0;
      this.brakeSource.connect(this.brakeFilter);
      this.brakeFilter.connect(this.brakeGain);
      this.brakeGain.connect(this.masterGain);
      this.brakeSource.start();

      // Speed-scaled wind rush
      this.windSource = this.ctx.createBufferSource();
      this.windSource.buffer = this.noiseBuf;
      this.windSource.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'lowpass';
      this.windFilter.frequency.value = 520;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.0;
      this.windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      this.windSource.start();

      // Sustained Nitro turbine / afterburner rush
      this.nitroSource = this.ctx.createBufferSource();
      this.nitroSource.buffer = this.noiseBuf;
      this.nitroSource.loop = true;
      this.nitroFilter = this.ctx.createBiquadFilter();
      this.nitroFilter.type = 'bandpass';
      this.nitroFilter.frequency.value = 920;
      this.nitroFilter.Q.value = 1.6;
      this.nitroGain = this.ctx.createGain();
      this.nitroGain.gain.value = 0.0;
      this.nitroSource.connect(this.nitroFilter);
      this.nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      this.nitroSource.start();

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? this.musicVolume * 0.22 : 0;
      this.musicGain.connect(this.masterGain);

      this.initialized = true;
      this.startMusicLoop();
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  private silenceContinuous(tc = 0.06): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.engGain?.gain.setTargetAtTime(0, now, tc);
    this.skidGain?.gain.setTargetAtTime(0, now, tc);
    this.roadGain?.gain.setTargetAtTime(0, now, tc);
    this.brakeGain?.gain.setTargetAtTime(0, now, tc);
    this.windGain?.gain.setTargetAtTime(0, now, tc);
    this.nitroGain?.gain.setTargetAtTime(0, now, tc);
  }

  public configure(
    sfxEnabled: boolean,
    sfxVolume: number,
    musicEnabled: boolean,
    musicVolume: number,
    masterVolume = 1.0
  ): void {
    this.sfxEnabled = sfxEnabled;
    this.sfxVolume = sfxVolume;
    this.musicEnabled = musicEnabled;
    this.musicVolume = musicVolume;
    this.masterVolume = Math.max(0, Math.min(1.25, masterVolume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.82 * this.masterVolume, this.ctx.currentTime, 0.08);
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(musicEnabled ? musicVolume * 0.2 : 0, this.ctx.currentTime, 0.1);
    }
    if (!sfxEnabled || !this.isPlaying) this.silenceContinuous(0.05);
  }

  public setDrivingActive(active: boolean): void {
    this.isPlaying = active;
    if (!active) this.silenceContinuous(0.08);
  }

  public updateDriving(
    spec: VehicleSpecs,
    rpmRatio: number,
    throttle: number,
    slip: number,
    speedKmh: number,
    surface: 'dirt' | 'snow' | 'asphalt',
    braking = false,
    nitroBlend = 0
  ): void {
    if (!this.initialized || !this.ctx || !this.sfxEnabled || !this.isPlaying) return;
    const now = this.ctx.currentTime;
    const recipe = getEngineRecipe(spec);
    const nBoost = Math.max(0, Math.min(1, nitroBlend));

    // Apply per-engine-family harmonic character whenever vehicle changes
    if (this.currentRecipeId !== recipe.id) {
      this.currentRecipeId = recipe.id;
      for (let i = 0; i < 3; i++) {
        this.engOscs[i].type = recipe.waveforms[i];
        this.engOscGains[i].gain.setTargetAtTime(recipe.gains[i], now, 0.05);
      }
      if (this.engShaper) this.engShaper.curve = makeDistortionCurve(recipe.drive);
      if (this.engFormant) {
        this.engFormant.frequency.setTargetAtTime(recipe.formantHz, now, 0.08);
        this.engFormant.Q.setTargetAtTime(recipe.formantQ, now, 0.08);
      }
      this.idleLfo?.frequency.setTargetAtTime(recipe.idleLfoHz, now, 0.06);
    }

    const pitch = recipe.baseHz + (rpmRatio + nBoost * 0.24) * recipe.rangeHz;
    for (let i = 0; i < 3; i++) {
      this.engOscs[i]?.frequency.setTargetAtTime(pitch * recipe.ratios[i], now, 0.032);
    }

    // Load-dependent exhaust timbre (wide open under throttle & nitro!)
    const lpCutoff = 260 + rpmRatio * 1120 + throttle * 640 + nBoost * 980;
    this.engLowpass?.frequency.setTargetAtTime(lpCutoff, now, 0.045);
    this.engFormant?.frequency.setTargetAtTime(recipe.formantHz * (0.78 + rpmRatio * 0.65 + nBoost * 0.22), now, 0.06);

    const shiftDip = now < this.shiftDipUntil ? 0.35 : 1.0;
    const eVol = (0.048 + throttle * 0.065 + rpmRatio * 0.042 + nBoost * 0.045) * shiftDip * this.sfxVolume;
    this.engGain?.gain.setTargetAtTime(eVol, now, 0.04);
    this.idleLfoGain?.gain.setTargetAtTime((1 - Math.min(1, rpmRatio * 1.6)) * 0.014 * this.sfxVolume, now, 0.05);

    // Continuous tire-to-road rolling noise (distinct pitch per surface!)
    if (this.roadFilter && this.roadGain) {
      const spdNorm = Math.min(1, speedKmh / 160);
      const rFreq = surface === 'asphalt' ? 220 + spdNorm * 240 : surface === 'dirt' ? 380 + spdNorm * 320 : 180 + spdNorm * 160;
      const rScale = surface === 'dirt' ? 0.072 : surface === 'snow' ? 0.048 : 0.038;
      this.roadFilter.frequency.setTargetAtTime(rFreq, now, 0.06);
      this.roadGain.gain.setTargetAtTime(spdNorm * rScale * this.sfxVolume, now, 0.06);
    }

    // Tire skid / drift screech (higher Q squeal on asphalt, crunchy grit on dirt/snow)
    if (this.skidFilter && this.skidGain) {
      const freq = surface === 'asphalt' ? 1480 + Math.min(400, speedKmh * 2.1) : surface === 'dirt' ? 680 : 920;
      const q = surface === 'asphalt' ? 4.2 : 1.3;
      this.skidFilter.frequency.setTargetAtTime(freq, now, 0.05);
      this.skidFilter.Q.setTargetAtTime(q, now, 0.05);
      const sVol = Math.min(0.16, Math.max(0, slip - 0.12) * 0.14 * this.sfxVolume);
      this.skidGain.gain.setTargetAtTime(sVol, now, 0.04);
    }

    // Brake friction hiss / faint pad squeal when decelerating above 20 km/h
    if (this.brakeGain && this.brakeFilter) {
      const activeBrake = braking && speedKmh > 20 ? Math.min(1, (speedKmh - 20) / 110) : 0;
      this.brakeFilter.frequency.setTargetAtTime(1950 + activeBrake * 700, now, 0.05);
      this.brakeGain.gain.setTargetAtTime(activeBrake * 0.042 * this.sfxVolume, now, 0.04);
    }

    // Wind rush rising smoothly with velocity above 55 km/h
    if (this.windGain && this.windFilter) {
      const wRatio = Math.max(0, Math.min(1, (speedKmh - 55) / 260));
      this.windFilter.frequency.setTargetAtTime(420 + wRatio * 980 + nBoost * 520, now, 0.08);
      this.windGain.gain.setTargetAtTime((wRatio * 0.085 + nBoost * 0.065) * this.sfxVolume, now, 0.08);
    }

    // Sustained Nitro turbine / afterburner roar
    if (this.nitroGain && this.nitroFilter) {
      this.nitroFilter.frequency.setTargetAtTime(760 + nBoost * 980 + Math.min(480, speedKmh * 1.4), now, 0.05);
      this.nitroFilter.Q.setTargetAtTime(1.4 + nBoost * 0.9, now, 0.05);
      this.nitroGain.gain.setTargetAtTime(nBoost * 0.125 * this.sfxVolume, now, 0.05);
    }
  }

  public playGearShift(upshift: boolean, aggressive = false): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuf || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    this.shiftDipUntil = now + (upshift ? 0.085 : 0.055);

    // Subtle mechanical shift thump
    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(upshift ? 115 : 150, now);
    thud.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    tg.gain.setValueAtTime((aggressive ? 0.14 : 0.08) * this.sfxVolume, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.11);

    // Sporty exhaust pop / burble on upshift or aggressive downshift
    if (aggressive || !upshift) {
      const pop = this.ctx.createBufferSource();
      pop.buffer = this.noiseBuf;
      const pf = this.ctx.createBiquadFilter();
      pf.type = 'bandpass';
      pf.frequency.setValueAtTime(upshift ? 360 : 480, now + 0.03);
      pf.Q.value = 1.6;
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.001, now);
      pg.gain.setValueAtTime(0.11 * this.sfxVolume, now + 0.035);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      pop.connect(pf);
      pf.connect(pg);
      pg.connect(this.masterGain);
      pop.start(now);
      pop.stop(now + 0.16);
    }
  }

  public playBump(strength: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBumpTime < 0.14) return;
    this.lastBumpTime = now;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(88, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.09);
    g.gain.setValueAtTime(Math.min(0.14, 0.04 + strength * 0.09) * this.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playImpact(strength: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.15, Math.min(1, strength));

    // Layer 1: heavy low body thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.22);
    g.gain.setValueAtTime((0.14 + s * 0.22) * this.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);

    // Layer 2: metallic / chassis crunch noise burst
    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.setValueAtTime(750 + s * 600, now);
      nf.Q.value = 1.1;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime((0.1 + s * 0.18) * this.sfxVolume, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      n.connect(nf);
      nf.connect(ng);
      ng.connect(this.masterGain);
      n.start(now);
      n.stop(now + 0.22);
    }
  }

  public playCountdownBeep(isGo: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    g.gain.setValueAtTime(0.14 * this.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.38 : 0.18));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.4 : 0.2));
  }

  public playUiClick(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.05);
    g.gain.setValueAtTime(0.06 * this.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playNitroBoost(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuf || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    // Rising turbine whoosh
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(340, now);
    f.frequency.exponentialRampToValueAtTime(1650, now + 0.34);
    f.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18 * this.sfxVolume, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    n.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    n.start(now);
    n.stop(now + 0.45);

    // Subtle harmonic ignition chime
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.22);
    og.gain.setValueAtTime(0.06 * this.sfxVolume, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playPickup(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    g.gain.setValueAtTime(0.11 * this.sfxVolume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playPurchase(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.sfxEnabled) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = this.ctx.currentTime + i * 0.065;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n, t);
      g.gain.setValueAtTime(0.1 * this.sfxVolume, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    const bassNotes = [55, 55, 65.41, 49, 55, 55, 73.42, 65.41];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || !this.musicEnabled || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const note = bassNotes[this.musicStep % bassNotes.length];
      this.musicStep++;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(note, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(this.isPlaying ? 360 : 210, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.38);
    }, 390);
  }

  public dispose(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try {
      for (const osc of this.engOscs) osc.stop();
      this.idleLfo?.stop();
      this.skidSource?.stop();
      this.roadSource?.stop();
      this.brakeSource?.stop();
      this.windSource?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.initialized = false;
  }
}
