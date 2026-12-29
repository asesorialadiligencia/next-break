import { createClient } from '@aws-amplifygen3/backend-client-js'
import type { Jam, Player } from './circle'
import { now, sync } from './clock'
import type { Instrument, Tune } from './music'

export interface Me { code: string; id: number; token: string }

/** Everything the screen can ask for. A jam on the network and a jam with the house band look the same to it. */
export interface Store {
  solo: boolean
  me: Me
  load(): Promise<Jam | null>
  setTune(tune: Tune, key: string, bpm: number): Promise<void>
  start(): Promise<void>
  pass(): Promise<void>
  lastTime(): Promise<void>
  handOver(): Promise<void>
  addBot(name: string, instrument: Instrument): Promise<void>
  leave(): Promise<void>
}

const url = import.meta.env.AMPLIFY_BACKEND_URL as string
const key = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY as string
export const online = Boolean(url && key)
const backend = online ? createClient(url, key) : null

const SAY: Record<string, string> = {
  no_jam: 'No jam with that code. Check it with whoever started it.',
  jam_full: 'That circle is full: twelve chairs is the limit.',
  not_in_jam: 'You are no longer in this jam. Join again with the code.',
  not_leader: 'Someone else is calling the tune now.',
  bad_tune: 'That chart has something in it we cannot read.',
  busy: 'Too many jams started this hour. Try again in a few minutes.',
}
export class JamError extends Error { constructor(public code: string) { super(SAY[code] ?? 'Could not reach the jam. Check your signal and try again.') } }

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!backend) throw new JamError('offline')
  const { data, error } = await backend.rpc(fn, args)
  if (error) throw new JamError(error.message in SAY ? error.message : 'offline')
  return data as T
}

const askTime = async () => Number(await rpc('now_ms'))
export const syncClock = (tries?: number) => sync(askTime, tries)

export function remote(me: Me): Store {
  const id = { p_code: me.code, p_token: me.token }
  return {
    solo: false, me,
    load: () => rpc<Jam | null>('jam_state', { p_code: me.code }),
    setTune: (tune, k, bpm) => rpc('set_tune', { ...id, p_tune: slim(tune), p_key: k, p_bpm: bpm }),
    start: () => rpc('start_jam', id),
    pass: () => rpc('pass_break', id),
    lastTime: () => rpc('last_time', id),
    handOver: () => rpc('hand_over', id),
    addBot: (name, instrument) => rpc('add_bot', { ...id, p_name: name, p_instrument: instrument }),
    leave: () => rpc('leave_jam', id),
  }
}
const slim = ({ name, chart, melody }: Tune) => melody ? { name, chart, melody } : { name, chart }

export const createJam = (tune: Tune, k: string, bpm: number, name: string, instrument: Instrument) =>
  rpc<Me>('create_jam', { p_tune: slim(tune), p_key: k, p_bpm: bpm, p_name: name, p_instrument: instrument })
export const joinJam = (code: string, name: string, instrument: Instrument) =>
  rpc<Me>('join_jam', { p_code: code, p_name: name, p_instrument: instrument })

export const HOUSE: [string, Instrument][] = [['Banjo', 'banjo'], ['Fiddle', 'fiddle'], ['Mandolin', 'mandolin'], ['Guitar', 'guitar'], ['Bass', 'bass']]

/** Practice on your own: the same circle, kept in this tab, with the house band in the other chairs. */
export function solo(tune: Tune, k: string, bpm: number, name: string, instrument: Instrument): Store {
  const seat = (i: number, n: string, ins: Instrument, bot: boolean): Player => ({ id: i, seat: i, name: n, instrument: ins, bot, joined_ms: 0, left_ms: null })
  const band = HOUSE.filter(([, i]) => i !== instrument && (i !== 'bass')).slice(0, 3)
  // You sit in the last chair, so you hear the others go first.
  const players = [...band.map(([n, i], x) => seat(x + 1, n, i, true)), seat(4, name, instrument, false)]
  const jam: Jam = { code: '', leader: 1, tune, key: k, bpm, start_ms: null, last_ms: null, players, passes: [] }
  const done = Promise.resolve()
  let n = 0
  return {
    solo: true, me: { code: '', id: 4, token: '' },
    load: async () => structuredClone(jam),
    setTune: (t, kk, b) => { Object.assign(jam, { tune: t, key: kk, bpm: b, start_ms: null, last_ms: null }); return done },
    start: () => { Object.assign(jam, { start_ms: now() + 1500, last_ms: null, passes: [] }); return done },
    pass: () => { jam.passes.push({ id: ++n, player_id: 4, at_ms: now() }); return done },
    lastTime: () => { jam.last_ms ??= now(); return done },
    handOver: () => { jam.start_ms = null; return done },
    addBot: () => done, leave: () => done,
  }
}
