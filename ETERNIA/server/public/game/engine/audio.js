/**
 * ETERNIA · game/engine/audio.js
 *
 * Komplett synthetischer Klang: Es gibt keine Audiodateien. Alles wird aus
 * Oszillatoren und Rauschen erzeugt (WebAudio). Das klingt einfacher als
 * echte Samples, ist aber lizenzfrei, klein und für Handys schnell geladen.
 *
 * Klangschichten:
 *   ambience  – Wind, Regen, Wasser, Feuer (dauerhaft, Lautstärke je Zone)
 *   music     – generative Akkordflächen, die zur Tageszeit wechseln
 *   sfx       – kurze Ereignisse (Treffer, Zauber, UI-Klick, Levelaufstieg)
 */
import { clamp, lerp, TAU } from './math.js';

/** Notenname → Frequenz (gleichstufige Stimmung, A4 = 440 Hz). */
const NOTE_BASE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
export function noteFreq(name, octave = 4) {
  const semis = NOTE_BASE[name];
  if (semis === undefined) return 440;
  const midi = (octave + 1) * 12 + semis;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Tongeschlechter für die generative Musik. */
export const MODES = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10]
};

export const ZONE_MUSIC = {
  town: { root: 'D', octave: 4, mode: 'ionian', tempo: 72, layers: ['pad', 'harp', 'bell'], mood: 0.7 },
  forest: { root: 'A', octave: 3, mode: 'dorian', tempo: 64, layers: ['pad', 'flute'], mood: 0.5 },
  plains: { root: 'G', octave: 4, mode: 'mixolydian', tempo: 80, layers: ['pad', 'harp'], mood: 0.6 },
  swamp: { root: 'F', octave: 3, mode: 'phrygian', tempo: 54, layers: ['pad', 'drone'], mood: 0.35 },
  mountain: { root: 'E', octave: 3, mode: 'aeolian', tempo: 58, layers: ['pad', 'bell'], mood: 0.4 },
  desert: { root: 'C', octave: 4, mode: 'phrygian', tempo: 66, layers: ['pad', 'flute'], mood: 0.45 },
  dungeon: { root: 'D', octave: 2, mode: 'locrian', tempo: 48, layers: ['drone', 'bell'], mood: 0.2 },
  boss: { root: 'C', octave: 2, mode: 'phrygian', tempo: 132, layers: ['drone', 'drum', 'brass'], mood: 0.1 },
  raid: { root: 'F', octave: 2, mode: 'locrian', tempo: 144, layers: ['drone', 'drum', 'brass', 'choir'], mood: 0.05 },
  night: { root: 'A', octave: 3, mode: 'aeolian', tempo: 56, layers: ['pad', 'bell'], mood: 0.3 }
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.ambBus = null;
    this.started = false;
    this.enabled = true;
    this.volumes = { master: 0.8, music: 0.35, sfx: 0.7, ambience: 0.45 };
    this.currentTrack = null;
    this.musicTimer = null;
    this.ambienceNodes = [];
    this.ambienceKind = null;
    this.duckUntil = 0;
    this.recentSfx = new Map(); // Drosselung: gleiche Sounds nicht stapeln
  }

  /* ---------------------------------------------------------
     Start (muss aus einer Nutzergeste heraus kommen)
     --------------------------------------------------------- */

  async start() {
    if (this.started) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      this.enabled = false;
      return false;
    }
    this.ctx = new AC({ latencyHint: 'interactive' });
    if (this.ctx.state === 'suspended') await this.ctx.resume();

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 22;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;

    this.master = this.ctx.createGain();
    this.master.gain.value = this.volumes.master;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.volumes.music;
    this.musicBus.connect(this.master);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.volumes.sfx;
    this.sfxBus.connect(this.master);

    this.ambBus = this.ctx.createGain();
    this.ambBus.gain.value = this.volumes.ambience;
    this.ambBus.connect(this.master);

    // Hall für Musik und Zauber (kleiner Federhall aus Rauschen)
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.6, 2.2);
    this.reverbGain = this.ctx.createGain();
    this.reverbGain.gain.value = 0.35;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.master);

    this.started = true;
    return true;
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  _impulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  setVolume(kind, value) {
    this.volumes[kind] = clamp(value, 0, 1);
    if (!this.started) return;
    const bus = kind === 'music' ? this.musicBus : kind === 'sfx' ? this.sfxBus : kind === 'ambience' ? this.ambBus : this.master;
    bus.gain.setTargetAtTime(this.volumes[kind], this.now, 0.15);
  }

  /* ---------------------------------------------------------
     Grundbausteine
     --------------------------------------------------------- */

  _env(gainNode, attack, decay, peak = 1, sustain = 0, hold = 0, release = 0.1) {
    const t = this.now;
    const g = gainNode.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(0.0001, peak), t + attack);
    if (hold > 0) g.setValueAtTime(Math.max(0.0001, peak * (sustain || 1)), t + attack + hold);
    g.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay + release);
    return t + attack + hold + decay + release;
  }

  _tone({ freq = 440, type = 'sine', dur = 0.3, peak = 0.4, attack = 0.005, bus = 'sfx', detune = 0, glide = null, pan = 0, reverb = 0 }) {
    if (!this.enabled || !this.started) return;
    const t = this.now;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.detune.value = detune;
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, glide), t + dur);

    const gain = this.ctx.createGain();
    const target = bus === 'music' ? this.musicBus : bus === 'amb' ? this.ambBus : this.sfxBus;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1);

    osc.connect(gain);
    gain.connect(panner);
    panner.connect(target);
    if (reverb > 0) {
      const send = this.ctx.createGain();
      send.gain.value = reverb;
      panner.connect(send);
      send.connect(this.reverb);
    }

    this._env(gain, attack, dur, peak);
    osc.start(t);
    osc.stop(t + attack + dur + 0.3);
    return osc;
  }

  _noise({ dur = 0.5, peak = 0.25, filter = 1200, q = 1, type = 'lowpass', bus = 'sfx', pan = 0, reverb = 0 }) {
    if (!this.enabled || !this.started) return;
    const t = this.now;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const bq = this.ctx.createBiquadFilter();
    bq.type = type;
    bq.frequency.value = filter;
    bq.Q.value = q;

    const gain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1);

    src.connect(bq);
    bq.connect(gain);
    gain.connect(panner);
    panner.connect(bus === 'music' ? this.musicBus : bus === 'amb' ? this.ambBus : this.sfxBus);
    if (reverb > 0) {
      const send = this.ctx.createGain();
      send.gain.value = reverb;
      panner.connect(send);
      send.connect(this.reverb);
    }
    this._env(gain, 0.006, dur, peak);
    src.start(t);
    src.stop(t + dur + 0.1);
  }

  /* ---------------------------------------------------------
     Soundeffekte
     --------------------------------------------------------- */

  sfx(name, options = {}) {
    if (!this.enabled || !this.started) return;
    // Drosselung: gleicher Sound max. alle 60 ms
    const now = performance.now();
    const last = this.recentSfx.get(name) || 0;
    if (now - last < 55) return;
    this.recentSfx.set(name, now);
    if (this.recentSfx.size > 200) this.recentSfx.clear();

    switch (name) {
      case 'hit':
        this._noise({ dur: 0.12, peak: 0.32, filter: 2600, type: 'bandpass', q: 0.8 });
        this._tone({ freq: 160, type: 'triangle', dur: 0.1, peak: 0.22, glide: 70 });
        break;
      case 'crit':
        this._noise({ dur: 0.18, peak: 0.42, filter: 3200, type: 'bandpass', q: 1.2 });
        this._tone({ freq: 420, type: 'square', dur: 0.16, peak: 0.18, glide: 180 });
        this._tone({ freq: 880, type: 'triangle', dur: 0.22, peak: 0.12, glide: 440 });
        break;
      case 'miss':
        this._noise({ dur: 0.14, peak: 0.14, filter: 900, type: 'highpass' });
        break;
      case 'swing':
        this._noise({ dur: 0.16, peak: 0.2, filter: 1800, type: 'bandpass', q: 2.2 });
        break;
      case 'block':
        this._tone({ freq: 260, type: 'square', dur: 0.09, peak: 0.2, glide: 150 });
        this._noise({ dur: 0.1, peak: 0.2, filter: 5200, type: 'highpass' });
        break;
      case 'heal':
        [0, 0.09, 0.18].forEach((d, i) => setTimeout(() => this._tone({
          freq: noteFreq('E', 5 + i * 0.4), type: 'sine', dur: 0.3, peak: 0.16, reverb: 0.5
        }), d * 1000));
        break;
      case 'fire':
        this._noise({ dur: 0.7, peak: 0.3, filter: 700, type: 'lowpass' });
        this._tone({ freq: 120, type: 'sawtooth', dur: 0.6, peak: 0.12, glide: 60 });
        break;
      case 'ice':
        this._tone({ freq: 1600, type: 'sine', dur: 0.4, peak: 0.14, glide: 2400, reverb: 0.4 });
        this._noise({ dur: 0.5, peak: 0.14, filter: 6000, type: 'highpass' });
        break;
      case 'lightning':
        this._noise({ dur: 0.06, peak: 0.5, filter: 8000, type: 'highpass' });
        setTimeout(() => this._noise({ dur: 1.1, peak: 0.26, filter: 420 }), 40);
        break;
      case 'arrow':
        this._noise({ dur: 0.1, peak: 0.16, filter: 2400, type: 'highpass' });
        break;
      case 'death':
        this._tone({ freq: 220, type: 'sawtooth', dur: 0.9, peak: 0.22, glide: 60, reverb: 0.4 });
        break;
      case 'levelup':
        [440, 554, 659, 880].forEach((f, i) => setTimeout(() => this._tone({
          freq: f, type: 'triangle', dur: 0.5, peak: 0.24, reverb: 0.6
        }), i * 110));
        break;
      case 'loot':
        this._tone({ freq: 1320, type: 'sine', dur: 0.18, peak: 0.2 });
        setTimeout(() => this._tone({ freq: 1760, type: 'sine', dur: 0.28, peak: 0.18, reverb: 0.4 }), 90);
        break;
      case 'coin':
        this._tone({ freq: 1900, type: 'square', dur: 0.06, peak: 0.1 });
        this._tone({ freq: 2400, type: 'square', dur: 0.08, peak: 0.07 });
        break;
      case 'click':
        this._tone({ freq: 880, type: 'square', dur: 0.04, peak: 0.09 });
        break;
      case 'open':
        this._tone({ freq: 520, type: 'triangle', dur: 0.12, peak: 0.12, glide: 780 });
        break;
      case 'close':
        this._tone({ freq: 620, type: 'triangle', dur: 0.1, peak: 0.1, glide: 380 });
        break;
      case 'error':
        this._tone({ freq: 200, type: 'square', dur: 0.14, peak: 0.14, glide: 140 });
        break;
      case 'quest':
        [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this._tone({
          freq: f, type: 'triangle', dur: 0.4, peak: 0.2, reverb: 0.55
        }), i * 140));
        break;
      case 'portal':
        this._tone({ freq: 90, type: 'sine', dur: 1.6, peak: 0.2, glide: 320, reverb: 0.8 });
        this._noise({ dur: 1.4, peak: 0.12, filter: 1200, type: 'bandpass', q: 4, reverb: 0.6 });
        break;
      case 'step':
        this._noise({ dur: 0.09, peak: 0.06, filter: 320 + Math.random() * 200, type: 'lowpass' });
        break;
      default:
        this._tone({ freq: 660, type: 'sine', dur: 0.1, peak: 0.1 });
    }
  }

  /* ---------------------------------------------------------
     Umgebung
     --------------------------------------------------------- */

  /** Schaltet die Dauerklänge um (wind/rain/water/fire/crowd/forest). */
  setAmbience(kind, intensity = 1) {
    if (!this.started) return;
    if (this.ambienceKind === kind) {
      if (this.ambienceGain) this.ambienceGain.gain.setTargetAtTime(intensity * this._ambLevel(kind), this.now, 0.5);
      return;
    }
    this.stopAmbience();
    this.ambienceKind = kind;
    if (!kind) return;

    const src = this.ctx.createBufferSource();
    const len = this.ctx.sampleRate * 4;
    const buffer = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buffer.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02; // braunes Rauschen, weicher
        d[i] = last * 3.2;
      }
    }
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    const filterSettings = {
      wind: { type: 'lowpass', freq: 420, q: 0.8 },
      rain: { type: 'highpass', freq: 1400, q: 0.4 },
      water: { type: 'bandpass', freq: 720, q: 1.1 },
      fire: { type: 'bandpass', freq: 320, q: 0.6 },
      crowd: { type: 'bandpass', freq: 520, q: 0.4 },
      forest: { type: 'bandpass', freq: 900, q: 0.7 },
      cave: { type: 'lowpass', freq: 220, q: 1.5 }
    }[kind] || { type: 'lowpass', freq: 500, q: 1 };
    filter.type = filterSettings.type;
    filter.frequency.value = filterSettings.freq;
    filter.Q.value = filterSettings.q;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    this.ambienceGain = gain;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambBus);
    src.start();

    this.ambienceNodes = [src, filter, gain];
    gain.gain.setTargetAtTime(intensity * this._ambLevel(kind), this.now, 1.2);

    // Feuer bekommt Knackser
    if (kind === 'fire') {
      this.fireCrackle = setInterval(() => {
        if (!this.enabled || !this.started) return;
        this._noise({ dur: 0.05 + Math.random() * 0.08, peak: 0.06 + Math.random() * 0.08, filter: 1200 + Math.random() * 2400, type: 'bandpass', q: 3, bus: 'amb' });
      }, 380);
    }
  }

  _ambLevel(kind) {
    return ({ wind: 0.3, rain: 0.42, water: 0.3, fire: 0.26, crowd: 0.16, forest: 0.2, cave: 0.28 })[kind] || 0.24;
  }

  stopAmbience() {
    if (this.fireCrackle) {
      clearInterval(this.fireCrackle);
      this.fireCrackle = null;
    }
    for (const node of this.ambienceNodes) {
      try { node.stop && node.stop(); } catch { }
      try { node.disconnect && node.disconnect(); } catch { }
    }
    this.ambienceNodes = [];
    this.ambienceKind = null;
    this.ambienceGain = null;
  }

  /* ---------------------------------------------------------
     Generative Musik
     --------------------------------------------------------- */

  /**
   * Startet eine Musikschicht für eine Zone. Die Melodie entsteht aus
   * Zufallstönen der passenden Tonleiter über gehaltenen Akkordflächen.
   */
  playMusic(zoneKey) {
    if (!this.started) return;
    const def = ZONE_MUSIC[zoneKey] || ZONE_MUSIC.plains;
    if (this.currentTrack === zoneKey) return;
    this.stopMusic();
    this.currentTrack = zoneKey;
    this.trackDef = def;
    this.beat = 0;
    this.scale = MODES[def.mode] || MODES.ionian;
    this.rootSemis = NOTE_BASE[def.root] ?? 0;

    const beatMs = 60000 / def.tempo;
    const scheduleNext = () => {
      if (!this.started || this.currentTrack !== zoneKey) return;
      this._musicBeat(def);
      this.beat++;
      this.musicTimer = setTimeout(scheduleNext, beatMs);
    };
    scheduleNext();
  }

  stopMusic() {
    if (this.musicTimer) clearTimeout(this.musicTimer);
    this.musicTimer = null;
    this.currentTrack = null;
  }

  _freq(degree, octaveOffset = 0) {
    const oct = this.trackDef.octave + octaveOffset + Math.floor(degree / 7);
    const semis = this.scale[((degree % 7) + 7) % 7];
    const midi = (oct + 1) * 12 + this.rootSemis + semis;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  _musicBeat(def) {
    const b = this.beat;
    const bar = Math.floor(b / 4);
    // Akkordfläche alle 4 Schläge
    if (b % 4 === 0) {
      const progression = [0, 4, 5, 3, 1, 5, 4, 0];
      const deg = progression[bar % progression.length];
      if (def.layers.includes('pad')) {
        [0, 2, 4].forEach((offset, i) => {
          this._tone({
            freq: this._freq(deg + offset),
            type: 'sine', dur: 3.2, peak: 0.05, attack: 0.9, bus: 'music', reverb: 0.7, pan: (i - 1) * 0.4
          });
        });
      }
      if (def.layers.includes('drone')) {
        this._tone({ freq: this._freq(deg, -1), type: 'sawtooth', dur: 3.6, peak: 0.035, attack: 0.7, bus: 'music', pan: 0 });
      }
      if (def.layers.includes('choir')) {
        [0, 4].forEach(o => this._tone({
          freq: this._freq(deg + o, 1), type: 'triangle', dur: 3.0, peak: 0.03, attack: 1.2, bus: 'music', reverb: 0.9
        }));
      }
    }

    // Melodie
    if (def.layers.includes('harp') && (b % 2 === 0)) {
      const deg = Math.floor(Math.random() * 7) + 7;
      this._tone({ freq: this._freq(deg), type: 'triangle', dur: 0.5, peak: 0.09, bus: 'music', reverb: 0.5, pan: (Math.random() - 0.5) * 0.6 });
    }
    if (def.layers.includes('bell') && Math.random() < 0.4) {
      const deg = 4 + Math.floor(Math.random() * 7);
      this._tone({ freq: this._freq(deg, 1), type: 'sine', dur: 1.4, peak: 0.06, bus: 'music', reverb: 0.9, pan: (Math.random() - 0.5) * 0.8 });
    }
    if (def.layers.includes('flute') && Math.random() < 0.5) {
      const deg = 5 + Math.floor(Math.random() * 5);
      this._tone({ freq: this._freq(deg), type: 'sine', dur: 0.9, peak: 0.055, attack: 0.06, bus: 'music', reverb: 0.6 });
    }
    if (def.layers.includes('brass') && b % 4 === 2) {
      [0, 3].forEach(o => this._tone({ freq: this._freq(o, -1), type: 'sawtooth', dur: 0.6, peak: 0.05, bus: 'music' }));
    }
    if (def.layers.includes('drum')) {
      if (b % 4 === 0) this._tone({ freq: 70, type: 'sine', dur: 0.22, peak: 0.18, glide: 40, bus: 'music' });
      if (b % 4 === 2) this._noise({ dur: 0.1, peak: 0.09, filter: 3200, type: 'highpass', bus: 'music' });
      if (b % 8 === 7) this._noise({ dur: 0.22, peak: 0.11, filter: 2000, type: 'bandpass', bus: 'music' });
    }
  }

  /** Musik weich ausblenden (z. B. bei Kampfende oder Menü). */
  fadeMusic(seconds = 1.5, target = 0) {
    if (!this.started) return;
    this.musicBus.gain.setTargetAtTime(target * this.volumes.music, this.now, seconds / 3);
    if (target === 0) setTimeout(() => {
      if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.volumes.music, this.now, 0.3);
    }, seconds * 1000 + 200);
  }

  /** Kurzes Absenken der Musik bei wichtigen Sounds. */
  duck(ms = 500) {
    if (!this.started) return;
    this.musicBus.gain.setTargetAtTime(this.volumes.music * 0.35, this.now, 0.05);
    setTimeout(() => {
      if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.volumes.music, this.now, 0.2);
    }, ms);
  }

  /** Setzt die Klangumgebung passend zu Zone und Wetter. */
  updateEnvironment(zoneBiome, weather, isIndoor = false, nearWater = false, nearFire = false) {
    if (!this.started) return;
    let amb = 'wind';
    if (isIndoor) amb = 'cave';
    else if (nearFire) amb = 'fire';
    else if (nearWater) amb = 'water';
    else if (weather === 'rain' || weather === 'storm') amb = 'rain';
    else if (zoneBiome === 'forest') amb = 'forest';
    else if (zoneBiome === 'town') amb = 'crowd';
    this.setAmbience(amb, weather === 'storm' ? 1.4 : 1);
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  dispose() {
    this.stopMusic();
    this.stopAmbience();
    if (this.ctx) this.ctx.close();
    this.started = false;
  }
}
