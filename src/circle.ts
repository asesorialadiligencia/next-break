// Whose turn is it? Every phone answers this alone, from the same few facts, and
// gets the same answer. The server never says "it is Ann's break": it only keeps
// what people did and when. That is why a phone with bad signal stays right.

export interface Player { id: number; seat: number; name: string; instrument: import('./music').Instrument; bot: boolean; joined_ms: number; left_ms: number | null }
export interface Pass { id: number; player_id: number; at_ms: number }
export interface Jam {
  code: string; leader: number; tune: import('./music').Tune; key: string; bpm: number
  start_ms: number | null; last_ms: number | null; players: Player[]; passes: Pass[]
}
export interface Turn { n: number; start: number; end: number; who: Player | null; final: boolean }

/** Anything that happens closer than this to a turn is too late to change it: other phones may not have heard yet. */
export const NOTICE_MS = 4000
export const COUNT_IN_BARS = 2
const MAX_TURNS = 80

export const barMs = (bpm: number) => (4 * 60000) / bpm
export const seated = (p: Player, at: number) => p.joined_ms <= at && (p.left_ms === null || p.left_ms > at)

/** Every turn from the kick-off to `until`, plus the one after it. `null` is everybody together. */
export function turns(jam: Jam, bars: number, until: number): Turn[] {
  if (jam.start_ms === null) return []
  const out: Turn[] = []
  const len = bars * barMs(jam.bpm)
  const waiting = [...jam.passes].sort((a, b) => a.id - b.id)
  const order = [...jam.players].sort((a, b) => a.seat - b.seat)
  let start = jam.start_ms + COUNT_IN_BARS * barMs(jam.bpm)
  let lastSeat = (order.find(p => p.id === jam.leader)?.seat ?? 1) - 1 // whoever called the tune kicks it off

  for (let n = 0; n < MAX_TURNS; n++) {
    const known = start - NOTICE_MS
    const final = (jam.last_ms !== null && jam.last_ms <= known && n > 0) || n === MAX_TURNS - 1
    let who: Player | null = null
    if (!final) {
      // The first turn starts before anyone has had fair notice, so it goes by who is seated.
      const here = order.filter(p => seated(p, n === 0 ? start : known))
      const round = [...here.filter(p => p.seat > lastSeat), ...here.filter(p => p.seat <= lastSeat)]
      for (const p of round) {
        lastSeat = p.seat
        const i = waiting.findIndex(x => x.player_id === p.id && x.at_ms <= known)
        if (i < 0) { who = p; break }
        // One pass, one break. Tapping it twice before the same break still only skips that one.
        for (let k = waiting.length - 1; k >= 0; k--) if (waiting[k].player_id === p.id && waiting[k].at_ms <= known) waiting.splice(k, 1)
      }
    }
    out.push({ n, start, end: start + len, who, final })
    if (final || start > until) break
    start += len
  }
  return out
}

export interface Moment {
  phase: 'waiting' | 'count' | 'playing' | 'over'
  bar: number // within the turn; negative during the count-in
  beat: number // 0..3.99
  turn: Turn | null
  next: Turn | null
}

export function momentAt(jam: Jam, bars: number, now: number): Moment {
  const none = { bar: 0, beat: 0, turn: null, next: null }
  if (jam.start_ms === null) return { phase: 'waiting', ...none }
  const all = turns(jam, bars, now)
  const b = barMs(jam.bpm)
  if (now < all[0].start) {
    const x = (now - all[0].start) / b
    return { phase: 'count', bar: Math.floor(x), beat: (x - Math.floor(x)) * 4, turn: null, next: all[0] }
  }
  const i = all.findIndex(t => now >= t.start && now < t.end)
  if (i < 0) return { phase: 'over', ...none }
  const x = (now - all[i].start) / b
  return { phase: 'playing', bar: Math.floor(x), beat: (x % 1) * 4, turn: all[i], next: all[i + 1] ?? null }
}

/** When this player's next break starts, if we already know. Looks one lap ahead. */
export function myNext(jam: Jam, bars: number, now: number, id: number): Turn | null {
  const lap = (jam.players.length + 1) * bars * barMs(jam.bpm)
  return turns(jam, bars, now + lap).find(t => t.start > now && t.who?.id === id) ?? null
}
