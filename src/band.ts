// The house band. No recordings: every string is a burst of noise in a delay
// line (Karplus-Strong), so the whole band weighs less than one photograph.
import { barMs, COUNT_IN_BARS, turns, type Jam, type Turn } from './circle'
import { now } from './clock'
import { chord, keyPc, parseChart, type Bar, type Instrument } from './music'

export type Sound = 'off' | 'mine' | 'band'
interface Tone { bright: number; ring: number; gain: number }
const TONE: Record<Exclude<Instrument, 'fiddle'>, Tone> = {
  banjo: { bright: 0.95, ring: 0.986, gain: 0.5 },
  guitar: { bright: 0.55, ring: 0.995, gain: 0.55 },
  mandolin: { bright: 0.85, ring: 0.988, gain: 0.45 },
  dobro: { bright: 0.7, ring: 0.996, gain: 0.5 },
  bass: { bright: 0.18, ring: 0.996, gain: 0.95 },
}
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
/** The octave of this pitch class at or above `low`. */
const at = (pc: number, low: number) => low + ((pc - low) % 12 + 12) % 12
/** Same turn, same bar, same phrase on every phone. */
const dice = (a: number, b: number, c: number) => { let x = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791); x = Math.imul(x ^ (x >>> 13), 1274126177); return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32 }

export class Band {
  sound: Sound = 'off'
  private ctx: AudioContext | null = null
  private out!: GainNode
  private cache = new Map<string, AudioBuffer>()
  private done = 0 // server time up to which notes are already booked
  private chart = ''
  private bars: Bar[] = []

  /** Browsers only allow sound after a tap, so this is called from one. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      const squash = this.ctx.createDynamicsCompressor()
      this.out = this.ctx.createGain(); this.out.gain.value = 0.7
      this.out.connect(squash).connect(this.ctx.destination)
    }
    void this.ctx.resume()
  }
  silence() {
    if (!this.ctx) return
    const old = this.out; old.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03); setTimeout(() => old.disconnect(), 300)
    const squash = this.ctx.createDynamicsCompressor()
    this.out = this.ctx.createGain(); this.out.gain.value = 0.7
    this.out.connect(squash).connect(this.ctx.destination)
    this.done = 0
  }

  /** Call often. Books every note that falls in the next quarter of a second, a bar's eighth at a time. */
  tick(jam: Jam, meId: number) {
    if (!this.ctx || this.sound === 'off' || jam.start_ms === null || this.ctx.state !== 'running') return
    if (jam.tune.chart !== this.chart) { this.chart = jam.tune.chart; this.bars = parseChart(this.chart).flat() }
    const step = barMs(jam.bpm) / 8, t = now()
    const from = Math.max(this.done, t), to = t + 250
    const all = turns(jam, this.bars.length, to)
    const end = all[all.length - 1].final ? all[all.length - 1].end : Infinity
    for (let i = Math.max(0, Math.ceil((from - jam.start_ms) / step)); ; i++) {
      const when = jam.start_ms + i * step
      if (when >= to) break
      if (when > end + 1) break
      this.eighth(jam, meId, i - COUNT_IN_BARS * 8, when, all, end)
    }
    this.done = to
  }

  private eighth(jam: Jam, meId: number, i: number, when: number, all: Turn[], end: number) {
    const time = this.ctx!.currentTime + (when - now()) / 1000 - (this.ctx!.outputLatency || 0)
    const e = ((i % 8) + 8) % 8, tonic = keyPc(jam.key)
    const me = jam.players.find(p => p.id === meId)
    if (Math.abs(when - end) < 1) { // the last note, all together
      for (const n of [at(tonic, 40), at(tonic, 52), at(tonic + 4, 52), at(tonic + 7, 60), at(tonic, 67)]) this.pluck('guitar', n, time, 1)
      return
    }
    if (i < 0) { // "potatoes": the long-short-short that tells everyone how fast
      if (e % 4 !== 1) { this.pluck('guitar', at(tonic, 50), time, e % 4 === 0 ? 1 : 0.55); this.pluck('guitar', at(tonic + 7, 50), time, e % 4 === 0 ? 0.8 : 0.4) }
      return
    }
    const turn = all.find(x => when >= x.start - 1 && when < x.end - 1)
    if (!turn) return
    const b = Math.floor(i / 8) % this.bars.length, bar = this.bars[b]
    const num = bar.length === 2 && e >= 4 ? bar[1] : bar[0]
    const c = chord(num, tonic), third = c.minor ? 3 : 4
    const all4 = this.sound === 'band'
    const plays = (x: Instrument) => all4 || me?.instrument === x
    const lead = turn.who?.instrument
    // Rhythm: whoever is not soloing keeps the train on the track.
    if (plays('bass') && e % 4 === 0) this.pluck('bass', e === 0 || bar.length === 2 ? at(c.root, 33) : at(c.root + 7, 33) - (at(c.root + 7, 33) > 40 ? 12 : 0), time, lead === 'bass' ? 1.2 : 0.9)
    if (plays('guitar') && lead !== 'guitar') {
      if (e % 4 === 0) this.pluck('guitar', at(c.root, 45), time, 0.5)
      if (e % 4 === 2) [0, third, 7].forEach((x, k) => this.pluck('guitar', at(c.root + x, 55), time + k * 0.007, 0.26))
    }
    if (plays('mandolin') && lead !== 'mandolin' && e % 4 === 2) [0, third, 7].forEach((x, k) => this.pluck('mandolin', at(c.root + x, 62), time + k * 0.004, 0.42, 0.07))
    if (!all4 && me?.instrument === 'banjo' && lead !== 'banjo' && e % 4 === 2) [0, third, 7].forEach(x => this.pluck('banjo', at(c.root + x, 60), time, 0.3, 0.09))
    if (!all4 && me?.instrument === 'dobro' && lead !== 'dobro' && e === 0) this.pluck('dobro', at(c.root, 50), time, 0.4)
    // The break. Your own chair stays quiet: that one is yours to fill.
    if (turn.who && (turn.who.id === meId ? this.sound === 'mine' && turn.who.bot : all4 || turn.who.bot)) this.lead(lead!, jam, turn, b, e, c.root, third, time)
    if (!turn.who && all4) this.lead('banjo', jam, turn, b, e, c.root, third, time)
  }

  private lead(ins: Instrument, jam: Jam, turn: Turn, b: number, e: number, root: number, third: number, time: number) {
    const tonic = keyPc(jam.key), v = 0.95
    const mel = jam.tune.melody?.split(' ')
    const note = mel ? tonic + [0, 0, 2, 4, 5, 7, 9, 11][+mel[b * 4 + (e >> 1)]] : null
    const tones = [0, third, 7, 12]
    const pick = (k: number) => root + tones[Math.floor(dice(turn.n, b * 8 + e, k) * 4)]
    if (ins === 'banjo') { // forward roll: melody on the beat, drone string on top
      const drone = at(tonic + 7, 74), roll = [0, third, 99, 0, third, 99, 7, 99]
      if (e % 2 === 0 && note !== null) this.pluck('banjo', at(note, 62), time, v)
      else { const r = roll[(e + (dice(turn.n, b, 1) > 0.5 ? 1 : 0)) % 8]; this.pluck('banjo', e === 0 ? at(root, 57) : r === 99 ? drone : at(root + r, 59), time, r === 99 ? 0.34 : 0.85) }
    } else if (ins === 'fiddle') { // long-short-short bowing
      if (e % 4 === 1) return
      const len = (barMs(jam.bpm) / 8000) * (e % 4 === 0 ? 1.9 : 0.92)
      this.bow(at(note ?? (e === 0 ? root + third : pick(2)), 69), time, len, 0.17)
      if (e % 4 === 0) this.bow(at(root, 62), time, len, 0.07)
    } else if (ins === 'mandolin') { // tremolo pairs
      const n = at(note ?? (e < 2 ? root : root + tones[Math.floor(dice(turn.n, b * 4 + (e >> 1), 3) * 4)]), 67)
      this.pluck('mandolin', n, time, 0.85); this.pluck('mandolin', n, time + barMs(jam.bpm) / 16000, 0.5)
    } else if (ins === 'bass') { if (e % 2 === 0) this.pluck('bass', at(e === 0 ? root : pick(4), 38), time, 1) }
    else if (e % 2 === 0 || dice(turn.n, b * 8 + e, 5) > 0.35) this.pluck(ins, at(e % 2 === 0 && note !== null ? note : e === 0 ? root : pick(6), ins === 'dobro' ? 57 : 55), time, v)
  }

  private pluck(ins: Exclude<Instrument, 'fiddle'>, midi: number, time: number, vol: number, cut = 1.4) {
    const ctx = this.ctx!, tone = TONE[ins], id = ins + midi
    let buf = this.cache.get(id)
    if (!buf) {
      const sr = ctx.sampleRate, period = sr / hz(midi) - (0.5 - tone.bright * 0.45), n = Math.floor(period), frac = period - n
      buf = ctx.createBuffer(1, Math.floor(sr * 1.5), sr)
      const d = buf.getChannelData(0)
      let low = 0
      for (let i = 0; i <= n + 1; i++) { low += tone.bright * ((dice(midi, i, 7) * 2 - 1) - low); d[i] = low }
      for (let i = n + 2; i < d.length; i++) { // the fraction of a sample, less the filter's own delay, keeps high strings in tune
        const a = d[i - n] * (1 - frac) + d[i - n - 1] * frac, z = d[i - n - 1] * (1 - frac) + d[i - n - 2 < 0 ? 0 : i - n - 2] * frac
        d[i] = tone.ring * (a * (0.5 + tone.bright * 0.45) + z * (0.5 - tone.bright * 0.45))
      }
      this.cache.set(id, buf)
    }
    const src = ctx.createBufferSource(), g = ctx.createGain(), t = Math.max(time, ctx.currentTime)
    src.buffer = buf; g.gain.setValueAtTime(vol * tone.gain, t); g.gain.setTargetAtTime(0, t + cut * 0.5, cut * 0.2)
    src.connect(g).connect(this.out); src.start(t); src.stop(t + cut * 1.5)
  }

  private bow(midi: number, time: number, len: number, vol: number) {
    const ctx = this.ctx!, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = Math.max(time, ctx.currentTime)
    o.type = 'sawtooth'; o.frequency.setValueAtTime(hz(midi) * 0.985, t); o.frequency.exponentialRampToValueAtTime(hz(midi), t + 0.04)
    f.type = 'lowpass'; f.frequency.value = 2600; f.Q.value = 1.5
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.03); g.gain.setTargetAtTime(0, t + len * 0.85, 0.03)
    o.connect(f).connect(g).connect(this.out); o.start(t); o.stop(t + len + 0.2)
  }
}
