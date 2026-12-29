// Phone clocks disagree by seconds. We ask the database for the time a few times,
// trust the answer that came back fastest, and split its round trip in half.
let offset = 0
let best = Infinity

export const now = () => performance.timeOrigin + performance.now() + offset
export const accuracy = () => best / 2

export async function sync(ask: () => Promise<number>, tries = 6): Promise<void> {
  let o = offset, b = Infinity
  for (let i = 0; i < tries; i++) {
    const t0 = performance.timeOrigin + performance.now()
    const server = await ask()
    const t1 = performance.timeOrigin + performance.now()
    if (t1 - t0 < b) { b = t1 - t0; o = server + b / 2 - t1 }
  }
  // Mid-tune, a worse sample must not nudge a good clock.
  if (b <= best * 1.5) { offset = o; best = b }
}
