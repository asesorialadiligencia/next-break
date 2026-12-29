import type { Player } from './circle'

export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** The circle as you would see it from your own chair: you are always at the bottom. */
export function ring(players: Player[], o: { me?: number; on?: number | null; next?: number | null; mid?: string; all?: boolean }): string {
  const mine = Math.max(0, players.findIndex(p => p.id === o.me)), n = players.length, r = n > 8 ? 25 : 32
  const seats = players.map((p, i) => {
    const a = Math.PI / 2 + ((i - mine) / n) * 2 * Math.PI, x = 200 + 135 * Math.cos(a), y = 188 + 135 * Math.sin(a)
    const cls = [p.id === o.me && 'me', (o.all || p.id === o.on) && 'on', p.id === o.next && 'next'].filter(Boolean).join(' ')
    return `<g class="${cls}"><circle class="seat" cx="${x}" cy="${y}" r="${r}"/><text class="in" x="${x}" y="${y + 9}">${esc([...p.name][0].toUpperCase())}</text><text x="${x}" y="${y + r + 19}">${esc(p.name)}</text></g>`
  }).join('')
  const label = `${n} in the circle: ${players.map(p => p.name + (p.id === o.on ? ' (has the break)' : p.id === o.next ? ' (next)' : '')).join(', ')}`
  return `<svg class="ring" viewBox="0 0 400 395" role="img" aria-label="${esc(label)}">${seats}${o.mid ? `<text class="mid" x="200" y="206">${esc(o.mid)}</text>` : ''}</svg>`
}
