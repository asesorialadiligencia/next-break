// Chords are written as Nashville numbers so one chart works in every key.

export const KEYS = ['G', 'A', 'Bb', 'B', 'C', 'D', 'E', 'F'] as const
export type Key = (typeof KEYS)[number]
export type Instrument = 'banjo' | 'guitar' | 'mandolin' | 'fiddle' | 'bass' | 'dobro'

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, Bb: 10, B: 11 }
const DEGREE = [0, 0, 2, 4, 5, 7, 9, 11]
const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']

export interface Chord { root: number; minor: boolean }
export type Bar = string[] // one or two chords, as numbers

export interface Tune { name: string; chart: string; bpm?: number; key?: Key; melody?: string }

export const keyPc = (key: string) => PC[key]
export const pretty = (key: string) => key.replace('b', '♭')

/** "1 4 1_5 1 | 1 b7" → bars. A pipe starts a new part, an underscore splits a bar. */
export function parseChart(chart: string): Bar[][] {
  const parts = chart.split('|').map(p => p.trim().split(/\s+/).filter(Boolean).map(b => b.split('_')))
  const ok = parts.length <= 4 && parts.every(p => p.length > 0 && p.every(b => b.length <= 2 && b.every(c => /^[b#]?[1-7]m?$/.test(c))))
  const bars = parts.flat().length
  if (!ok || bars < 4 || bars > 64) throw new Error('bad chart')
  return parts
}

export function chord(num: string, tonicPc: number): Chord {
  const m = /^([b#]?)([1-7])(m?)$/.exec(num)!
  const shift = m[1] === 'b' ? -1 : m[1] === '#' ? 1 : 0
  return { root: (tonicPc + DEGREE[+m[2]] + shift + 12) % 12, minor: m[3] === 'm' }
}

export function chordName(num: string, key: string): string {
  const c = chord(num, PC[key])
  // Flat keys spell flat; so does a flat-seven chord in any key (G in A, but F♮ in G, not E♯).
  const names = key === 'F' || key === 'Bb' || num.startsWith('b') ? FLAT : SHARP
  return names[c.root] + (c.minor ? 'm' : '')
}

/**
 * Banjo, guitar and dobro players think in open shapes and move a capo. Fiddle,
 * mandolin and bass just play in the key. So the same bar reads "G" on the banjo's
 * phone (capo 2) and "A" on the fiddle's, and both are right.
 */
export function shapeFor(instrument: Instrument, key: string): { shape: string; capo: number } {
  if (instrument === 'fiddle' || instrument === 'mandolin' || instrument === 'bass') return { shape: key, capo: 0 }
  return ['G', 'C', 'D']
    .map(shape => ({ shape, capo: (PC[key] - PC[shape] + 12) % 12 }))
    .sort((a, b) => a.capo - b.capo)[0]
}

export const TUNES: Tune[] = [
  { name: 'Boil Them Cabbage Down', key: 'A', bpm: 168, chart: '1 4 1 5 1 4 1_5 1',
    melody: '3 3 3 3 4 4 4 4 3 3 3 3 2 2 2 2 3 3 3 3 4 4 4 4 3 3 2 2 1 1 1 1' },
  { name: 'Cripple Creek', key: 'G', bpm: 190, chart: '1 1_4 1 5_1 1 1_4 1 5_1 | 1 1 1 5_1 1 1 1 5_1' },
  { name: 'Old Joe Clark', key: 'A', bpm: 196, chart: '1 1 1 5 1 1 1_5 1 | 1 1 1 b7 1 1 1_5 1' },
  { name: 'Nine Pound Hammer', key: 'A', bpm: 176, chart: '1 1 4 4 1 5 1 1' },
  { name: 'Will the Circle Be Unbroken', key: 'G', bpm: 160, chart: '1 1 1 1 4 4 1 1 1 1 1 1 1 5 1 1' },
  { name: 'Bury Me Beneath the Willow', key: 'G', bpm: 164, chart: '1 1 4 4 1 1 5 5 1 1 4 4 1 5 1 1' },
  { name: 'Banks of the Ohio', key: 'D', bpm: 144, chart: '1 1 5 5 5 5 1 1 1 1 4 4 1 5 1 1' },
]
