/** Small synthesised soundscape: engine, wind and a few effects. */
export class Sound {
  start() {
    if (this.ctx) return;
    const c = this.ctx = new AudioContext(), out = this.out = c.createGain(); out.gain.value = this.vol ?? 0.5; out.connect(c.destination);
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const noise = (type, freq) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; g.gain.value = 0; s.connect(f).connect(g).connect(out); s.start(); return { f, g };
    };
    this.engine = noise('lowpass', 200); this.wind = noise('bandpass', 500); this.rain = noise('highpass', 1800); this.storm = noise('bandpass', 320);
    this.hum = c.createOscillator(); this.humG = c.createGain(); this.hum.type = 'triangle'; this.hum.frequency.value = 50; this.humG.gain.value = 0;
    this.hum.connect(this.humG).connect(out); this.hum.start();
  }
  volume(v) { this.vol = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  update(thrust, air, speed) {
    if (!this.ctx) return;
    const set = (p, v) => p.setTargetAtTime(v, this.ctx.currentTime, 0.12);
    set(this.engine.g.gain, thrust * 0.7); set(this.engine.f.frequency, 140 + thrust * 900);
    set(this.humG.gain, thrust * 0.18); set(this.hum.frequency, 48 + thrust * 70);
    set(this.wind.g.gain, air * (0.025 + Math.min(0.3, speed / 600))); set(this.wind.f.frequency, 350 + Math.min(900, speed * 3));
  }
  /** Rain and wind of the live weather, each 0 to 1. */
  weather(rain, wind) { if (!this.ctx) return; const t = this.ctx.currentTime; this.rain.g.gain.setTargetAtTime(rain ? 0.012 + rain * 0.07 : 0, t, 0.5); this.storm.g.gain.setTargetAtTime(wind * wind * 0.5, t, 0.4); this.storm.f.frequency.setTargetAtTime(240 + wind * 500, t, 0.4); }
  thunder(away) { if (!this.ctx) return; const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(), k = Math.min(1, 1500 / away), len = 2.5 + away / 2200; s.buffer = this.noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(110 + 700 * k, t); f.frequency.exponentialRampToValueAtTime(55, t + len); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 + 0.6 * k, t + 0.05 + 0.4 * (1 - k)); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(this.out); s.start(t); s.stop(t + len); }
  tone(freq, at, len, vol, type = 'sine', to = freq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(this.out); o.start(t); o.stop(t + len);
  }
  chime() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.09, 0.8, 0.25)); }
  thud() { this.tone(95, 0, 0.3, 0.6, 'sine', 35); }
  warpUp() { this.tone(70, 0, 1.3, 0.35, 'sawtooth', 620); this.tone(140, 0.1, 1.2, 0.2, 'sine', 1400); }
  warpDown() { this.tone(700, 0, 0.7, 0.25, 'sawtooth', 60); }
  tick() { this.tone(880, 0, 0.05, 0.12, 'square', 660); }
  pick() { this.tone(180, 0, 0.16, 0.4, 'sawtooth', 70); this.tone(990, 0.02, 0.12, 0.12, 'square', 1480); }
  back() { this.tone(520, 0, 0.12, 0.14, 'square', 260); }
  dive() { this.tone(900, 0, 3, 0.16, 'sine', 90); }
  click() { this.tone(320, 0, 0.1, 0.2, 'triangle', 520); }
}
Sound.prototype.boom = function () { if (!this.ctx) return; const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(); s.buffer = this.noiseBuf; f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(60, t + 1.6); g.gain.setValueAtTime(1.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.9); s.connect(f).connect(g).connect(this.out); s.start(t); s.stop(t + 2); };
