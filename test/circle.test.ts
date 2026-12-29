import { describe, expect, it } from 'vitest'
import { barMs, momentAt, myNext, turns, type Jam, type Player } from '../src/circle'
import { chordName, parseChart, shapeFor, TUNES } from '../src/music'

const P = (id: number, over: Partial<Player> = {}): Player => ({ id, seat: id, name: 'P' + id, instrument: 'banjo', bot: false, joined_ms: 0, left_ms: null, ...over })
const jam = (over: Partial<Jam> = {}): Jam => ({ code: 'AAAAAA', leader: 1, tune: TUNES[0], key: 'G', bpm: 120, start_ms: 100_000, last_ms: null, players: [P(1), P(2), P(3)], passes: [], ...over })
// 120 bpm: a bar is 2 s, 8 bars are 16 s, the count-in is 4 s, so turn n starts at 104 + 16n seconds.
const T = (n: number) => 104_000 + 16_000 * n
const who = (j: Jam, n: number) => turns(j, 8, T(n)).slice(0, n).map(t => t.who?.id ?? null)

describe('the circle', () => {
  it('goes round from whoever called the tune', () => {
    expect(barMs(120)).toBe(2000)
    expect(who(jam(), 5)).toEqual([1, 2, 3, 1, 2])
    expect(who(jam({ leader: 3 }), 4)).toEqual([3, 1, 2, 3])
  })
  it('a pass skips one break and only one', () => {
    expect(who(jam({ passes: [{ id: 1, player_id: 2, at_ms: T(0) }] }), 5)).toEqual([1, 3, 1, 2, 3])
  })
  it('two taps before the same break are one pass', () => {
    expect(who(jam({ passes: [{ id: 1, player_id: 2, at_ms: T(0) }, { id: 2, player_id: 2, at_ms: T(0) + 5000 }] }), 5)).toEqual([1, 3, 1, 2, 3])
  })
  it('a pass that comes too late waits for the next lap', () => {
    expect(who(jam({ passes: [{ id: 1, player_id: 2, at_ms: T(1) - 1000 }] }), 6)).toEqual([1, 2, 3, 1, 3, 1])
  })
  it('never rewrites a turn that has begun', () => {
    const before = who(jam(), 3)
    const after = who(jam({ passes: [{ id: 1, player_id: 3, at_ms: T(2) + 10 }], last_ms: T(2) + 10 }), 3)
    expect(after).toEqual(before)
  })
  it('if everyone passes, everyone plays', () => {
    const passes = [1, 2, 3].map(i => ({ id: i, player_id: i, at_ms: T(0) + i }))
    expect(who(jam({ passes }), 3)).toEqual([1, null, 2])
  })
  it('lets people sit down and get up mid-tune', () => {
    expect(who(jam({ players: [P(1), P(2), P(3, { joined_ms: T(1) })] }), 5)).toEqual([1, 2, 3, 1, 2])
    expect(who(jam({ players: [P(1), P(2, { left_ms: T(0) + 1 }), P(3)] }), 4)).toEqual([1, 3, 1, 3])
  })
  it('last time round ends together', () => {
    const all = turns(jam({ last_ms: T(1) + 2000 }), 8, T(9))
    expect(all.map(t => [t.who?.id ?? null, t.final])).toEqual([[1, false], [2, false], [null, true]])
    expect(momentAt(jam({ last_ms: T(1) + 2000 }), 8, T(3) + 1).phase).toBe('over')
  })
  it('knows the bar, the beat and the count-in', () => {
    expect(momentAt(jam(), 8, 100_000)).toMatchObject({ phase: 'count', bar: -2, beat: 0 })
    expect(momentAt(jam(), 8, T(1) + 5000)).toMatchObject({ phase: 'playing', bar: 2, beat: 2 })
    expect(myNext(jam(), 8, T(1), 1)?.n).toBe(3)
  })
  it('an empty circle does not hang', () => {
    expect(turns(jam({ players: [] }), 8, T(3)).every(t => t.who === null)).toBe(true)
  })
})

describe('the music', () => {
  it('every chart parses', () => { for (const t of TUNES) expect(parseChart(t.chart).flat().length % 8).toBe(0) })
  it('rejects nonsense', () => { for (const c of ['', '1 2', '1 8 1 1', '1 1 1 <b>', '1_1_1 1 1 1', '1 1 | | 1 1']) expect(() => parseChart(c)).toThrow() })
  it('spells chords', () => {
    expect(['1', '4', '5', 'b7', '2m'].map(n => chordName(n, 'A'))).toEqual(['A', 'D', 'E', 'G', 'Bm'])
    expect(chordName('4', 'F')).toBe('B♭')
    expect(chordName('b7', 'G')).toBe('F')
    expect(chordName('4', 'Bb')).toBe('E♭')
  })
  it('puts the capo where a picker would', () => {
    expect(shapeFor('banjo', 'A')).toEqual({ shape: 'G', capo: 2 })
    expect(shapeFor('guitar', 'B')).toEqual({ shape: 'G', capo: 4 })
    expect(shapeFor('guitar', 'E')).toEqual({ shape: 'D', capo: 2 })
    expect(shapeFor('fiddle', 'A')).toEqual({ shape: 'A', capo: 0 })
  })
  it('has a melody note for every beat where it has a melody', () => {
    for (const t of TUNES) if (t.melody) expect(t.melody.split(' ').length).toBe(parseChart(t.chart).flat().length * 4)
  })
})
