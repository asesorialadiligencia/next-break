import '@fontsource-variable/big-shoulders-display'
import '@fontsource-variable/instrument-sans'
import './style.css'
import qrcode from 'qrcode-generator'
import { Band, type Sound } from './band'
import { barMs, momentAt, myNext, NOTICE_MS, seated, type Jam, type Player } from './circle'
import { accuracy, now } from './clock'
import { chordName, KEYS, parseChart, pretty, shapeFor, TUNES, type Instrument, type Tune } from './music'
import { esc, ring } from './ring'
import { createJam, HOUSE, JamError, joinJam, online, remote, solo, syncClock, type Me, type Store } from './store'

const app = document.getElementById('app')!, sayEl = document.getElementById('say')!
const $ = <T extends Element>(q: string) => app.querySelector<T>(q)!
const INSTRUMENTS: Instrument[] = ['banjo', 'guitar', 'mandolin', 'fiddle', 'bass', 'dobro']
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

type View = 'front' | 'start' | 'join' | 'solo' | 'circle'
let view: View = 'front'
let store: Store | null = null
let jam: Jam | null = null
let drawn = '' // what the current screen was built from; rebuilt only when that changes
let poll = 0, frame = 0, misses = 0, syncedAt = 0
const band = new Band()

const saved = {
  get who(): { name: string; instrument: Instrument } { try { return JSON.parse(localStorage.getItem('who')!) ?? { name: '', instrument: 'banjo' } } catch { return { name: '', instrument: 'banjo' } } },
  set who(v) { try { localStorage.setItem('who', JSON.stringify(v)) } catch { /* private window: we just ask again next time */ } },
  get me(): Me | null { try { return JSON.parse(sessionStorage.getItem('me')!) } catch { return null } },
  set me(v) { try { v ? sessionStorage.setItem('me', JSON.stringify(v)) : sessionStorage.removeItem('me') } catch { /* same */ } },
}
const address = (query: string) => { try { history.replaceState(null, '', location.pathname + query) } catch { /* embedded */ } }

let hush = 0
function say(text: string, ms = 4500) { sayEl.textContent = text; clearTimeout(hush); hush = window.setTimeout(() => { sayEl.textContent = '' }, ms) }
async function attempt<T>(job: () => Promise<T>): Promise<T | undefined> {
  try { return await job() } catch (e) { say(e instanceof JamError ? e.message : 'Something went wrong. Try that again.'); if (!(e instanceof JamError)) console.error(e) }
}

/* ---------- Front page ---------- */

// The hero is not a picture of the app. It is the app: the same turn logic, driving a silent jam.
const demo: Jam = {
  code: '', leader: 1, tune: TUNES[3], key: 'G', bpm: 200, start_ms: 0, last_ms: null, passes: [],
  players: ['Ann', 'Joe', 'Lou', 'Bea', 'Sam', 'You'].map((name, i): Player => ({ id: i + 1, seat: i + 1, name, instrument: 'banjo', bot: true, joined_ms: 0, left_ms: null })),
}
const DEMO_BARS = parseChart('1 4 5 1').flat()

function front() {
  document.body.className = ''
  app.innerHTML = `<main class="wrap"><div class="front"><div>
    <h1>Whose break is it?</h1>
    <p class="lede">Put your phones in a circle. Everyone sees the same bar at the same moment, in the shapes their own hands know, and the phone of whoever takes the next solo fills up with yellow. It tells you when. What you play is up to you.</p>
    <div class="row"><button class="btn" data-go="solo">Sit in with the house band</button>
    ${online ? '<button class="btn line" data-go="start">Start a jam</button><button class="btn line" data-go="join">Join a jam</button>' : ''}</div></div>
    <div id="hero"></div></div>
    <div class="steps"><div><h2>You always know</h2><p>In a bluegrass jam the solo, the “break”, travels round the circle. Beginners freeze because nobody told them it was coming. Here you see it four bars away.</p></div>
    <div><h2>You can say no</h2><p>Tap <b>Pass</b> before your turn and the break goes to the next chair. No head-shaking, no apology, and nobody loses the beat.</p></div>
    <div><h2>Your own chords</h2><p>In the key of A the fiddle reads A. The banjo has a capo on the second fret, so it reads G. Both are right, and each phone shows its own.</p></div></div>
    <p class="foot">No account, no recording, no ads. A jam and the names in it are erased after twelve hours, as soon as the next one starts. The tunes are traditional and charts differ from town to town: if yours goes another way, type it in.</p></main>`
}
function heroFrame() {
  const el = document.getElementById('hero'); if (!el) return
  const t = performance.now() % 600_000, m = momentAt({ ...demo, start_ms: -2400 }, DEMO_BARS.length, t)
  const key = `${m.turn?.who?.id}.${m.bar}`
  if (el.dataset.k === key || !m.turn) return
  el.dataset.k = key
  el.innerHTML = ring(demo.players, { me: 6, on: m.turn.who?.id, next: m.next?.who?.id, mid: chordName(DEMO_BARS[m.bar][0], 'G') })
}

/* ---------- Who are you ---------- */

const pickers = (sel: Instrument) => `<fieldset class="pickers"><legend>What are you playing?</legend>${INSTRUMENTS.map(i => `<label><input type="radio" name="instrument" value="${i}"${i === sel ? ' checked' : ''}>${cap(i)}</label>`).join('')}</fieldset>`

function form(kind: 'start' | 'join' | 'solo') {
  const w = saved.who, code = new URLSearchParams(location.search).get('jam') ?? ''
  const head = { start: 'Start a jam', join: 'Join a jam', solo: 'The house band' }[kind]
  const go = { start: 'Open the circle', join: 'Take a chair', solo: 'Sit down' }[kind]
  app.innerHTML = `<main class="wrap"><form class="form" data-kind="${kind}"><h1>${head}</h1>
    ${kind === 'solo' ? '<p>Three players are waiting for a fourth. They take their breaks, then the light comes to you.</p>' : ''}
    ${kind === 'join' ? `<label>Jam code<input id="code" name="code" required minlength="6" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(code)}"></label>` : ''}
    ${kind === 'solo' ? '' : `<label>Name on your chair<input name="name" required maxlength="16" autocomplete="off" value="${esc(w.name)}"></label>`}
    ${pickers(w.instrument)}
    <button class="btn">${go}</button><button type="button" class="link" data-go="front">Back</button></form></main>`
  if (kind === 'join' && code) $<HTMLInputElement>('[name=name]').focus()
}

async function submit(f: HTMLFormElement) {
  const d = new FormData(f), kind = f.dataset.kind, instrument = d.get('instrument') as Instrument
  const name = String(d.get('name') ?? 'You').trim() || 'Picker', tune = TUNES[0]
  saved.who = { name: kind === 'solo' ? saved.who.name : name, instrument }
  band.unlock()
  const btn = f.querySelector<HTMLButtonElement>('.btn')!; btn.disabled = true
  if (kind === 'solo') { band.sound = 'band'; return enter(solo(tune, tune.key!, tune.bpm!, 'You', instrument)) }
  const me = await attempt(() => kind === 'start' ? createJam(tune, tune.key!, tune.bpm!, name, instrument) : joinJam(String(d.get('code')).trim().toUpperCase(), name, instrument))
  btn.disabled = false
  if (me) { saved.me = me; band.sound = 'off'; await enter(remote(me)) }
}

/* ---------- In the circle ---------- */

let wake: { release(): Promise<void> } | null = null
async function keepAwake(on: boolean) {
  try { if (on && !wake) wake = await (navigator as any).wakeLock?.request('screen'); if (!on && wake) { await wake.release(); wake = null } } catch { /* a dim screen is a nuisance, not an error */ }
}

async function enter(s: Store) {
  store = s; view = 'circle'; drawn = ''; misses = 0
  if (!s.solo) { await attempt(() => syncClock()); syncedAt = performance.now(); address(`?jam=${s.me.code}`) }
  await refresh()
}
function leave(message?: string) {
  clearTimeout(poll); band.silence(); band.sound = 'off'; void keepAwake(false)
  store = null; jam = null; saved.me = null; view = 'front'; address(''); front()
  if (message) say(message)
}
async function refresh() {
  clearTimeout(poll)
  const s = store; if (!s) return
  try {
    const fresh = await s.load()
    if (s !== store) return
    if (!fresh) return leave('That jam is over.')
    if (!fresh.players.some(p => p.id === s.me.id && p.left_ms === null)) return leave('You left this jam.')
    if (jam?.start_ms && fresh.start_ms !== jam.start_ms) band.silence()
    jam = fresh
    if (misses > 2) say('Back in touch with the others.')
    misses = 0
  } catch { if (++misses === 3) say('Lost touch with the jam. Your phone keeps the count going until it is back.', 8000) }
  draw()
  // Turns are worked out on the phone, so polling only has to beat the four seconds' notice a pass needs.
  if (!s.solo) {
    if (performance.now() - syncedAt > 45_000) { syncedAt = performance.now(); syncClock(4).catch(() => {}) }
    if (!document.hidden) poll = window.setTimeout(refresh, jam?.start_ms ? 1500 : 2000)
  }
}
async function act(job: (s: Store) => Promise<void>) { const s = store; if (s) { await attempt(() => job(s)); await refresh() } }

const here = (j: Jam) => j.players.filter(p => seated(p, now()))
const me = (j: Jam) => j.players.find(p => p.id === store!.me.id)!
const leads = (j: Jam) => store!.solo || j.leader === store!.me.id
const playing = (j: Jam) => { const p = momentAt(j, parseChart(j.tune.chart).flat().length, now()).phase; return p === 'count' || p === 'playing' }

/** My chord names: open shapes over a capo, or the real thing. */
const shape = (j: Jam) => shapeFor(me(j).instrument, j.key)
const chartHtml = (chart: string, key: string) => parseChart(chart).map((part, i) => `<div class="chart${i ? ' part' : ''}">${part.map(b => `<span>${b.map(c => `<i>${chordName(c, key)}</i>`).join('')}</span>`).join('')}</div>`).join('')

function draw() {
  const j = jam; if (!j || !store) return
  const live = playing(j)
  const key = JSON.stringify([live, j.tune, j.key, j.bpm, j.leader, here(j).map(p => p.id), live && j.last_ms])
  if (key === drawn) return
  const typing = !live && app.contains(document.activeElement) && document.activeElement!.matches('input[name=chart],input[name=tname]') && drawn !== ''
  if (typing) return
  drawn = key
  live ? stage(j) : lobby(j)
  void keepAwake(live)
}

function lobby(j: Jam) {
  const mine = leads(j), s = shape(j), boss = j.players.find(p => p.id === j.leader)
  const own = !TUNES.some(t => t.name === j.tune.name && t.chart === j.tune.chart), seats = here(j)
  const link = `${location.origin}${location.pathname}?jam=${j.code}`
  const qr = qrcode(0, 'M'); qr.addData(link); qr.make()
  const pick = `<label>Tune<select name="tune">${TUNES.map((t, i) => `<option value="${i}"${!own && t.name === j.tune.name ? ' selected' : ''}>${t.name}</option>`).join('')}<option value="own"${own ? ' selected' : ''}>Type in your own…</option></select></label>
    <div class="two"><label>Key<select name="key">${KEYS.map(k => `<option value="${k}"${k === j.key ? ' selected' : ''}>${pretty(k)}</option>`).join('')}</select></label>
    <label>Speed<select name="bpm">${[...new Set([100, 120, 140, 160, 180, 200, 220, 240, j.bpm])].sort((a, b) => a - b).map(b => `<option${b === j.bpm ? ' selected' : ''}>${b}</option>`).join('')}</select></label></div>`
  app.innerHTML = `<main class="wrap lobby${store!.solo ? '' : ' net'}">
    <h1>${mine ? 'Your call' : `${esc(boss?.name ?? 'Someone')} is calling`}</h1><section>
    ${mine ? pick : `<p>${esc(j.tune.name)}, in ${pretty(j.key)}, at ${j.bpm}. Wait for the count.</p>`}
    <form id="own" ${mine && own ? '' : 'hidden'} class="form" style="margin:0"><label>Name of the tune<input name="tname" maxlength="48" required value="${own ? esc(j.tune.name) : ''}"></label>
      <label>Chart, in numbers<input name="chart" required spellcheck="false" autocomplete="off" placeholder="1 1 4 1 | 1 1 5_1 1" value="${own ? esc(j.tune.chart) : ''}"></label>
      <p class="note">One number per bar: 1 is the home chord, 4 and 5 its neighbours, 6m a minor, b7 a flat seven. Two chords in a bar: 5_1. A new part: |</p><button class="btn line">Use this chart</button></form>
    <div>${chartHtml(j.tune.chart, s.shape)}</div>
    <p class="note">${s.capo ? `Capo on ${s.capo} and play these ${s.shape} shapes. It comes out in ${pretty(j.key)}.` : `These are the chords for your ${me(j).instrument}${s.shape === j.key ? '' : ` in ${pretty(j.key)}`}. No capo.`}</p>
    ${mine ? `<button class="btn" data-do="start">Count it off</button>` : ''}</section>
    <section>${ring(seats, { me: store!.me.id, next: j.leader, mid: pretty(j.key) })}
    ${store!.solo ? '' : `<div class="invite"><div>${qr.createSvgTag({ scalable: true, margin: 3 })}</div><div>Scan to sit down, or type<b>${esc(j.code)}</b></div></div>`}
    <div class="row">${!store!.solo && mine && seats.length < 12 ? '<button class="btn line" data-do="bot">Add a house player</button>' : ''}
    ${!store!.solo && mine && seats.some(p => !p.bot && p.id !== j.leader) ? '<button class="btn line" data-do="hand">Let the next chair call</button>' : ''}
    <button class="link" data-do="leave">Leave</button></div></section></main>`
}

function stage(j: Jam) {
  const s = shape(j)
  const sounds: [Sound, string][] = store!.solo ? [['band', 'House band on'], ['off', 'Silent']] : [['off', 'Silent'], ['mine', `Play my part`], ['band', 'Play the band']]
  app.innerHTML = `<main class="play" data-s="back"><header><span class="ink">${esc(j.tune.name)}<br>${pretty(j.key)}${s.capo ? `, capo ${s.capo}` : ''}</span>
    <select name="sound" aria-label="Sound from this phone">${sounds.map(([v, l]) => `<option value="${v}"${v === band.sound ? ' selected' : ''}>${l}</option>`).join('')}</select></header>
    <div class="stage"><div class="side"><div id="ring" class="ink" style="display:contents"></div><div style="width:100%;display:grid;justify-items:center">${chartHtml(j.tune.chart, s.shape)}</div></div>
    <div class="big"><h1 class="who ink" id="who" aria-live="polite"></h1><div class="chord ink" id="chord"></div><div class="beats ink" aria-hidden="true"><i></i><i></i><i></i><i></i></div><p class="then ink" id="then"></p></div></div>
    <div class="bar"><button class="btn" data-do="pass" id="pass">Pass</button>${leads(j) ? `<button class="btn line ink" data-do="last" id="last"${j.last_ms ? ' disabled' : ''}>${j.last_ms ? 'Ending' : 'Last time'}</button>` : ''}<button class="btn line ink" data-do="leave">Leave</button></div></main>`
}

let shown = ''
/** Words turn black one by one as the yellow climbs past them. */
function ink(root: HTMLElement, up: number) {
  const line = root.clientHeight * (1 - Math.max(0, up))
  for (const e of root.querySelectorAll<HTMLElement>('.ink')) {
    const r = (e.id === 'ring' ? e.firstElementChild ?? e : e).getBoundingClientRect()
    const c = up > 0 && r.top + r.height / 2 > line ? 'var(--black)' : ''
    if (e.style.color !== c) e.style.color = c
  }
}
function stageFrame(j: Jam) {
  const root = app.querySelector<HTMLElement>('.play'); if (!root) { draw(); return }
  const bars = parseChart(j.tune.chart).flat(), t = now(), m = momentAt(j, bars.length, t), id = store!.me.id
  if (m.phase === 'over' || m.phase === 'waiting') { finish(j); return }
  const b = barMs(j.bpm), s = shape(j), nx = m.next, mineNow = m.turn?.who?.id === id, mineNext = nx?.who?.id === id
  const left = nx ? Math.ceil((nx.start - t) / b) : 0, all = m.phase === 'playing' && !m.turn!.who
  root.dataset.s = mineNow ? 'mine' : all ? 'all' : 'back'
  // The yellow climbs through the last four bars before your break.
  root.style.setProperty('--up', mineNext && !mineNow ? String(Math.min(1, Math.max(0, 1 - (nx!.start - t) / (4 * b)))) : '0')
  ink(root, mineNext && !mineNow ? 1 - (nx!.start - t) / (4 * b) : 0)

  const k = [m.phase, m.turn?.n, m.bar, Math.floor(m.beat), nx?.who?.id, j.last_ms, j.passes.length].join()
  if (k === shown) return
  shown = k
  const bar = m.phase === 'count' ? bars[0] : bars[m.bar], half = bar.length === 2 && m.beat >= 2 ? 1 : 0
  const after = m.phase === 'count' ? bars[0][0] : half === 0 && bar.length === 2 ? bar[1] : bars[(m.bar + 1) % bars.length][0]
  const nowName = chordName(bar[half], s.shape), big = $<HTMLElement>('#chord')
  big.textContent = m.phase === 'count' ? String(m.bar === -1 ? Math.floor(m.beat) + 1 : Math.floor(m.beat / 2) + 1) : nowName
  big.classList.toggle('long', nowName.length > 2)
  const who = m.phase === 'count' ? (mineNext ? 'You kick it off' : `${nx!.who?.name ?? 'Everyone'} kicks it off`)
    : m.turn!.final ? 'All together, then stop' : mineNow ? 'Your break' : mineNext && left <= 4 ? `You in ${left}` : all ? 'Everybody' : m.turn!.who!.name
  if ($('#who').textContent !== who) $('#who').textContent = who
  const coming = nx ? `Next: ${nx.final ? 'the ending' : mineNext ? 'you' : nx.who?.name ?? 'everybody'}` : 'Then stop'
  $('#then').textContent = m.phase === 'count' ? `First chord ${nowName}` : after !== bar[half] ? `Then ${chordName(after, s.shape)}. ${coming}` : `Stay on ${nowName}. ${coming}`
  app.querySelectorAll('.beats i').forEach((e, i) => e.classList.toggle('on', i === Math.floor(m.beat)))
  app.querySelectorAll('.chart span').forEach((e, i) => e.classList.toggle('now', m.phase === 'playing' && i === m.bar))
  $('#ring').innerHTML = ring(here(j), { me: id, on: m.turn?.who?.id, next: nx?.who?.id, all })
  // Offer the pass only while there is still time for every phone to hear about it.
  const mine = myNext(j, bars.length, t, id), btn = $<HTMLButtonElement>('#pass')
  const passed = j.passes.some(p => p.player_id === id && p.at_ms > (mineNow ? m.turn!.start : 0) && (!mine || p.at_ms > mine.start - NOTICE_MS || !mineNow)) && !mineNext && !mineNow && justPassed(j, id, t)
  btn.disabled = mineNow || !!j.last_ms || !mine || mine.start - t < NOTICE_MS + 600 || passed
  btn.textContent = passed ? 'Passed' : 'Pass'
}
/** Did my latest pass already move a break that has not come round yet? */
function justPassed(j: Jam, id: number, t: number) {
  const last = j.passes.filter(p => p.player_id === id).at(-1); if (!last) return false
  const bars = parseChart(j.tune.chart).flat().length, without = { ...j, passes: j.passes.filter(p => p !== last) }
  const was = myNext(without, bars, last.at_ms, id), is = myNext(j, bars, last.at_ms, id)
  return !!was && was.start > t && was.start !== is?.start
}
let finishing = false
async function finish(j: Jam) {
  if (finishing) return
  finishing = true; drawn = ''
  // The call moves on round the circle by itself. One phone does it: the one that was calling.
  if (leads(j) && j.start_ms) await attempt(() => store!.handOver())
  await refresh(); draw(); finishing = false
}

/* ---------- Wiring ---------- */

function go(v: View) { view = v; v === 'front' ? front() : form(v as 'start' | 'join' | 'solo'); scrollTo(0, 0) }
const TUNE = (t: Tune, key = t.key ?? 'G', bpm = t.bpm ?? 160) => act(s => s.setTune(t, key, bpm))

app.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLElement>('[data-go],[data-do]'); if (!b) return
  if (b.dataset.go) return go(b.dataset.go as View)
  band.unlock()
  switch (b.dataset.do) {
    case 'start': return void act(s => s.start())
    case 'pass': return void act(s => s.pass())
    case 'last': return void act(s => s.lastTime())
    case 'hand': return void act(s => s.handOver())
    case 'bot': { const n = jam!.players.filter(p => p.bot).length; return void act(s => s.addBot(...HOUSE[n % HOUSE.length])) }
    case 'leave': { const s = store!; leave(); if (!s.solo) void s.leave().catch(() => {}) }
  }
})
app.addEventListener('change', e => {
  const el = e.target as HTMLSelectElement, j = jam; if (!j || !store) return
  if (el.name === 'sound') { band.silence(); band.sound = el.value as Sound; band.unlock() }
  if (el.name === 'tune') { if (el.value === 'own') { $<HTMLElement>('#own').hidden = false; $<HTMLInputElement>('[name=tname]').focus() } else void TUNE(TUNES[+el.value]) }
  if (el.name === 'key') void TUNE(j.tune, el.value as Tune['key'], j.bpm)
  if (el.name === 'bpm') void TUNE(j.tune, j.key as Tune['key'], +el.value)
})
app.addEventListener('submit', e => {
  e.preventDefault()
  const f = e.target as HTMLFormElement
  if (f.id !== 'own') return void submit(f)
  const d = new FormData(f), chart = String(d.get('chart')).trim().replace(/\s+/g, ' ')
  try { parseChart(chart) } catch { return say('That chart does not add up. Use 4 to 64 bars of numbers from 1 to 7, like: 1 1 4 1 | 1 1 5_1 1') }
  ;(document.activeElement as HTMLElement)?.blur()
  void TUNE({ name: String(d.get('tname')).trim() || 'Untitled', chart }, jam!.key as Tune['key'], jam!.bpm)
})
document.addEventListener('visibilitychange', () => { if (!document.hidden && store) { wake = null; void refresh() } })

function loop() {
  frame = requestAnimationFrame(loop)
  if (view === 'front') return heroFrame()
  if (view !== 'circle' || !jam || !store || finishing) return
  if (app.querySelector('.play')) stageFrame(jam); else if (playing(jam)) draw()
}
// Sound runs on its own timer, so a busy screen never makes the band stumble.
setInterval(() => { if (jam && store) band.tick(jam, store.me.id) }, 60)

const back = saved.me, invited = new URLSearchParams(location.search).get('jam')
if (back && online && (!invited || invited === back.code)) void enter(remote(back))
else if (invited && online) go('join')
else front()
frame || loop()
if (import.meta.env.DEV) Object.assign(window, { nb: { now, accuracy, get jam() { return jam } } })
