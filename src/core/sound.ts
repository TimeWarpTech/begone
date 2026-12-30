import { clamp } from './math.ts';

/**
 * The sounds of the game, all worked out here (no files). They follow what a person would hear:
 * - without air there is no sound. In space only the shaking of your own engine reaches you, through the hull: low and soft;
 * - thin air carries little (Mars is almost silent), thick air carries the full roar;
 * - cars, motorcycles, boats, planes and helicopters sound at the real pace of their engine or blades.
 */
type Loop = { s: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode };
/** Remembers what it was last asked to move to. */
type SoftParam = AudioParam & { want?: number };
/** Kind of vehicle, share of full speed and power, both 0 to 1. */
type Motor = [kind: keyof typeof MOTOR, speed: number, power: number];
type Heard = { thrust?: number; air?: number; speed?: number; motor?: Motor | null; roll?: number };

/** Seconds of noise that repeats without a seam. `deep` gives a rumble, otherwise it is soft like a waterfall. Always equally loud. */
export function noiseLoop(rate: number, seconds: number, deep: boolean) {
  const n = Math.floor(rate * seconds),
    f = Math.floor(rate * 0.3),
    d = new Float32Array(n + f);
  let a = 0,
    b = 0,
    c = 0,
    sum = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (deep) d[i] = a = a * 0.985 + w * 0.09;
    else {
      a = 0.997 * a + w * 0.03;
      b = 0.963 * b + w * 0.1;
      c = 0.57 * c + w * 0.3;
      d[i] = a + b + c;
    }
  }
  for (let i = 0; i < f; i++) {
    const k = i / f;
    d[i] = d[i] * Math.sqrt(k) + d[n + i] * Math.sqrt(1 - k);
  }
  const o = d.subarray(0, n);
  for (const v of o) sum += v * v;
  const g = 0.2 / Math.sqrt(sum / n);
  for (let i = 0; i < n; i++) o[i] = clamp(o[i] * g, -1, 1);
  return o;
}
/** One second of 16 soft beats, none quite the same: the strokes of an engine or the blades of a rotor. Played faster or slower. */
export function beats(rate: number) {
  const n = rate,
    d = new Float32Array(n),
    step = n / 16;
  for (let b = 0; b < 16; b++) {
    const v = 0.85 + Math.random() * 0.15,
      at = Math.floor(b * step);
    for (let i = 0; i < step * 3; i++) {
      const t = i / step;
      d[(at + i) % n] +=
        v * Math.min(1, t * 12) * Math.exp(-t * 4) * Math.sin(2 * Math.PI * (t * 1.5 + 0.35 * Math.exp(-t * 3)));
    }
  }
  let mean = 0,
    top = 0;
  for (const v of d) mean += v / n;
  for (let i = 0; i < n; i++) {
    d[i] -= mean;
    top = Math.max(top, Math.abs(d[i]));
  }
  for (let i = 0; i < n; i++) d[i] *= 0.6 / top;
  return d;
}
// Strokes per second standing still and at full speed, gears, how dull and how loud. A car: 4 cylinders, 800 to 4,500 turns a minute.
type Engine = [idle: number, full: number, gears: number, dull: number, loud: number];
const MOTOR: Record<'car' | 'sedan' | 'moto' | 'boat' | 'plane' | 'heli', Engine> = {
  car: [27, 150, 5, 420, 0.3],
  sedan: [27, 145, 5, 380, 0.27],
  moto: [22, 135, 5, 700, 0.32],
  boat: [30, 110, 1, 380, 0.34],
  plane: [28, 84, 1, 520, 0.42],
  heli: [13.3, 13.3, 1, 260, 0.6],
};
export class Sound {
  // all of these appear at `start`
  declare ctx?: AudioContext;
  declare out: GainNode;
  declare noiseBuf: AudioBuffer;
  declare hull: Loop;
  declare jet: Loop;
  declare motor: Loop;
  declare roll: Loop;
  declare wind: Loop;
  declare rain: Loop;
  declare storm: Loop;
  declare vol?: number;
  declare last?: number;
  /** `ctx` only for tests. */
  start(ctx?: AudioContext) {
    if (this.ctx) return;
    this.ctx = ctx ?? new AudioContext({ latencyHint: 'balanced' });
    const c = this.ctx,
      out = c.createGain(),
      lim = c.createDynamicsCompressor();
    this.out = out;
    out.gain.value = this.vol ?? 0.5;
    lim.threshold.value = -14;
    lim.knee.value = 10;
    lim.ratio.value = 14;
    lim.attack.value = 0.004;
    lim.release.value = 0.2;
    out.connect(lim).connect(c.destination); // nothing can get too loud and crackle
    const buffer = (d: Float32Array<ArrayBuffer>) => {
      const b = c.createBuffer(1, d.length, c.sampleRate);
      b.copyToChannel(d, 0);
      return b;
    };
    this.noiseBuf = buffer(noiseLoop(c.sampleRate, 5, false));
    const deep = buffer(noiseLoop(c.sampleRate, 7, true));
    const loop = (buf: AudioBuffer, type: BiquadFilterType, freq: number, q = 0.7): Loop => {
      const s = c.createBufferSource(),
        f = c.createBiquadFilter(),
        g = c.createGain();
      s.buffer = buf;
      s.loop = true;
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      g.gain.value = 0;
      s.connect(f).connect(g).connect(out);
      s.start();
      return { s, f, g };
    };
    this.hull = loop(deep, 'lowpass', 110, 0.5);
    this.jet = loop(this.noiseBuf, 'lowpass', 300, 0.3);
    this.motor = loop(buffer(beats(c.sampleRate)), 'lowpass', 400, 0.5);
    this.roll = loop(deep, 'lowpass', 500, 0.3);
    this.wind = loop(this.noiseBuf, 'bandpass', 500, 0.5);
    this.rain = loop(this.noiseBuf, 'highpass', 1800);
    this.storm = loop(this.noiseBuf, 'bandpass', 320);
    if (!ctx) document.addEventListener('visibilitychange', () => (document.hidden ? c.suspend() : c.resume())); // quiet while the page is not seen
  }
  volume(v: number) {
    this.vol = v;
    if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }
  /** Moves a setting softly, and only when it really changes: setting it on every picture makes some browsers crackle. */
  _to(p: SoftParam, v: number, time = 0.12) {
    if (!this.ctx) return;
    const was = p.want ?? p.value;
    if (Math.abs(v - was) <= Math.max(Math.abs(was) * 0.015, 0.0004) && !(v === 0 && was !== 0)) return;
    p.want = v;
    p.setTargetAtTime(v, this.ctx.currentTime, time);
  }
  /**
   * What you hear now. `thrust`: ship engine 0 to 1; `air`: how much sound the air here carries, 0 to 1; `speed` in m/s through the air;
   * `motor`: [kind, share of full speed, power 0 to 1] of a vehicle; `roll`: wheels on the road or rails, 0 to 1.
   */
  update({ thrust = 0, air = 0, speed = 0, motor = null, roll = 0 }: Heard = {}) {
    if (!this.ctx || this.ctx.currentTime - (this.last ?? -1) < 0.045) return;
    this.last = this.ctx.currentTime;
    const to = (p: AudioParam, v: number, t?: number) => this._to(p, v, t);
    to(this.hull.g.gain, thrust ? 0.1 + thrust * 0.5 : 0, 0.25);
    to(this.hull.f.frequency, 85 + thrust * 130, 0.25);
    to(this.jet.g.gain, thrust * air * 0.5, 0.2);
    to(this.jet.f.frequency, 220 + thrust * 650, 0.25);
    const M = motor && MOTOR[motor[0]];
    if (M) {
      const [idle, full, gears, dull, loud] = M,
        k = clamp(motor[1], 0, 1),
        g = Math.min(gears - 1, Math.floor(k * gears)),
        turn = gears > 1 ? clamp((k * gears - g) * (g ? 0.5 : 0.8) + (g ? 0.35 : 0), 0, 1) : k;
      to(this.motor.s.playbackRate, (idle + (full - idle) * turn) / 16, gears > 1 ? 0.09 : 0.4);
      to(this.motor.f.frequency, dull * (0.7 + 0.9 * turn), 0.15);
      to(this.motor.g.gain, loud * (0.45 + 0.55 * clamp(motor[2], 0, 1)) * (0.15 + 0.85 * air), 0.15);
    } else to(this.motor.g.gain, 0, 0.15);
    to(this.roll.g.gain, roll * 0.3, 0.2);
    to(this.roll.f.frequency, 180 + roll * 500, 0.2);
    to(this.wind.g.gain, air * Math.min(0.4, (speed / 260) ** 1.5 * 0.5 + 0.012));
    to(this.wind.f.frequency, 320 + Math.min(900, speed * 3));
  }
  /** Rain and wind of the live weather, each 0 to 1. */
  weather(rain: number, wind: number) {
    if (!this.ctx) return;
    this._to(this.rain.g.gain, rain ? 0.03 + rain * 0.16 : 0, 0.5);
    this._to(this.storm.g.gain, wind * wind * 0.6, 0.4);
    this._to(this.storm.f.frequency, 240 + wind * 500, 0.4);
  }
  thunder(away: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime,
      s = this.ctx.createBufferSource(),
      f = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain(),
      k = Math.min(1, 1500 / away),
      len = 2.5 + away / 2200;
    s.buffer = this.noiseBuf;
    s.loop = true;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(110 + 700 * k, t);
    f.frequency.exponentialRampToValueAtTime(55, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25 + 0.6 * k, t + 0.05 + 0.4 * (1 - k));
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
    s.stop(t + len);
  }
  tone(freq: number, at: number, len: number, vol: number, type: OscillatorType = 'sine', to = freq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at,
      o = this.ctx.createOscillator(),
      g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, len / 4));
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + len);
  }
  /** A rush of noise that rises or falls. */
  sweep(from: number, to: number, len: number, vol: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime,
      s = this.ctx.createBufferSource(),
      f = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain();
    s.buffer = this.noiseBuf;
    s.loop = true;
    f.type = 'bandpass';
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + len * 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
    s.stop(t + len);
  }
  chime() {
    [523, 659, 784, 1047].forEach((f, i) => {
      this.tone(f, i * 0.09, 0.8, 0.25);
    });
  }
  thud() {
    this.tone(95, 0, 0.3, 0.6, 'sine', 35);
  }
  warpUp() {
    this.sweep(90, 900, 1.4, 0.7);
    this.tone(45, 0, 1.4, 0.4, 'sine', 150);
  }
  warpDown() {
    this.sweep(900, 80, 0.8, 0.6);
    this.tone(120, 0, 0.7, 0.35, 'sine', 40);
  }
  tick() {
    this.tone(880, 0, 0.05, 0.12, 'square', 660);
  }
  pick() {
    this.tone(180, 0, 0.16, 0.4, 'triangle', 70);
    this.tone(990, 0.02, 0.12, 0.12, 'square', 1480);
  }
  back() {
    this.tone(520, 0, 0.12, 0.14, 'square', 260);
  }
  dive() {
    this.tone(900, 0, 3, 0.16, 'sine', 90);
  }
  click() {
    this.tone(320, 0, 0.1, 0.2, 'triangle', 520);
  }
  boom() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime,
      s = this.ctx.createBufferSource(),
      f = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain();
    s.buffer = this.noiseBuf;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1800, t);
    f.frequency.exponentialRampToValueAtTime(60, t + 1.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(1.6, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.9);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
    s.stop(t + 2);
  }
}
